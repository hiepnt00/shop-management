import "reflect-metadata";
import assert from "node:assert/strict";
import test from "node:test";
import { randomUUID } from "node:crypto";
import { PrismaService } from "../src/common/prisma.service";
import { ReportService } from "../src/reporting/dashboard";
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
    let activeId: string | undefined;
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
      const delivered = await db.salesOrder.create({
        data: {
          ...data,
          status: "DELIVERED",
          deliveredAt: date,
          items: { create: { skuId, quantity: 2, unitSalePrice: 100 } },
          shipping: {
            create: {
              codAmount: 210,
              shippingFee: 20,
              customerShippingFee: 10,
              shippingPayer: "SHOP",
            },
          },
        },
        include: { items: true },
      });
      activeId = delivered.id;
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
          orderItemId: delivered.items[0].id,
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
        200n,
      );
      assert.equal(
        BigInt(recognized.summary.cogs) - BigInt(start.summary.cogs),
        80n,
      );
      assert.equal(
        BigInt(recognized.summary.moneyCollected) -
          BigInt(start.summary.moneyCollected),
        210n,
      );
      assert.equal(
        BigInt(recognized.summary.capitalSpent) -
          BigInt(start.summary.capitalSpent),
        10n,
      );
      assert.equal(
        recognized.top.find((p) => p.id === product.id)?.quantity,
        2,
      );
      await db.salesOrder.update({
        where: { id: activeId },
        data: { status: "RETURNING" },
      });
      const returned = await reports.read("2040-03-01", "2040-03-01");
      assert.equal(returned.summary.revenue, start.summary.revenue);
      assert.equal(returned.summary.cogs, start.summary.cogs);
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
          id: { in: [activeId, waitingId].filter((id): id is string => !!id) },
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
