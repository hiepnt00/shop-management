# 05 — Critical Workflows

## Create order
1. Validate customer and lines.
2. Newly selected SKUs must be active.
3. Persist order and order items.
4. Create one empty shipping record in the same transaction.
5. Reconcile New demand after Shipping demand, following persisted New priority (approved rules in 01).
6. Return current stock readiness.

## New → Shipping/Waiting
1. Validate transition.
2. Set Shipping/Waiting.
3. Recalculate affected SKUs.
4. Allocate to Shipping orders first, then New orders.
5. Keep shortage remainder in queue.
6. Do not block because of shortage.

## Waiting → In Transit
1. Validate transition.
2. Read authoritative allocations inside transaction.
3. Require every order item fully allocated.
4. If short, return `409 ORDER_STOCK_INSUFFICIENT` with an aggregate for each missing SKU and enough information to identify it by product, color and size.
5. Otherwise set In Transit. This means actual carrier handoff.

## Shipping → New

1. Read the current order while holding the inventory writer lock.
2. For an In Transit order, use the operator's move as confirmation that the goods have physically arrived back at the shop. Match the handoff timestamp they saw to the active shipping record.
3. Set the order to New/NEW at the bottom of manual priority, clear the current handoff time and retain its single shipping record, carrier, tracking and COD.
4. Reconcile affected SKUs in the same transaction. Waiting and other higher-priority demand can take the released allocation. This correction does not create a return-shipping expense.

## Mark Delivered
1. Validate from In Transit.
2. Require full allocation.
3. Set Delivered and `deliveredAt`.
4. Recognize revenue at this timestamp.
5. Recognize FIFO COGS.
6. Record the derived collection in the Dashboard. Include merchandise for COD orders and include outbound freight only when the customer pays it.
7. Commit atomically.

## Correct a mistaken delivery
Selecting Shipping for a Delivered order confirms the goods are back at the
shop. The API checks the confirmation flag and order version under the inventory writer lock.
It clears the delivery and handoff timestamps, moves the order to Waiting at
the end of Shipping priority, and reconciles allocation and reports together.
Waiting can show a shortage if earlier orders take priority. The shipping
record and its entered fee are retained.

## Receive stock
Confirm the whole quantity entered on the receipt by default. For each affected SKU:
1. Create/update lot from the received quantity.
2. Demand priority: Shipping (including Waiting), then New in manual order.
3. Allocate physical units to demand.
4. Assign FIFO lots oldest first.
5. Split allocations across lots as needed.
6. Uncovered quantity remains shortage with temporary COGS zero.
7. Update current allocation and inventory projection.
8. Commit atomically.

To correct a receipt accidentally marked as received, confirm the undo, move
the receipt to Draft, clear its receipt time and quantities received, and remove
its lots. Replay FIFO for impacted SKUs and preserve existing delivery facts.
Uncovered demand becomes shortage. Confirming again creates stock at the new
confirmation time.

## Cancel
1. Mark cancelled; set current `cancelledAt = now`.
2. Release all reservations.
3. Remove shortage demand.
4. Reallocate released stock to other orders by priority.
5. Hide from main Kanban; show in Cancelled Orders.
6. Keep order and transaction data.
7. Do not create status-history record.

## Restore
1. Confirm currently cancelled.
2. Check `now <= cancelledAt + 24 hours` using backend time.
3. If expired, return `409 RESTORE_WINDOW_EXPIRED`.
4. Set New/NEW; clear cancelledAt.
5. Put at bottom of New priority.
6. Recalculate stock and shortage.
7. If cancelled again, a fresh 24h window starts.

## Return/Returning
- Valid from In Transit or Delivered.
- Keep reservations and shortage demand.
- Do not add returned goods to stock yet.

## Return Completed
1. Validate from Return/Returning.
2. Set Return Completed and `returnCompletedAt`.
3. Order revenue and COGS become zero.
4. Release held stock and return goods to available inventory.
5. Remove remaining shortage demand.
6. Reallocate released stock by priority.
7. Create one Expense: date = completion time, amount = actual return shipping fee, note `Phí vận chuyển hoàn hàng`.
8. Use unique source linkage to prevent duplicate expense.
9. Commit atomically.

## Correct a mistaken return status
The operator selects the actual state of the goods. New and Waiting receive
the order at the end of the appropriate queue. These are the default states
for a drop into New or Shipping. Select In Transit explicitly from the order
detail when the carrier has the goods. Restoring In Transit or
Delivered requires full allocation. When undoing a completed return, first
allocate at the end of Waiting if the destination requires full allocation.
A shortage rolls back the whole correction. A successful reversal of
completion removes its linked automatic expense and recalculates inventory and
reports. Restoring a prior delivery uses its original delivery date.

## Edit order in any state
1. Load current state and affected SKUs.
2. New SKU selections must be active; existing deleted references remain readable.
3. Apply edit.
4. Recalculate affected allocations, shortages and FIFO.
5. Recalculate revenue/COGS/profit by current state.
6. Delivered remains recognized as delivered; do not silently revert.
7. Return Completed remains zero revenue/COGS and must not re-consume or return stock twice.
8. Recalculate shipping/COD/dashboard dependencies.
9. Commit atomically or rollback completely.

## Edit confirmed receipt
1. Identify affected SKUs and dependent order allocations/costs.
2. Apply receipt changes.
3. Rebuild/recalculate lots in FIFO order.
4. Recalculate dependent order-item cost allocations.
5. Preserve delivered quantities.
6. If supply is insufficient, create shortage with temporary zero COGS.
7. Recalculate physical/reserved/available quantities and financial aggregates.
8. Commit atomically.

### Reconciliation order used by the backend

Every inventory writer takes the same transaction-scoped PostgreSQL advisory lock before
reading stock. Under READ COMMITTED the next writer sees the preceding committed projection.
Changes to orders, lots, shortages, allocations and generated expenses commit atomically.

Reconcile each affected SKU independently. Existing In Transit, Delivered and Returning
allocations retain the lots already handed off during ordinary reconciliation. Cover
outstanding demand for those orders in persisted Shipping entry order. Then allocate to
Waiting in Shipping entry order, followed by New and Confirmed in manual New order. A
stable item ID resolves equal positions within an order. Cancelled and Return Completed
orders have no demand.

On a confirmed receipt quantity change, line addition or removal, replay the affected
SKU using that same demand order. Assign lots in receipt confirmation time order, with
stable lot ID breaking equal timestamps. A unit-cost-only change retains the lot and
updates every linked cost. Replenishment covers surviving shortages while preserving
delivered quantities, delivery timestamps and lifecycle states.

Physical stock in the inventory summary includes units reserved at the shop. Units
with the carrier stay assigned to the order and unavailable for sale. Completing a
return releases those units once. Entering Returning removes the order's sale from
recognized revenue and COGS.

## Replace/remove image
1. Validate format, size and count.
2. Store new file with unique key.
3. Update DB association/position.
4. After DB commit, delete old unreferenced file.
5. Retry cleanup on storage failure.
6. Never delete old file before DB update succeeds.

