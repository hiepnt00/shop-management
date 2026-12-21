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
- Returning does not release stock.
- Return Completed releases stock.

### Finance
- Profit formula.
- Delivered recognition date.
- Return Completed revenue/COGS zero.
- Return shipping fee is separate expense.
- Total expense includes confirmed purchase, general and advertising costs.
- Purchase cash spend is not double-subtracted alongside COGS.

## PostgreSQL integration tests
- Order + shipping record atomic.
- Concurrent allocations cannot reserve same unit.
- Receipt confirmation creates lots once.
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

### Receipt edit
Receive different-cost lots, deliver orders, edit earlier receipt. Verify FIFO costs recalculate. If quantity becomes insufficient, shortage and temporary zero COGS appear. Replenishment updates costs.

## Invariants
- Available physical stock never negative.
- Allocated lot quantity cannot exceed eligible lot quantity.
- Order item quantity = fulfilled quantity + shortage quantity, subject to current lifecycle state.
- One shipping record per order.
- At most one generated return expense per return completion.
- Re-running deterministic recalculation with same inputs yields same output.
- Deleted products cannot be newly selected; historical references remain readable.

Use synthetic customer/product data only in tests.

