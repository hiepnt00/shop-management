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
- The receipt form uses one quantity and one unit cost per line. Confirming through the app receives every line in full.
- A receipt has at most one active confirmation. Undoing a mistaken confirmation returns it to Chưa nhận, removes its lots and replays affected FIFO, inventory and reports in one transaction. The same receipt can then be edited and confirmed again.
- Historical receipts and explicit quantities supplied through the API keep their actual received values. Only actual received quantity enters physical stock.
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
- Delivered: DELIVERED only; no switch.
- Return: RETURNING / RETURN_COMPLETED; default RETURNING.

Meaning:
- WAITING means in shipping workflow but not yet handed to carrier.
- User changes to IN_TRANSIT only after actual carrier handoff.
- New → Shipping/Waiting is allowed despite shortage.
- Waiting → In Transit requires all items fully allocated.
- Delivered requires all items fully allocated.
- Normal transitions: New → Shipping/Waiting → Shipping/In Transit → Delivered.
- In Transit → Return/Returning is allowed.
- Delivered → Return/Returning is allowed.
- Delivered → Shipping/Waiting corrects a mistaken delivery. Confirm that the goods are back at the shop. Clear both delivery dates and the current handoff time, place the order at the end of Shipping priority, then reconcile stock and reports in one transaction. Shortage is allowed in Waiting.
- No direct New → Delivered or New → Return.
- WAITING and IN_TRANSIT can return to NEW at the bottom of the New queue. For IN_TRANSIT the operator must explicitly confirm the goods are physically back at the shop. Clear the current handoff timestamp, keep the shipping record and recalculate allocation at New priority in the same transaction. This correction does not generate a return-shipping expense.
- A mistaken RETURNING or RETURN_COMPLETED status can be corrected to NEW, WAITING, IN_TRANSIT or DELIVERED after the operator confirms the actual location/status of the goods. A drop into New or Shipping uses NEW or WAITING at the end of its queue. The detail modal offers a separate IN_TRANSIT correction when the goods are with the carrier. Returning to physical stock at the shop clears the current handoff and delivery times. Restoring an existing delivery preserves its date.
- For a completed-return correction to IN_TRANSIT or DELIVERED, acquire full allocation after earlier Shipping demand in the same transaction. If the order is short, roll back the correction and show every shortage by product, color, size and missing quantity.
- No arbitrary jumps/reverse transitions. Backend enforces all transitions.
- In the app, choosing a status or dropping a card supplies the existing transition confirmation. The API still validates status, version and handoff time where required, and reports shortages or stale changes. Completing a return still requires entering its actual shipping fee.
- The Kanban defaults to the latest 14 calendar days for Delivered, using the actual delivery date and the shop time zone. The Return lane starts with all dates and has its own optional range. That range uses the completion date for Return Completed and the latest order update for Returning. New and Shipping remain visible across all dates. Keyword search can narrow every lane and never changes allocation priority.
- No order status/action history feature.

## Editing orders
- Orders may be edited in every current state, including Delivered and Return Completed.
- Recalculate stock reservation, shortage, queue, FIFO, revenue, COGS, profit, COD, shipping and dashboard.
- Respect current state; editing Return Completed must not reactivate it as a sale.
- Do not silently change lifecycle state as a side effect of editing details.
- If edit causes shortage for a previously delivered order, do not rewrite the delivery fact or quantity; reconcile allocation/cost and expose shortage.
- The unit purchase price shown in order detail is the quantity-weighted mean of current FIFO stock allocations, rounded to VND. It shows no price without allocated stock and labels partial coverage. This display does not change the line's COGS.

## Cancellation and restore
- Cancelled orders leave main Kanban but remain stored.
- Cancellation releases reservations and removes shortage demand; released stock reallocates by priority.
- No hard delete of transactional orders.
- The Cancelled Orders table supports keyword search and filters on cancellation date. It defaults to the latest 14 calendar days in the shop time zone.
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
- Reversing a mistaken completed return clears the completion and removes only the automatic expense linked to that completion. This and the stock changes commit together.
- Return shipping expense is not order revenue/profit; it is business expense.

## Shipping and COD
- Exactly one shipping record per order, created in same DB transaction as order.
- Enter carrier, tracking, one outbound shipping fee and either SHOP or CUSTOMER as payer. An unset payer is treated as SHOP. The actual return shipping fee remains separate.
- The server derives the amount to collect from current order items. For COD orders use the merchandise subtotal. For prepaid orders the merchandise component is zero. Add the outbound fee only when CUSTOMER pays it.
- The Dashboard records this derived collection at delivery. It reflects later order, fee or payer corrections.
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
- Total expense = confirmed purchase spend + general expenses + advertising spend + shop-paid outbound fees of delivered orders, dated at delivery.
- Do not subtract purchase spend and sold COGS twice in profit. Cash outflow and profit are distinct.
- No separate inventory chart on Dashboard.

## Authentication
- Login required; one account in V1.
- Seed first user from env only if no user exists.
- Hash password; never store plaintext or commit credentials.
- No user/role management UI now; users table should be extensible.

## Message templates
Keep sidebar item; show blank placeholder only; no API/database in V1.
