# 07 — Testing Strategy

Inventory and financial correctness take priority over UI polish.

## Unit tests
### FIFO
- Single lot, multiple lots, exact lot boundary.
- Order consumes across lots.
- Shortage has temporary zero COGS.
- Receipt replenishment updates COGS.
- Receipt cost/quantity edit deterministically recalculates downstream costs.

### Priority
- Shipping/Waiting outranks New.
- New follows persisted sort order.
- Partial allocation and multiple SKUs.
- Restore inserts at bottom.
- Cancellation/return release reallocates by current priority.

### State machine
- Valid transitions.
- New → Delivered rejected.
- New → Return rejected.
- Waiting → In Transit blocked if short.
- In Transit → Delivered blocked if short.
- Delivered → Return allowed.
- Delivered → Waiting requires confirmation and a current order version. It clears delivery and handoff dates and rejoins the Waiting queue.
- Returning does not release stock.
- Return Completed releases stock.

### Finance
- Profit formula.
- Delivered recognition date.
- Return Completed revenue/COGS zero.
- Return shipping fee is separate expense.
- Total expense includes confirmed purchase, general and advertising costs and outbound freight paid by the shop for delivered orders.
- COD uses the current subtotal and customer-paid freight. Test both payers for COD and prepaid orders and verify the result after editing the order.
- Purchase cash spend is not double-subtracted alongside COGS.

## PostgreSQL integration tests
- Order + shipping record atomic.
- Concurrent allocations cannot reserve same unit.
- Receipt confirmation receives the ordered quantity by default and creates one lot per line. Undo clears lots, preserves delivered facts and allows a fresh confirmation.
- Duplicate confirmation rejected.
- Confirmed receipt edit recalculates dependent COGS.
- Cancel releases and reallocates.
- Restore inside 24h succeeds; after 24h fails.
- Re-cancel starts new window.
- Return completion creates exactly one expense.
- Repeated return completion cannot duplicate stock/expense.
- Delivered order edit recalculates.
- Return Completed edit does not reactivate revenue/COGS.
- Soft delete referenced product does not break open order/receipt.

## E2E scenarios

### Shortage
SKU has one unit; two orders each need one. Move both to Shipping/Waiting. First receives one, second is short. Second cannot enter In Transit. Receive one more; second gets allocated but remains Waiting until user acts.

### FIFO
Receive 10 at 100,000 and 20 at 110,000. Deliver 12. COGS = 1,220,000.

### Cancel/restore
Cancel an order with reservation and shortage. Verify release and reallocation. Restore within 24h; verify New/NEW at bottom and recalculation. Restore after 24h must fail.

### Return
Deliver, move to Returning: stock remains held; remove order revenue and COGS from recognized sales. Complete return: revenue/COGS zero, goods returned and reallocated, one return expense.

Correct both Returning and Return Completed directly from a drop or the
detail action. A completed-return correction must preserve earlier
allocations. A failed attempt must leave the ledger, expenses and order
unchanged. On a successful correction back to a prior delivery, verify the
date, revenue and linked automatic expense.

### Receipt edit
Receive different-cost lots, deliver orders, edit earlier receipt. Verify FIFO costs recalculate. If quantity becomes insufficient, shortage and temporary zero COGS appear. Replenishment updates costs.

### Workspace controls
Exercise the four theme swatches, desktop sidebar persistence, compact confirmation
and top-center toast timing. Verify that a form error toast can be dismissed
while the form stays open.

Test localized field validation, including blank input and real zero amounts.
Verify the COD list opens directly to shipping fields and saves from that modal.
Check the exact clipboard text from both the order card and order detail.

### Dashboard lifecycle
Verify delivery metrics disappear when a sale enters Returning or is cancelled.
Verify completing a return records one fee on the completion date. Verify fee
edits, reversing the return and restoring a cancellation update the related
totals and counts. The status chart groups the current states by order date.

### Search and paging
Verify a result set across two API pages, searches by variant, supplier and
cost fields, and page reset on a new keyword or page size. Check that pager
controls fit a 320 px viewport. Verify the delivery and return filters align
with their columns during horizontal scrolling and apply independent date
bounds. Verify keyword search on Cancelled sends no date bounds and that hidden
New priorities survive filtering on the board.
Order cost fixtures cover multiple FIFO lots and shortages.

## Invariants
- Available physical stock never negative.
- Allocated lot quantity cannot exceed eligible lot quantity.
- Order item quantity = fulfilled quantity + shortage quantity, subject to current lifecycle state.
- One shipping record per order.
- At most one generated return expense per return completion.
- Re-running deterministic recalculation with same inputs yields same output.
- Deleted products cannot be newly selected; historical references remain readable.

Use synthetic customer/product data only in tests.

