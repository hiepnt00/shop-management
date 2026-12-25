# 00 — Product Scope

## Goal
Replace the shop's Google Sheets workflow with a web app for products/SKUs, purchase receipts, inventory allocation, orders, shipping/COD, returns, expenses, advertising costs and dashboard reporting.

## V1 modules
1. Authentication: one account, environment-seeded.
2. Dashboard: retain existing indicators and add time-series charts.
3. Products/SKUs: variants, up to five images per SKU, soft delete.
4. Purchase receipts: multi-line, one supplier, one-time receipt confirmation.
5. Inventory: physical stock, reservations, shortage queue and FIFO lots.
6. Orders: four-column Kanban, detail modal, edit in every state, cancel/restore.
7. Shipping/COD: one shipping record and outbound fee per order, selected payer and automatically calculated COD.
8. Returns: Returning and Return Completed.
9. Expenses: general and generated return-shipping expense.
10. Advertising: manual records, independent from orders/campaigns.
11. Message templates: sidebar placeholder only; no API/database feature.

## Out of scope
- SPX API, scraping or automated import.
- Facebook/Meta API, webhooks, inbox or ads sync.
- Carrier fee auto-calculation.
- Separate COD reconciliation.
- Multi-user/staff/roles UI.
- Redis.
- Functional message-template management.
- Dedicated inventory charts on Dashboard.
- Order status/action history.

## Success criteria
- Product variants are independent SKUs.
- Receipt confirmation receives the entered quantity in full. A mistaken confirmation can be undone and the receipt confirmed again.
- Orders create exactly one shipping record atomically.
- Allocation follows priority and allows partial fulfillment.
- Waiting orders may be short; In Transit/Delivered require full allocation.
- Receipt/order edits recalculate dependent inventory and financial data.
- Cancel/restore/return behavior is correct and idempotent.
- Dashboard follows approved profit formula and recognition dates.
- Local Docker and Ubuntu VPS deployment are documented.
