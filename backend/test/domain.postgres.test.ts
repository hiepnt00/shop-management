import "reflect-metadata";
import assert from "node:assert/strict";
import test from "node:test";
import { randomUUID } from "node:crypto";
import { PrismaService } from "../src/common/prisma.service";
import { InventoryReconciliationService } from "../src/domain/store";
import { OrdersService } from "../src/domain/orders.service";
import { PurchasingService } from "../src/domain/purchasing.service";

const databaseUrl = process.env.DOMAIN_TEST_DATABASE_URL;
test(
  "PostgreSQL serializes demand, preserves handoffs and records a return expense once",
  { skip: !databaseUrl },
  async () => {
    const url = new URL(databaseUrl!);
    assert.ok(
      ["127.0.0.1", "localhost", "::1", "[::1]", "db-test"].includes(
        url.hostname,
      ) && /_test$/.test(url.pathname),
      "Integration fixtures require a migrated local database with a name ending in _test.",
    );
    const db = new PrismaService({ datasourceUrl: databaseUrl });
    const store = new InventoryReconciliationService(db);
    const orders = new OrdersService(store);
    const receipts = new PurchasingService(store);
    const key = randomUUID();
    try {
      const product = await db.product.create({
        data: {
          name: "Test product",
          code: key,
          skus: { create: { skuCode: key } },
        },
        include: { skus: true },
      });
      const skuId = product.skus[0].id;
      const lines = [
        { skuId, orderedQuantity: 3, receivedQuantity: 1, unitCost: 90 },
      ];
      const receipt = await receipts.create({
        supplierName: "Test supplier",
        lines,
      });
      await receipts.confirm(receipt.id, {});
      await assert.rejects(receipts.confirm(receipt.id, {}));
      const draft = {
        customerName: "Test",
        phone: "000",
        shippingAddress: "Test",
        items: [{ skuId, quantity: 1, unitSalePrice: 150 }],
      };
      const pair = await Promise.all([
        orders.create(draft),
        orders.create(draft),
      ]);
      const ready = await Promise.all(
        pair.map((o) =>
          orders.move(o.id, {
            targetColumn: "SHIPPING",
            targetStatus: "WAITING",
          }),
        ),
      );
      const stable = await Promise.all(ready.map((o) => orders.get(o.id)));
      const first = stable.find((o) => o.items[0].allocatedQuantity === 1)!;
      const other = stable.find((o) => o.items[0].shortageQuantity === 1)!;
      assert.ok(first.shipping && other.shipping);
      const transit = { targetColumn: "SHIPPING", targetStatus: "IN_TRANSIT" };
      await assert.rejects(orders.move(other.id, transit));
      const back = { targetColumn: "NEW", targetStatus: "NEW" };
      const handed = await orders.move(first.id, transit);
      assert.ok(handed.shipping?.shippedAt);
      await assert.rejects(
        orders.move(first.id, back),
        (err: unknown) =>
          (err as { getResponse: () => { code: string } }).getResponse()
            .code === "GOODS_RETURN_CONFIRMATION_REQUIRED",
      );
      await assert.rejects(
        orders.move(first.id, {
          ...back,
          expectedStatus: "WAITING",
          goodsBackAtShop: true,
        }),
      );
      assert.equal((await orders.get(first.id)).status, "IN_TRANSIT");
      const returned = await orders.move(first.id, {
        ...back,
        expectedStatus: "IN_TRANSIT",
        expectedShippedAt: handed.shipping.shippedAt.toISOString(),
        goodsBackAtShop: true,
      });
      assert.equal(returned.shipping?.id, handed.shipping?.id);
      assert.equal(returned.shipping?.shippedAt, null);
      assert.equal(returned.items[0].shortageQuantity, 1);
      assert.equal((await orders.get(other.id)).items[0].allocatedQuantity, 1);
      const wasWaiting = await orders.move(other.id, {
        ...back,
        expectedStatus: "WAITING",
      });
      assert.ok(wasWaiting.newColumnSortOrder > returned.newColumnSortOrder);
      assert.equal(wasWaiting.items[0].shortageQuantity, 1);
      assert.equal((await orders.get(first.id)).items[0].allocatedQuantity, 1);
      await orders.move(first.id, {
        targetColumn: "SHIPPING",
        targetStatus: "WAITING",
      });
      await orders.cancel(other.id);
      const restored = await orders.restore(other.id);
      assert.equal(restored.status, "NEW");
      assert.equal(restored.cancelledAt, null);
      await orders.cancel(other.id);
      const secondHandoff = await orders.move(first.id, transit);
      await assert.rejects(
        orders.move(first.id, {
          ...back,
          expectedStatus: "IN_TRANSIT",
          goodsBackAtShop: true,
          expectedShippedAt: handed.shipping.shippedAt.toISOString(),
        }),
      );
      const unchanged = await orders.get(first.id);
      assert.equal(unchanged.status, "IN_TRANSIT");
      assert.deepEqual(
        unchanged.shipping?.shippedAt,
        secondHandoff.shipping?.shippedAt,
      );
      assert.equal(unchanged.items[0].allocatedQuantity, 1);
      await orders.move(first.id, {
        targetColumn: "DELIVERED",
        targetStatus: "DELIVERED",
      });
      await receipts.edit(receipt.id, {
        lines: [{ ...lines[0], receivedQuantity: 0 }],
      });
      const reduced = await orders.get(first.id);
      assert.equal(reduced.status, "DELIVERED");
      assert.equal(reduced.items[0].quantity, 1);
      assert.equal(reduced.items[0].shortageQuantity, 1);
      await receipts.edit(receipt.id, { lines });
      assert.equal((await orders.get(first.id)).items[0].cogs, 90);
      await orders.move(first.id, {
        targetColumn: "RETURN",
        targetStatus: "RETURNING",
      });
      const completion = {
        targetColumn: "RETURN",
        targetStatus: "RETURN_COMPLETED",
        actualReturnShippingFee: 20,
      };
      await Promise.all([
        orders.move(first.id, completion),
        orders.move(first.id, completion),
      ]);
      await orders.edit(first.id, {
        items: [{ skuId, quantity: 3, unitSalePrice: 200 }],
      });
      assert.equal((await orders.get(first.id)).items[0].allocatedQuantity, 0);
      assert.equal(
        await db.expense.count({
          where: { sourceId: { startsWith: first.id + "/" } },
        }),
        1,
      );
      assert.equal(
        (await db.stockLot.findFirstOrThrow({ where: { skuId } }))
          .remainingQuantity,
        1,
      );
      await db.product.update({
        where: { id: product.id },
        data: { isDeleted: true, deletedAt: new Date() },
      });
      assert.equal(
        (await orders.get(first.id)).items[0].sku.product.isDeleted,
        true,
      );
      await assert.rejects(orders.create(draft));
      // Each large line fits independently. Sums across lines and across receipts
      // must also fit before a write can change a persisted financial projection.
      const unitCost = 2_000_000_000;
      const quantity = 3_000_000;
      const [a, b] = await Promise.all(
        ["a", "b"].map((code) =>
          db.sku.create({
            data: { productId: product.id, skuCode: key + code, color: code },
          }),
        ),
      );
      await db.product.update({
        where: { id: product.id },
        data: { isDeleted: false, deletedAt: null },
      });
      const largeLines = [a, b].map((s) => ({
        skuId: s.id,
        orderedQuantity: quantity,
        receivedQuantity: quantity,
        unitCost,
      }));
      const largeItems = [a, b].map((s) => ({
        skuId: s.id,
        quantity,
        unitSalePrice: unitCost,
      }));
      const outOfRange = (err: unknown) =>
        (err as { getResponse?: () => { code?: string } }).getResponse?.()
          .code === "AMOUNT_OUT_OF_RANGE";
      await assert.rejects(
        receipts.create({ supplierName: key, lines: largeLines }),
        outOfRange,
      );
      assert.equal(
        await db.purchaseReceipt.count({ where: { supplierName: key } }),
        0,
      );
      await assert.rejects(
        orders.create({ ...draft, customerName: key, items: largeItems }),
        outOfRange,
      );
      assert.equal(
        await db.salesOrder.count({ where: { customerName: key } }),
        0,
      );
      const high = await receipts.create({
        supplierName: key,
        lines: [largeLines[0]],
      });
      const low = await receipts.create({
        supplierName: key,
        lines: [{ ...largeLines[1], unitCost: 1 }],
      });
      await receipts.confirm(high.id, {});
      await receipts.confirm(low.id, {});
      const sale = await orders.create({
        ...draft,
        items: largeItems.map((i) => ({ ...i, unitSalePrice: 1 })),
      });
      await orders.move(sale.id, {
        targetColumn: "SHIPPING",
        targetStatus: "WAITING",
      });
      await orders.move(sale.id, transit);
      await orders.move(sale.id, {
        targetColumn: "DELIVERED",
        targetStatus: "DELIVERED",
      });
      await assert.rejects(
        receipts.edit(low.id, { lines: [largeLines[1]] }),
        outOfRange,
      );
      assert.equal((await receipts.get(low.id)).lines[0].unitCost, 1);
      const rolledBack = await orders.get(sale.id);
      assert.equal(rolledBack.status, "DELIVERED");
      assert.equal(
        rolledBack.items.find((i) => i.skuId === b.id)?.cogs,
        quantity,
      );
      const lowLot = await db.stockLot.findFirstOrThrow({
        where: { skuId: b.id },
      });
      assert.equal(lowLot.unitCost, 1);
      assert.equal(lowLot.remainingQuantity, 0);
    } finally {
      try {
        await db.$transaction(async (tx) => {
          const fixtureOrders = await tx.salesOrder.findMany({
            where: { items: { some: { sku: { product: { code: key } } } } },
            select: { id: true },
          });
          for (const { id } of fixtureOrders) {
            await tx.expense.deleteMany({
              where: {
                sourceType: "RETURN_SHIPPING",
                sourceId: { startsWith: id + "/" },
              },
            });
          }
          await tx.salesOrder.deleteMany({
            where: { id: { in: fixtureOrders.map((o) => o.id) } },
          });
          await tx.purchaseReceipt.deleteMany({
            where: { lines: { some: { sku: { product: { code: key } } } } },
          });
          await tx.sku.deleteMany({ where: { product: { code: key } } });
          await tx.product.deleteMany({ where: { code: key } });
        });
      } finally {
        await db.$disconnect();
      }
    }
  },
);
