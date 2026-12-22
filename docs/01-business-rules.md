# 01 — Approved Business Rules

This is the source of truth for product behavior.

## Products and SKUs
- Each product color/size combination is an independent SKU with its own stock, purchase lots, FIFO cost and sales quantities.
- Each SKU supports up to five images in five square slots. Its first saved image is representative. The product list uses the first image of its first listed SKU, ordered by SKU code.
- Images are stored in file/object storage; DB stores metadata and storage key/URL.
- No image snapshot on order. Historical orders show the current primary image of the exact SKU on each line.
- Removing/replacing an image deletes the old file after DB update succeeds and only if no other record references it. Failed cleanup must be retryable.
- Product deletion is soft deletion and allowed even if referenced by open orders or purchase receipts.
- Deleted products/SKUs remain readable in historical records and usable for recalculation, but are excluded from new transaction selectors.
- Soft delete must not cancel orders, release stock or change financial values.

## Purchase receipts
- SKU must exist before adding to receipt.
- One receipt can contain many SKUs and one supplier text name.
- Each line stores ordered quantity, actual received quantity and unit cost.
- Receipt is confirmed once; multiple partial receipt events are not supported.
- Actual received quantity may be less than ordered; only actual received quantity enters physical stock.
- Confirmed receipts remain editable: supplier, products, quantities, prices, add/remove lines.
- No receipt edit-history feature.
- Editing confirmed receipt recalculates affected FIFO lots, downstream order COGS, inventory, shortages, profit and dashboard.
- If receipt quantity is reduced below already fulfilled demand, allow save. Never rewrite delivered quantities. Uncovered quantity becomes shortage with temporary zero COGS until replenished.

## Inventory and allocation
Track separately: physical on-hand, reserved, available, shortage, incoming-not-received.
- Negative/uncovered demand can be valid because shop accepts preorders. Never reject an order solely for insufficient stock.
- Allocation priority: (1) all Shipping-column orders including Waiting, (2) New-column orders in persisted drag/drop order.
- Priority allocation is independent from FIFO costing.
- Allocate independently per SKU/order item. Partial allocation allowed; remainder stays in shortage queue.
- New column alone supports drag/drop ordering. Other columns do not.
- When stock arrives or is released by cancellation/return, automatically reallocate by current priority.
- Restored orders are inserted at bottom of New priority.

## FIFO
- FIFO selects oldest eligible received stock lot for COGS.
- Example: 10 units at 100,000 and 20 at 110,000; selling 12 gives COGS 1,220,000.
- Shortage quantity has temporary zero COGS until stock is received and allocated.
- FIFO lot ordering must never be confused with order priority.
- Receipt edits may recalculate COGS for historical delivered orders.

## Kanban and statuses
Four columns:
- New: NEW / CONFIRMED; default NEW; small switch toggles.
- Shipping: WAITING / IN_TRANSIT; default WAITING when moved into column.
- Return: RETURNING / RETURN_COMPLETED; default RETURNING.
- Delivered: DELIVERED only; no switch.

Meaning:
- WAITING means in shipping workflow but not yet handed to carrier.
- User changes to IN_TRANSIT only after actual carrier handoff.
- New → Shipping/Waiting is allowed despite shortage.
- Waiting → In Transit requires all items fully allocated.
- Delivered requires all items fully allocated.
- Normal transitions: New → Shipping/Waiting → Shipping/In Transit → Delivered.
- In Transit → Return/Returning is allowed.
- Delivered → Return/Returning is allowed.
- No direct New → Delivered or New → Return.
- WAITING and IN_TRANSIT can return to NEW at the bottom of the New queue. For IN_TRANSIT the operator must explicitly confirm the goods are physically back at the shop. Clear the current handoff timestamp, keep the shipping record and recalculate allocation at New priority in the same transaction. This correction does not generate a return-shipping expense.
- No arbitrary jumps/reverse transitions. Backend enforces all transitions.
- No order status/action history feature.

## Editing orders
- Orders may be edited in every current state, including Delivered and Return Completed.
- Recalculate stock reservation, shortage, queue, FIFO, revenue, COGS, profit, COD, shipping and dashboard.
- Respect current state; editing Return Completed must not reactivate it as a sale.
- Do not silently change lifecycle state as a side effect of editing details.
- If edit causes shortage for a previously delivered order, do not rewrite the delivery fact or quantity; reconcile allocation/cost and expose shortage.

## Cancellation and restore
- Cancelled orders leave main Kanban but remain stored.
- Cancellation releases reservations and removes shortage demand; released stock reallocates by priority.
- No hard delete of transactional orders.
- Separate Cancelled Orders table with search by order code, customer name, phone; filter by cancellation date.
- Within 24 hours of current cancellation: green border/status and enabled Restore button.
- After 24 hours: restore disabled; create a new order to proceed.
- Backend checks 24h from current cancelledAt.
- Restore sets New/NEW, clears cancelledAt, puts order at bottom of New priority, recalculates stock/shortage.
- Re-cancel starts a new 24h window.
- No cancellation/restore history. Keep only current cancelled state and current cancelledAt.

## Returns
- Return/Returning does not release reservations, add stock or remove shortage demand.
- Return/Return Completed releases reservations, returns goods to available stock (assumed resellable), reallocates, and sets order revenue and COGS to zero.
- Actual return shipping fee creates separate expense dated at completion with description `Phí vận chuyển hoàn hàng`.
- Generated expense must not duplicate on retry.
- Return shipping expense is not order revenue/profit; it is business expense.

## Shipping and COD
- Exactly one shipping record per order, created in same DB transaction as order.
- Manual carrier, tracking, shipping fee, payer, COD. Carrier fields are independent; no SPX binding/integration.
- Shipping fee and COD are separate. Do not calculate carrier rates.
- COD: when order becomes Delivered, treat money as received by shop.
- Prepaid: COD defaults to zero.
- No separate COD reconciliation.
- If return completed, order revenue and collected amount are treated as zero.

## Expenses and advertising
- General expense has only date, amount, description.
- Advertising records are manual add/edit/delete, independent of order/product/fanpage/campaign. No Meta sync.
- Keep BC ADS as a separate cost module.

## Dashboard and finance
Retain: Actual Profit, Capital Spent, Money Collected (`Thu lại`), Top 10 products, Orders by status.
Add: Total Expenses, Revenue over time, Profit over time. All charts have date range; default all time.
Profit = Revenue - COGS - Shop-paid shipping + Customer-paid shipping - General expenses - Advertising expenses.
- Only Delivered orders contribute revenue and COGS.
- Return Completed has zero order revenue and COGS.
- Revenue recognition date = time order becomes Delivered, not order creation date.
- Purchase spend recognition = receipt confirmation date.
- General expense date = entered date; advertising date = record date.
- Return shipping expense date = return completion date.
- Total expense = confirmed purchase spend + general expenses + advertising spend.
- Do not subtract purchase spend and sold COGS twice in profit. Cash outflow and profit are distinct.
- No separate inventory chart on Dashboard.

## Authentication
- Login required; one account in V1.
- Seed first user from env only if no user exists.
- Hash password; never store plaintext or commit credentials.
- No user/role management UI now; users table should be extensible.

## Message templates
Keep sidebar item; show blank placeholder only; no API/database in V1.
