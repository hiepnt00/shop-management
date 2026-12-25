import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import test from "node:test";

const base = process.env.SHOP_TEST_API_URL;
test(
  "receipt correction, FIFO delivery and return flow through the public API",
  { skip: !base },
  async () => {
    const headers = {
      "Content-Type": "application/json",
      "X-Requested-With": "XMLHttpRequest",
    };
    const auth = await fetch(base + "/auth/login", {
      method: "POST",
      headers,
      body: JSON.stringify({
        username: process.env.INITIAL_ADMIN_USERNAME,
        password: process.env.INITIAL_ADMIN_PASSWORD,
      }),
    });
    assert.equal(auth.status, 200);
    headers.Cookie = auth.headers.get("set-cookie").split(";")[0];
    async function request(path, method = "GET", data) {
      const res = await fetch(base + path, {
        method,
        headers,
        body: data === undefined ? undefined : JSON.stringify(data),
      });
      assert.ok(res.ok, method + " " + path + " returned " + res.status);
      return res.json();
    }
    const tag = "FIFO-" + randomUUID();
    const product = await request("/products", "POST", {
      code: tag,
      name: "FIFO fixture",
      skus: [{ skuCode: tag }],
    });
    const skuId = product.skus[0].id;
    async function receive(quantity, unitCost) {
      const line = {
        skuId,
        orderedQuantity: quantity,
        unitCost,
      };
      const draft = await request("/purchase-receipts", "POST", {
        supplierName: "Fixture",
        lines: [line],
      });
      const received = await request(
        "/purchase-receipts/" + draft.id + "/confirm",
        "POST",
        {},
      );
      assert.equal(received.lines[0].receivedQuantity, quantity);
      return received;
    }
    const early = await receive(10, 100000);
    await receive(20, 110000);
    const order = await request("/orders", "POST", {
      customerName: "Synthetic FIFO",
      phone: "000",
      shippingAddress: "Fixture",
      items: [{ skuId, quantity: 12, unitSalePrice: 200000 }],
    });
    const path = "/orders/" + order.id;
    const move = (targetColumn, targetStatus, extra = {}) =>
      request(path + "/transition", "POST", {
        targetColumn,
        targetStatus,
        ...extra,
      });
    await move("SHIPPING", "WAITING");
    await move("SHIPPING", "IN_TRANSIT");
    const delivered = await move("DELIVERED", "DELIVERED");
    assert.equal(delivered.items[0].cogs, 1220000);
    const before = await request("/dashboard/summary");
    await request("/purchase-receipts/" + early.id, "PATCH", {
      lines: [
        { skuId, orderedQuantity: 10, receivedQuantity: 8, unitCost: 100000 },
      ],
    });
    const edited = await request(path);
    assert.equal(edited.status, "DELIVERED");
    assert.equal(edited.items[0].quantity, 12);
    assert.equal(edited.items[0].cogs, 1240000);
    assert.equal(
      (await request("/dashboard/summary")).profit,
      before.profit - 20000,
    );
    const receiptPath = "/purchase-receipts/" + early.id;
    const reopened = await request(receiptPath + "/unconfirm", "POST", {
      expectedReceivedAt: early.receivedAt,
    });
    assert.equal(reopened.status, "DRAFT");
    assert.equal(reopened.receivedAt, null);
    assert.equal(reopened.lines[0].receivedQuantity, 0);
    const repriced = await request(path);
    assert.equal(repriced.deliveredAt, delivered.deliveredAt);
    assert.equal(repriced.items[0].cogs, 1320000);
    await request(receiptPath + "/confirm", "POST", {
      lines: [{ id: reopened.lines[0].id, receivedQuantity: 8 }],
    });
    const returning = await move("RETURN", "RETURNING");
    assert.equal(returning.items[0].allocatedQuantity, 12);
    assert.equal(
      (await request("/dashboard/summary")).revenue,
      before.revenue - 2400000,
    );
    await move("RETURN", "RETURN_COMPLETED", {
      actualReturnShippingFee: 25000,
    });
    await move("RETURN", "RETURN_COMPLETED", {
      actualReturnShippingFee: 25000,
    });
    const expenses = await request("/expenses?limit=500");
    const generated = expenses.filter((e) =>
      e.sourceId?.startsWith(order.id + "/"),
    );
    assert.equal(generated.length, 1);
    assert.equal(generated[0].amount, 25000);
    const inventory = (await request("/inventory/summary?limit=500")).find(
      (s) => s.skuId === skuId,
    );
    assert.equal(inventory.available, 28);
    const restored = await move("DELIVERED", "DELIVERED", {
      expectedStatus: "RETURN_COMPLETED",
      confirmReturnCorrection: true,
    });
    assert.equal(restored.deliveredAt, delivered.deliveredAt);
    assert.equal(restored.items[0].allocatedQuantity, 12);
    assert.equal(restored.returnCompletedAt, null);
    assert.equal(restored.shipping.actualReturnShippingFee, 0);
    assert.ok(
      (await request("/expenses?limit=500")).every(
        (expense) => expense.id !== generated[0].id,
      ),
    );
  },
);
