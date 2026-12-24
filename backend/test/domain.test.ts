import assert from "node:assert/strict";
import test from "node:test";
import {
  canRestore,
  type Demand,
  type Lot,
  StockAllocationService,
  validTransition,
} from "../src/domain/allocation.ts";
const allocator = new StockAllocationService();
function item(
  id: string,
  status: string,
  priority: number,
  quantity: number,
): Demand {
  return {
    id,
    quantity,
    skuId: "sku",
    order: { status, newColumnSortOrder: priority, shippingPriority: priority },
    allocations: [],
  };
}
function lot(
  id: string,
  day: number,
  receivedQuantity: number,
  unitCost: number,
): Lot {
  return {
    id,
    skuId: "sku",
    receivedQuantity,
    unitCost,
    receivedAt: new Date(2025, 0, day),
  };
}
test("FIFO is ordered by receipt date independently from order priority", () => {
  const { rows } = allocator.project(
    [item("first", "NEW", 1, 10), item("carrier", "WAITING", 99, 12)],
    [lot("late", 2, 20, 110000), lot("early", 1, 10, 100000)],
    false,
  );
  const cogs = rows
    .filter((r) => r.orderItemId === "carrier")
    .reduce((sum, r) => sum + r.unitCost * r.allocatedQuantity, 0);
  assert.equal(cogs, 1220000);
  assert.equal(rows.find((r) => r.orderItemId === "first")?.stockLotId, "late");
});
test("manual New order determines partial reservations and zero-cost shortage", () => {
  const demand = [
    item("second", "NEW", 2, 4),
    item("first", "CONFIRMED", 1, 3),
  ];
  const result = allocator.project(demand, [lot("supply", 1, 5, 70)], false);
  assert.deepEqual(
    result.rows.map((r) => [r.orderItemId, r.allocatedQuantity, r.unitCost]),
    [
      ["first", 3, 70],
      ["second", 2, 70],
      ["second", 2, 0],
    ],
  );
  assert.equal(result.balances[0].available, 0);
});
test("Returning holds its lot and completed returns and cancellations have no demand", () => {
  const returned = item("held", "RETURNING", 5, 2);
  returned.allocations = [{ stockLotId: "original", allocatedQuantity: 2 }];
  const { rows } = allocator.project(
    [
      item("waiting", "WAITING", 1, 2),
      returned,
      item("cancel", "CANCELLED", 1, 90),
      item("finished", "RETURN_COMPLETED", 1, 90),
    ],
    [lot("other", 1, 2, 100), lot("original", 2, 2, 200)],
    false,
  );
  assert.deepEqual(
    rows.map((r) => [r.orderItemId, r.stockLotId]),
    [
      ["held", "original"],
      ["waiting", "other"],
    ],
  );
});
test("confirmed receipt reduction keeps delivered demand and reprices replenishment", () => {
  const sale = item("sale", "DELIVERED", 1, 3);
  assert.equal(
    allocator.project([sale], [lot("receipt", 1, 2, 50)], true).rows[1]
      .allocatedQuantity,
    1,
  );
  const replenished = allocator.project(
    [sale],
    [lot("receipt", 1, 2, 50), lot("next", 2, 1, 80)],
    false,
  );
  assert.equal(
    replenished.rows.reduce((v, r) => v + r.unitCost * r.allocatedQuantity, 0),
    180,
  );
});
test("reducing a handoff keeps the oldest pinned lot regardless of allocation row order", () => {
  const sale = item("sale", "DELIVERED", 1, 1);
  const lots = [
    lot("second", 2, 1, 200),
    lot("unrelated", 0, 1, 5),
    lot("first", 1, 1, 100),
  ];
  const existing = [
    { stockLotId: "second", allocatedQuantity: 1 },
    { stockLotId: "first", allocatedQuantity: 1 },
  ];
  for (const allocationOrder of [existing, [...existing].reverse()]) {
    sale.allocations = allocationOrder;
    const { rows } = allocator.project([sale], lots, false);
    assert.deepEqual(
      rows.map((r) => [r.stockLotId, r.unitCost]),
      [["first", 100]],
    );
  }
});
test("historical replay covers handed-off demand first and leaves waiting shortage visible", () => {
  const { rows } = allocator.project(
    [item("one", "DELIVERED", 1, 2), item("other", "WAITING", 2, 2)],
    [lot("receipt", 1, 2, 50)],
    true,
  );
  assert.deepEqual(
    rows.map((r) => [r.orderItemId, r.allocationKind, r.allocatedQuantity]),
    [
      ["one", "STOCK", 2],
      ["other", "SHORTAGE", 2],
    ],
  );
});
test("transition matrix enforces handoff and column agreement", () => {
  assert.equal(validTransition("WAITING", "NEW", "NEW"), true);
  assert.equal(validTransition("IN_TRANSIT", "NEW", "NEW"), true);
  assert.equal(validTransition("IN_TRANSIT", "NEW", "CONFIRMED"), false);
  assert.equal(validTransition("DELIVERED", "NEW", "NEW"), false);
  assert.equal(validTransition("NEW", "DELIVERED", "DELIVERED"), false);
  assert.equal(validTransition("NEW", "RETURN", "RETURNING"), false);
  assert.equal(validTransition("NEW", "SHIPPING", "IN_TRANSIT"), false);
  assert.equal(validTransition("WAITING", "RETURN", "IN_TRANSIT"), false);
  assert.equal(validTransition("WAITING", "SHIPPING", "IN_TRANSIT"), true);
  assert.equal(validTransition("IN_TRANSIT", "DELIVERED", "DELIVERED"), true);
  assert.equal(validTransition("DELIVERED", "SHIPPING", "WAITING"), true);
  assert.equal(validTransition("DELIVERED", "SHIPPING", "IN_TRANSIT"), false);
  assert.equal(validTransition("DELIVERED", "RETURN", "RETURNING"), true);
  assert.equal(
    validTransition("RETURNING", "RETURN", "RETURN_COMPLETED"),
    true,
  );
  for (const current of ["RETURNING", "RETURN_COMPLETED"]) {
    assert.equal(validTransition(current, "NEW", "NEW"), true);
    assert.equal(validTransition(current, "SHIPPING", "WAITING"), true);
    assert.equal(validTransition(current, "SHIPPING", "IN_TRANSIT"), true);
    assert.equal(validTransition(current, "DELIVERED", "DELIVERED"), true);
    assert.equal(validTransition(current, "NEW", "CONFIRMED"), false);
    assert.equal(validTransition(current, "SHIPPING", "DELIVERED"), false);
  }
});
test("restore window includes its exact 24-hour boundary", () => {
  const epoch = new Date(0);
  assert.equal(canRestore(epoch, new Date(86400000)), true);
  assert.equal(canRestore(epoch, new Date(86400001)), false);
});
