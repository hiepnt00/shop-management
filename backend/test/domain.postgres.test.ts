import "reflect-metadata";
import assert from "node:assert/strict";
import test from "node:test";
import { randomUUID } from "node:crypto";
import { PrismaService } from "../src/common/prisma.service";
import { InventoryService } from "../src/domain/inventory.service";
import { InventoryReconciliationService } from "../src/domain/store";
import { OrdersService } from "../src/domain/orders.service";
import { PurchasingService } from "../src/domain/purchasing.service";

const databaseUrl = process.env.DOMAIN_TEST_DATABASE_URL;
function fixtureDb() {
  const url = new URL(databaseUrl!);
  assert.ok(
    ["127.0.0.1", "localhost", "::1", "[::1]", "db-test"].includes(
      url.hostname,
    ) && /_test$/.test(url.pathname),
    "Integration fixtures require a migrated local database with a name ending in _test.",
  );
  return new PrismaService({ datasourceUrl: databaseUrl });
}

async function cleanupFixture(db: PrismaService, key: string) {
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
      await tx.expense.deleteMany({
        where: { sourceType: "MANUAL", description: key },
      });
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

test(
  "list paging and board date filters stay scoped to their matching states",
  { skip: !databaseUrl },
  async () => {
    const db = fixtureDb();
    const store = new InventoryReconciliationService(db);
    const orders = new OrdersService(store);
    const receipts = new PurchasingService(store);
    const inventory = new InventoryService(store);
    const q = randomUUID();
    try {
      const product = await db.product.create({
        data: {
          code: q,
          name: "Test " + q,
          skus: {
            create: [
              { skuCode: q + "-1", color: q + "%" },
              { skuCode: q + "-2", color: q + "X" },
            ],
          },
        },
        include: { skus: { orderBy: { skuCode: "asc" } } },
      });
      const [stocked, empty] = product.skus;
      for (const [index, quantity, unitCost] of [
        [1, 1, 10],
        [2, 2, 11],
      ]) {
        const receipt = await receipts.create({
          supplierName: "Supplier " + index,
          lines: [{ skuId: stocked.id, orderedQuantity: quantity, unitCost }],
        });
        await receipts.confirm(receipt.id, {});
      }
      const draft = await orders.create({
        customerName: "Current " + q,
        phone: "000",
        shippingAddress: "Fixture",
        items: [
          { skuId: stocked.id, quantity: 4, unitSalePrice: 100 },
          { skuId: empty.id, quantity: 1, unitSalePrice: 100 },
        ],
      });
      const partial = draft.items.find((line) => line.skuId === stocked.id);
      assert.equal(partial?.allocatedQuantity, 3);
      assert.equal(partial?.shortageQuantity, 1);
      assert.equal(partial?.cogs, 32);
      assert.equal(partial?.unitPurchasePrice, 11);
      assert.equal(
        draft.items.find((line) => line.skuId === empty.id)?.unitPurchasePrice,
        null,
      );

      const receiptPage = await receipts.list({
        q: "  " + q.toUpperCase() + "  ",
        withTotal: "true",
        limit: "1",
        page: "2",
      });
      assert.ok(!Array.isArray(receiptPage));
      assert.equal(receiptPage.page, 2);
      assert.equal(receiptPage.pageSize, 1);
      assert.equal(receiptPage.total, 2);
      assert.equal(receiptPage.items.length, 1);
      const inventoryPage = await inventory.summary({
        q: q + "%",
        withTotal: "true",
      });
      assert.ok(!Array.isArray(inventoryPage));
      assert.equal(inventoryPage.total, 1);
      assert.deepEqual(
        inventoryPage.items.map((sku) => sku.skuId),
        [stocked.id],
      );
      const lots = await inventory.lots(stocked.id, {
        q: "supplier",
        withTotal: "true",
        limit: "1",
      });
      assert.ok(!Array.isArray(lots));
      assert.equal(lots.total, 2);
      assert.equal(lots.items.length, 1);
      const allocations = await inventory.allocations(stocked.id, {
        q,
        withTotal: "true",
        limit: "1",
      });
      assert.ok(!Array.isArray(allocations));
      assert.equal(allocations.total, 3);
      assert.equal(allocations.items.length, 1);

      const from = "2032-06-10";
      const to = from;
      const before = new Date("2032-06-09T16:59:59.999Z");
      const first = new Date("2032-06-09T17:00:00.000Z");
      const last = new Date("2032-06-10T16:59:59.999Z");
      const after = new Date("2032-06-10T17:00:00.000Z");
      async function seed(
        status: string,
        suffix: string,
        instant: Date,
        updatedAt = instant,
      ) {
        return db.salesOrder.create({
          data: {
            orderCode: q + suffix,
            customerName: "Fixture " + suffix,
            phone: q,
            shippingAddress: "Fixture",
            status,
            deliveredAt: status === "DELIVERED" ? instant : undefined,
            cancelledAt: status === "CANCELLED" ? instant : undefined,
            returnCompletedAt:
              status === "RETURN_COMPLETED" ? instant : undefined,
            createdAt: instant,
            updatedAt,
            shipping: { create: {} },
            items: {
              create: { skuId: empty.id, quantity: 1, unitSalePrice: 100 },
            },
          },
        });
      }
      await seed("DELIVERED", "-before", before);
      const firstDelivery = await seed("DELIVERED", "-first", first);
      const lastDelivery = await seed("DELIVERED", "-last", last);
      await seed("DELIVERED", "-after", after);
      const oldWaiting = await seed("WAITING", "-waiting", before);
      const oldReturning = await seed("RETURNING", "-returning", before);
      const firstReturning = await seed(
        "RETURNING",
        "-returning-first",
        before,
        first,
      );
      const lastReturning = await seed(
        "RETURNING",
        "-returning-last",
        before,
        last,
      );
      const lateReturning = await seed(
        "RETURNING",
        "-returning-after",
        before,
        after,
      );
      const oldReturn = await seed(
        "RETURN_COMPLETED",
        "-return-before",
        before,
        first,
      );
      const firstReturn = await seed(
        "RETURN_COMPLETED",
        "-return-first",
        first,
        after,
      );
      const lastReturn = await seed(
        "RETURN_COMPLETED",
        "-return-last",
        last,
        after,
      );
      const lateReturn = await seed("RETURN_COMPLETED", "-return-after", after);
      await seed("CANCELLED", "-cancelled-before", before);
      const cancelled = await seed("CANCELLED", "-cancelled-first", first);
      await seed("CANCELLED", "-cancelled-after", after);

      const board = await orders.list({ q, from, to });
      assert.ok(Array.isArray(board));
      assert.deepEqual(
        new Set(board.map((row) => row.id)),
        new Set([
          draft.id,
          firstDelivery.id,
          lastDelivery.id,
          oldWaiting.id,
          oldReturning.id,
          firstReturning.id,
          lastReturning.id,
          lateReturning.id,
          oldReturn.id,
          firstReturn.id,
          lastReturn.id,
          lateReturn.id,
        ]),
      );
      const filteredBoard = await orders.list({
        q,
        from,
        to,
        returnFrom: from,
        returnTo: to,
      });
      assert.ok(Array.isArray(filteredBoard));
      assert.deepEqual(
        new Set(filteredBoard.map(({ id }) => id)),
        new Set([
          draft.id,
          oldWaiting.id,
          firstDelivery.id,
          lastDelivery.id,
          firstReturning.id,
          lastReturning.id,
          firstReturn.id,
          lastReturn.id,
        ]),
      );
      const returnPage = await orders.list({
        q,
        returnFrom: from,
        returnTo: to,
        withTotal: "true",
        limit: "1",
        page: "2",
        column: "RETURN",
        status: "RETURN_COMPLETED",
      });
      assert.ok(!Array.isArray(returnPage));
      assert.equal(returnPage.total, 2);
      assert.deepEqual(
        returnPage.items.map(({ id }) => id),
        [lastReturn.id],
      );
      const returningBefore = await orders.list({
        q,
        returnTo: to,
        status: "RETURNING",
      });
      assert.ok(Array.isArray(returningBefore));
      assert.deepEqual(
        new Set(returningBefore.map(({ id }) => id)),
        new Set([oldReturning.id, firstReturning.id, lastReturning.id]),
      );
      const deliveredPage = await orders.list({
        q,
        from,
        to,
        withTotal: "true",
        limit: "1",
        column: "DELIVERED",
      });
      assert.ok(!Array.isArray(deliveredPage));
      assert.equal(deliveredPage.total, 2);
      assert.deepEqual(
        deliveredPage.items.map(({ id }) => id),
        [firstDelivery.id],
      );
      const cancelledPage = await orders.list(
        { q, from, to, returnFrom: "2032-06-11", withTotal: "true" },
        true,
      );
      assert.ok(!Array.isArray(cancelledPage));
      assert.equal(cancelledPage.total, 1);
      assert.deepEqual(
        cancelledPage.items.map(({ id }) => id),
        [cancelled.id],
      );
      const priority = await orders.newPriority();
      assert.ok(priority.includes(draft.id));
      assert.ok(!priority.includes(oldWaiting.id));
      await orders.reorder({ orderIds: priority });
      const unchangedAt = (await orders.get(draft.id)).updatedAt;
      await orders.reorder({ orderIds: priority });
      assert.deepEqual((await orders.get(draft.id)).updatedAt, unchangedAt);
      await assert.rejects(orders.list({ from: "2032-06-11", to }));
      await assert.rejects(
        orders.list({ returnFrom: "2032-06-11", returnTo: to }),
      );
      await assert.rejects(orders.list({ returnFrom: "2032-06-33" }));
      await assert.rejects(orders.list({ withTotal: "false", limit: "501" }));
    } finally {
      await cleanupFixture(db, q);
    }
  },
);

test(
  "confirmed delivery correction clears handoff and reallocates after earlier Waiting demand",
  { skip: !databaseUrl },
  async () => {
    const db = fixtureDb();
    const store = new InventoryReconciliationService(db);
    const orders = new OrdersService(store);
    const receipts = new PurchasingService(store);
    const key = randomUUID();
    try {
      const product = await db.product.create({
        data: {
          code: key,
          name: "Delivery correction fixture",
          skus: { create: { skuCode: key } },
        },
        include: { skus: true },
      });
      const skuId = product.skus[0].id;
      const receipt = await receipts.create({
        supplierName: key,
        lines: [{ skuId, orderedQuantity: 1, unitCost: 90 }],
      });
      await receipts.confirm(receipt.id, {});
      const draft = {
        customerName: key,
        phone: "000",
        shippingAddress: "Fixture",
        items: [{ skuId, quantity: 1, unitSalePrice: 150 }],
      };
      const original = await orders.create({
        ...draft,
        shipping: {
          carrierName: "Fixture carrier",
          trackingCode: key,
          shippingFee: 20,
          shippingPayer: "CUSTOMER",
          customerShippingFee: 2345,
          codAmount: 1234,
        },
      });
      assert.equal(original.shipping?.codAmount, 170);
      assert.equal(original.shipping?.customerShippingFee, 20);
      await db.shippingRecord.update({
        where: { orderId: original.id },
        data: { codAmount: 5678, customerShippingFee: 4321 },
      });
      assert.equal((await orders.get(original.id)).shipping?.codAmount, 170);
      const orderList = await orders.list({ q: key });
      assert.ok(Array.isArray(orderList));
      assert.equal(orderList[0].shipping?.codAmount, 170);
      const waiting = { targetColumn: "SHIPPING", targetStatus: "WAITING" };
      const transit = { targetColumn: "SHIPPING", targetStatus: "IN_TRANSIT" };
      await orders.move(original.id, waiting);
      await orders.move(original.id, transit);
      const delivered = await orders.move(original.id, {
        targetColumn: "DELIVERED",
        targetStatus: "DELIVERED",
      });
      assert.ok(delivered.deliveredAt);
      assert.ok(delivered.shipping?.deliveredAt);
      assert.ok(delivered.shipping.shippedAt);
      const competing = await orders.create(draft);
      const earlier = await orders.move(competing.id, waiting);
      assert.equal(earlier.items[0].shortageQuantity, 1);
      const correction = {
        ...waiting,
        expectedStatus: "DELIVERED",
        expectedUpdatedAt: delivered.updatedAt.toISOString(),
      };
      await assert.rejects(
        orders.move(original.id, correction),
        (err: unknown) =>
          (err as { getResponse: () => { code: string } }).getResponse()
            .code === "DELIVERY_CORRECTION_CONFIRMATION_REQUIRED",
      );
      await assert.rejects(
        orders.move(original.id, {
          ...waiting,
          confirmDeliveryCorrection: true,
        }),
        (err: unknown) =>
          (err as { getResponse: () => { code: string } }).getResponse()
            .code === "ORDER_DELIVERY_CORRECTION_CHANGED",
      );
      const patched = await orders.updateShipping(original.id, {
        shippingFee: 30,
        codAmount: 1,
        customerShippingFee: 1,
      });
      assert.equal(patched?.codAmount, 180);
      await assert.rejects(
        orders.move(original.id, {
          ...correction,
          confirmDeliveryCorrection: true,
        }),
        (err: unknown) =>
          (err as { getResponse: () => { code: string } }).getResponse()
            .code === "ORDER_DELIVERY_CORRECTION_CHANGED",
      );
      const current = await orders.get(original.id);
      assert.deepEqual(current.deliveredAt, delivered.deliveredAt);
      const corrected = await orders.move(original.id, {
        ...correction,
        expectedUpdatedAt: current.updatedAt.toISOString(),
        confirmDeliveryCorrection: true,
      });
      assert.equal(corrected.status, "WAITING");
      assert.ok(corrected.shippingPriority > earlier.shippingPriority);
      assert.equal(corrected.deliveredAt, null);
      assert.equal(corrected.shipping?.deliveredAt, null);
      assert.equal(corrected.shipping?.shippedAt, null);
      assert.equal(corrected.shipping?.id, delivered.shipping.id);
      assert.equal(corrected.shipping?.trackingCode, key);
      assert.equal(corrected.items[0].shortageQuantity, 1);
      assert.equal(
        (await orders.get(earlier.id)).items[0].allocatedQuantity,
        1,
      );
      assert.equal(
        await db.expense.count({
          where: { sourceId: { startsWith: original.id + "/" } },
        }),
        0,
      );
      await assert.rejects(orders.move(original.id, transit));
      const edited = await orders.edit(original.id, {
        paymentMethod: "PREPAID",
      });
      assert.equal(edited.shipping?.codAmount, 30);
      const shopPays = await orders.updateShipping(original.id, {
        shippingPayer: "SHOP",
      });
      assert.equal(shopPays?.codAmount, 0);
      assert.equal(shopPays?.customerShippingFee, 0);
      const historicFields = await db.shippingRecord.findUniqueOrThrow({
        where: { orderId: original.id },
      });
      assert.equal(historicFields.codAmount, 5678);
      assert.equal(historicFields.customerShippingFee, 4321);
    } finally {
      await cleanupFixture(db, key);
    }
  },
);

test(
  "PostgreSQL serializes demand, preserves handoffs and records a return expense once",
  { skip: !databaseUrl },
  async () => {
    const db = fixtureDb();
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
      await receipts.confirm(receipt.id, {
        lines: [{ id: receipt.lines[0].id, receivedQuantity: 1 }],
      });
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
      await cleanupFixture(db, key);
    }
  },
);

test(
  "receipt undo preserves delivery facts and return correction respects existing Shipping demand",
  { skip: !databaseUrl },
  async () => {
    const db = fixtureDb();
    const store = new InventoryReconciliationService(db);
    const orders = new OrdersService(store);
    const receipts = new PurchasingService(store);
    const key = randomUUID();
    try {
      const product = await db.product.create({
        data: {
          name: "Test product",
          code: key,
          skus: {
            create: [
              { skuCode: key + "R", color: "Đỏ", size: "S" },
              { skuCode: key + "B", color: "Xanh", size: "M" },
            ],
          },
        },
        include: { skus: { orderBy: { skuCode: "desc" } } },
      });
      const [red, blue] = product.skus;
      const receipt = await receipts.create({
        supplierName: "Fixture supplier",
        isPaid: true,
        lines: [
          { skuId: red.id, orderedQuantity: 2, unitCost: 60 },
          { skuId: blue.id, orderedQuantity: 1, unitCost: 80 },
        ],
      });
      assert.ok(receipt.lines.every((line) => line.receivedQuantity === 0));
      const confirmed = await receipts.confirm(receipt.id, {});
      assert.ok(
        confirmed.lines.every(
          (line) => line.receivedQuantity === line.orderedQuantity,
        ),
      );
      await assert.rejects(
        receipts.edit(receipt.id, {
          expectedStatus: "DRAFT",
          expectedReceivedAt: null,
          lines: receipt.lines.map(({ skuId, orderedQuantity, unitCost }) => ({
            skuId,
            orderedQuantity,
            unitCost,
          })),
        }),
        (error: unknown) => {
          assert.equal(
            (error as { getResponse: () => { code: string } }).getResponse()
              .code,
            "RECEIPT_CONFIRMATION_CHANGED",
          );
          return true;
        },
      );
      assert.ok(
        (await receipts.get(receipt.id)).lines.every(
          (line) => line.receivedQuantity > 0,
        ),
      );
      const draft = {
        customerName: "Test",
        phone: "000",
        shippingAddress: "Test",
        items: [red, blue].map((sku) => ({
          skuId: sku.id,
          quantity: 1,
          unitSalePrice: 150,
        })),
      };
      const original = await orders.create({
        ...draft,
        items: [draft.items[0], ...draft.items],
      });
      const waiting = { targetColumn: "SHIPPING", targetStatus: "WAITING" };
      const transit = { targetColumn: "SHIPPING", targetStatus: "IN_TRANSIT" };
      const delivery = { targetColumn: "DELIVERED", targetStatus: "DELIVERED" };
      const returning = { targetColumn: "RETURN", targetStatus: "RETURNING" };
      await orders.move(original.id, waiting);
      const shipped = await orders.move(original.id, transit);
      const delivered = await orders.move(original.id, delivery);
      const expectedReceivedAt = confirmed.receivedAt!.toISOString();
      await assert.rejects(
        receipts.unconfirm(receipt.id, {
          expectedReceivedAt: "2020-01-01T00:00:00.000Z",
        }),
        (error: unknown) => {
          assert.equal(
            (error as { getResponse: () => { code: string } }).getResponse()
              .code,
            "RECEIPT_CONFIRMATION_CHANGED",
          );
          return true;
        },
      );
      const unconfirmed = await receipts.unconfirm(receipt.id, {
        expectedReceivedAt,
      });
      assert.equal(unconfirmed.status, "DRAFT");
      assert.equal(unconfirmed.isPaid, true);
      assert.equal(unconfirmed.receivedAt, null);
      assert.ok(unconfirmed.lines.every((line) => line.receivedQuantity === 0));
      assert.equal(
        await db.stockLot.count({
          where: { receiptLine: { receiptId: receipt.id } },
        }),
        0,
      );
      const shortDelivered = await orders.get(original.id);
      assert.equal(shortDelivered.status, "DELIVERED");
      assert.deepEqual(shortDelivered.deliveredAt, delivered.deliveredAt);
      assert.ok(
        shortDelivered.items.every(
          (item) => item.shortageQuantity === item.quantity && item.cogs === 0,
        ),
      );
      await assert.rejects(
        receipts.unconfirm(receipt.id, { expectedReceivedAt }),
      );
      await receipts.confirm(receipt.id, {});
      assert.deepEqual(
        (await orders.get(original.id)).items.map((item) => item.cogs),
        delivered.items.map((item) => item.cogs),
      );

      await orders.move(original.id, returning);
      const completed = await orders.move(original.id, {
        targetColumn: "RETURN",
        targetStatus: "RETURN_COMPLETED",
        actualReturnShippingFee: 40,
      });
      const sourceId =
        original.id + "/" + completed.returnCompletedAt!.toISOString();
      const manual = await db.expense.create({
        data: { expenseDate: new Date(), amount: 40, description: key },
      });
      const competing = await orders.create(draft);
      await orders.move(competing.id, waiting);

      await assert.rejects(
        orders.move(original.id, delivery),
        (error: unknown) => {
          assert.equal(
            (error as { getResponse: () => { code: string } }).getResponse()
              .code,
            "RETURN_CORRECTION_CONFIRMATION_REQUIRED",
          );
          return true;
        },
      );
      const correction = {
        ...delivery,
        expectedStatus: "RETURN_COMPLETED",
        confirmReturnCorrection: true,
      };
      const staleCorrection = (updatedAt: Date) =>
        assert.rejects(
          orders.move(original.id, {
            ...correction,
            expectedUpdatedAt: updatedAt.toISOString(),
          }),
          (error: unknown) => {
            assert.equal(
              (error as { getResponse: () => { code: string } }).getResponse()
                .code,
              "ORDER_RETURN_CORRECTION_CHANGED",
            );
            return true;
          },
        );
      await orders.updateShipping(original.id, { trackingCode: key });
      await staleCorrection(completed.updatedAt);
      const editedShipping = await orders.get(original.id);
      await orders.edit(original.id, {
        items: editedShipping.items.map(
          ({ skuId, quantity, unitSalePrice }) => ({
            skuId,
            quantity,
            unitSalePrice,
          }),
        ),
      });
      await staleCorrection(editedShipping.updatedAt);
      await assert.rejects(
        orders.move(original.id, correction),
        (error: unknown) => {
          const response = (
            error as {
              getResponse: () => {
                code: string;
                details: { shortages: { color: string }[] };
              };
            }
          ).getResponse();
          assert.equal(response.code, "ORDER_STOCK_INSUFFICIENT");
          assert.deepEqual(
            response.details.shortages.sort((a, b) =>
              a.color.localeCompare(b.color),
            ),
            [
              {
                productName: product.name,
                color: "Đỏ",
                size: "S",
                required: 2,
                allocated: 1,
                missing: 1,
              },
              {
                productName: product.name,
                color: "Xanh",
                size: "M",
                required: 1,
                allocated: 0,
                missing: 1,
              },
            ],
          );
          return true;
        },
      );
      assert.equal((await orders.get(original.id)).status, "RETURN_COMPLETED");
      assert.equal(
        (await db.expense.findUniqueOrThrow({ where: { sourceId } })).amount,
        40,
      );
      assert.ok(
        (await orders.get(competing.id)).items.every(
          (item) => item.shortageQuantity === 0,
        ),
      );

      await orders.cancel(competing.id);
      const restored = await orders.move(original.id, correction);
      assert.equal(restored.status, "DELIVERED");
      assert.equal(restored.returnCompletedAt, null);
      assert.deepEqual(restored.deliveredAt, delivered.deliveredAt);
      assert.deepEqual(
        restored.shipping?.deliveredAt,
        delivered.shipping?.deliveredAt,
      );
      assert.deepEqual(
        restored.shipping?.shippedAt,
        shipped.shipping?.shippedAt,
      );
      assert.equal(restored.shipping?.actualReturnShippingFee, 0);
      assert.equal(await db.expense.findUnique({ where: { sourceId } }), null);
      assert.equal(
        (await db.expense.findUniqueOrThrow({ where: { id: manual.id } }))
          .amount,
        40,
      );

      await orders.move(original.id, returning);
      const restoredHandoff = await orders.move(original.id, {
        ...transit,
        confirmReturnCorrection: true,
      });
      assert.equal(restoredHandoff.status, "IN_TRANSIT");
      assert.deepEqual(
        restoredHandoff.shipping?.shippedAt,
        shipped.shipping?.shippedAt,
      );
      assert.equal(restoredHandoff.deliveredAt, null);
      assert.equal(restoredHandoff.shipping?.deliveredAt, null);
    } finally {
      await cleanupFixture(db, key);
    }
  },
);
