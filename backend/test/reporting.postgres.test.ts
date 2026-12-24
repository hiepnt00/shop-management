import "reflect-metadata";
import assert from "node:assert/strict";
import test from "node:test";
import { randomUUID } from "node:crypto";
import { PrismaService } from "../src/common/prisma.service";
import { ReportService } from "../src/reporting/dashboard";
import {
  AdvertisingController,
  ExpenseController,
} from "../src/reporting/expenses.controller";
import { PurchasingService } from "../src/domain/purchasing.service";
import { InventoryReconciliationService } from "../src/domain/store";
import { adMetrics } from "../src/reporting/finance";

test("unrepresentable VND advertising cost is rejected", () => {
  assert.throws(() =>
    adMetrics({
      campaignName: "",
      adName: "",
      amount: 0,
      messageCount: 0,
      potentialMessages: 0,
      closedOrders: 0,
      unitsSold: 2147483647,
      revenue: 0,
      unitCost: 2147483647,
      packagingPerOrder: 0,
      otherCost: 0,
    }),
  );
});
const url = process.env.DOMAIN_TEST_DATABASE_URL;
test(
  "expense and advertising pages count only keyword and date matches",
  { skip: !url },
  async () => {
    const testUrl = new URL(url!);
    assert.ok(
      ["localhost", "127.0.0.1", "db-test"].includes(testUrl.hostname) &&
        testUrl.pathname.endsWith("_test"),
    );
    const db = new PrismaService({ datasourceUrl: url });
    const expenses = new ExpenseController(db);
    const ads = new AdvertisingController(db);
    const q = randomUUID();
    const day = "2043-01-10";
    try {
      for (const expenseDate of [day, "2043-01-09"]) {
        await expenses.create({ description: q, expenseDate, amount: 124 });
      }
      await ads.create({ campaignName: q, expenseDate: day, amount: 20 });
      await ads.create({ adName: q, expenseDate: day, amount: 30 });
      await ads.create({ adName: q, expenseDate: "2043-01-11", amount: 40 });

      const page = await expenses.list({
        q,
        from: day,
        to: day,
        withTotal: "true",
      });
      assert.ok(!Array.isArray(page));
      assert.equal(page.total, 1);
      assert.equal(page.items[0].expenseDate, day);
      const legacy = await expenses.list({ q });
      assert.ok(Array.isArray(legacy));
      assert.equal(legacy.length, 2);
      const adPage = await ads.list({
        q,
        from: day,
        to: day,
        withTotal: "true",
        pageSize: "1",
        page: "2",
      });
      assert.ok(!Array.isArray(adPage));
      assert.equal(adPage.total, 2);
      assert.equal(adPage.items.length, 1);
      assert.equal(adPage.items[0].expenseDate, day);
      assert.equal(adPage.items[0].netAfterAds, -adPage.items[0].amount);
    } finally {
      try {
        await db.$transaction([
          db.expense.deleteMany({ where: { description: q } }),
          db.advertisingExpense.deleteMany({
            where: { OR: [{ campaignName: q }, { adName: q }] },
          }),
        ]);
      } finally {
        await db.$disconnect();
      }
    }
  },
);
test(
  "all-time and daily totals preserve every dong across large paid receipts",
  { skip: !url },
  async () => {
    const testUrl = new URL(url!);
    assert.ok(
      ["localhost", "127.0.0.1", "db-test"].includes(testUrl.hostname) &&
        testUrl.pathname.endsWith("_test"),
    );
    const db = new PrismaService({ datasourceUrl: url });
    const reports = new ReportService(db);
    const receipts = new PurchasingService(
      new InventoryReconciliationService(db),
    );
    const key = randomUUID();
    try {
      const product = await db.product.create({
        data: {
          name: "Large receipt fixture",
          code: key,
          skus: { create: { skuCode: key } },
        },
        include: { skus: true },
      });
      const skuId = product.skus[0].id;
      const day = "2041-04-03";
      const starting = (await reports.read()).summary;
      const startingDay = (await reports.read(day, day)).summary;
      for (const extra of [0, 1]) {
        const lines = [
          {
            skuId,
            orderedQuantity: 3_000_000,
            receivedQuantity: 3_000_000,
            unitCost: 2_000_000_000,
          },
        ];
        if (extra)
          lines.push({
            skuId,
            orderedQuantity: 1,
            receivedQuantity: 1,
            unitCost: 1,
          });
        const receipt = await receipts.create({
          supplierName: key,
          isPaid: true,
          lines,
        });
        await receipts.confirm(receipt.id, {});
        await db.purchaseReceipt.update({
          where: { id: receipt.id },
          data: { receivedAt: new Date(day + "T00:00:00Z") },
        });
      }
      const expected = 12_000_000_000_000_001n;
      const all = await reports.read();
      const daily = (await reports.read(day, day)).series[0];
      for (const field of [
        "purchaseSpend",
        "paidPurchaseSpend",
        "totalExpenses",
        "capitalSpent",
      ] as const) {
        assert.equal(
          all.summary[field],
          (BigInt(starting[field]) + expected).toString(),
        );
      }
      assert.equal(
        daily.totalExpenses,
        (BigInt(startingDay.totalExpenses) + expected).toString(),
      );
      assert.doesNotThrow(() => JSON.stringify(all));
    } finally {
      try {
        await db.$transaction([
          db.purchaseReceipt.deleteMany({ where: { supplierName: key } }),
          db.sku.deleteMany({ where: { product: { code: key } } }),
          db.product.deleteMany({ where: { code: key } }),
        ]);
      } finally {
        await db.$disconnect();
      }
    }
  },
);
test(
  "delivery date drives recognition, top sellers and freight; returning removes recognized sale",
  { skip: !url },
  async () => {
    const testUrl = new URL(url!);
    assert.ok(
      ["localhost", "127.0.0.1", "db-test"].includes(testUrl.hostname) &&
        testUrl.pathname.endsWith("_test"),
    );
    const db = new PrismaService({ datasourceUrl: url });
    const reports = new ReportService(db);
    // Isolate report filters from other synthetic tests and prior reruns.
    const date = new Date("2040-03-01T00:00:00Z");
    const key = randomUUID();
    const data = {
      orderCode: key,
      customerName: "Fixture",
      shippingAddress: "Fixture",
      phone: "0",
      orderDate: new Date("2040-02-01T00:00:00Z"),
    };
    const deliveredIds: string[] = [];
    let waitingId: string | undefined;
    let receiptId: string | undefined;
    let productId: string | undefined;
    try {
      const product = await db.product.create({
        data: {
          code: key,
          name: "Report fixture",
          skus: { create: { skuCode: key } },
        },
        include: { skus: true },
      });
      productId = product.id;
      const start = await reports.read("2040-03-01", "2040-03-01");
      const skuId = product.skus[0].id;
      let allocatedItemId: string | undefined;
      for (const [paymentMethod, shippingPayer, shippingFee, codAmount] of [
        ["COD", "SHOP", 20, 200n],
        ["COD", "CUSTOMER", 30, 230n],
        ["PREPAID", "SHOP", 40, 0n],
        ["PREPAID", "CUSTOMER", 50, 50n],
      ] as const) {
        const beforeOrder = (await reports.read("2040-03-01", "2040-03-01"))
          .summary;
        const delivered = await db.salesOrder.create({
          data: {
            ...data,
            orderCode: data.orderCode + deliveredIds.length,
            status: "DELIVERED",
            deliveredAt: date,
            paymentMethod,
            items: { create: { skuId, quantity: 2, unitSalePrice: 100 } },
            shipping: {
              create: {
                codAmount: 2345,
                shippingFee,
                customerShippingFee: 1234,
                shippingPayer,
              },
            },
          },
          include: { items: true },
        });
        deliveredIds.push(delivered.id);
        allocatedItemId ??= delivered.items[0].id;
        const afterOrder = (await reports.read("2040-03-01", "2040-03-01"))
          .summary;
        assert.equal(
          BigInt(afterOrder.moneyCollected) -
            BigInt(beforeOrder.moneyCollected),
          codAmount,
        );
        const shopCost = shippingPayer === "SHOP" ? BigInt(shippingFee) : 0n;
        assert.equal(
          BigInt(afterOrder.totalExpenses) - BigInt(beforeOrder.totalExpenses),
          shopCost,
        );
        assert.equal(
          BigInt(afterOrder.capitalSpent) - BigInt(beforeOrder.capitalSpent),
          shopCost,
        );
      }
      const receipt = await db.purchaseReceipt.create({
        data: {
          receiptCode: key,
          supplierName: "Fixture",
          receivedAt: date,
          status: "RECEIVED",
          lines: {
            create: {
              skuId,
              orderedQuantity: 2,
              receivedQuantity: 2,
              unitCost: 40,
            },
          },
        },
        include: { lines: true },
      });
      receiptId = receipt.id;
      const lot = await db.stockLot.create({
        data: {
          skuId,
          receivedAt: date,
          receivedQuantity: 2,
          remainingQuantity: 0,
          unitCost: 40,
          receiptLineId: receipt.lines[0].id,
        },
      });
      await db.inventoryAllocation.create({
        data: {
          stockLotId: lot.id,
          orderItemId: allocatedItemId!,
          skuId,
          allocatedQuantity: 2,
          unitCost: 40,
          allocationKind: "STOCK",
        },
      });
      waitingId = (
        await db.salesOrder.create({
          data: {
            ...data,
            orderCode: key + "w",
            status: "WAITING",
            shipping: { create: { shippingFee: 50 } },
          },
        })
      ).id;
      const recognized = await reports.read("2040-03-01", "2040-03-01");
      assert.equal(
        BigInt(recognized.summary.revenue) - BigInt(start.summary.revenue),
        800n,
      );
      assert.equal(
        BigInt(recognized.summary.cogs) - BigInt(start.summary.cogs),
        80n,
      );
      assert.equal(
        BigInt(recognized.summary.moneyCollected) -
          BigInt(start.summary.moneyCollected),
        480n,
      );
      assert.equal(
        BigInt(recognized.summary.capitalSpent) -
          BigInt(start.summary.capitalSpent),
        60n,
      );
      assert.equal(
        BigInt(recognized.summary.totalExpenses) -
          BigInt(start.summary.totalExpenses),
        140n,
      );
      assert.equal(
        BigInt(recognized.summary.profit) - BigInt(start.summary.profit),
        740n,
      );
      assert.equal(
        recognized.top.find((p) => p.id === product.id)?.quantity,
        8,
      );
      await db.salesOrder.updateMany({
        where: { id: { in: deliveredIds } },
        data: { status: "RETURNING" },
      });
      const returned = await reports.read("2040-03-01", "2040-03-01");
      assert.equal(returned.summary.revenue, start.summary.revenue);
      assert.equal(returned.summary.cogs, start.summary.cogs);
      assert.equal(
        returned.summary.moneyCollected,
        start.summary.moneyCollected,
      );
      assert.equal(
        BigInt(returned.summary.totalExpenses) -
          BigInt(start.summary.totalExpenses),
        80n,
      );
      assert.ok(!returned.top.some((p) => p.id === product.id));
      const beforeFreightChange = (await reports.read()).summary.capitalSpent;
      await db.shippingRecord.update({
        where: { orderId: waitingId },
        data: { shippingFee: 51 },
      });
      assert.equal(
        BigInt((await reports.read()).summary.capitalSpent),
        BigInt(beforeFreightChange) + 1n,
      );
    } finally {
      await db.salesOrder.deleteMany({
        where: {
          id: { in: waitingId ? [...deliveredIds, waitingId] : deliveredIds },
        },
      });
      if (receiptId)
        await db.purchaseReceipt.delete({ where: { id: receiptId } });
      if (productId) {
        await db.sku.deleteMany({ where: { productId } });
        await db.product.delete({ where: { id: productId } });
      }
      await db.$disconnect();
    }
  },
);
