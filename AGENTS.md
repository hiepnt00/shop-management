# AGENTS.md — Coding Agent Instructions

## Mission and reading order
Build the shop-management V1 described here. Before coding, read README.md and all docs numbered 00–09 plus OPEN_QUESTIONS.md. `docs/01-business-rules.md` is authoritative for behavior.

## Fixed stack — do not replace
- Frontend: React + Vite + TypeScript.
- UI: TailwindCSS + shadcn/ui.
- Client state: Redux Toolkit.
- Server state: TanStack Query.
- Backend: NestJS + TypeScript.
- Database: PostgreSQL + Prisma.
- Infra: Docker + Docker Compose.
- Production: Ubuntu VPS + Nginx.
- One Git monorepo with separate frontend, backend, database, docker and docs.
Do not introduce Next.js, Redis, microservices, GraphQL or another database without explicit approval.

## Non-negotiable invariants
1. Each product color/size combination is an independent SKU.
2. FIFO lot order determines COGS; order allocation priority is a separate rule.
3. Allocation priority: all Shipping-column orders first (including Waiting); then New-column orders in persisted manual sort order.
4. Shortage is allowed in New and Shipping/Waiting. It blocks In Transit and Delivered.
5. Every item must be fully allocated before In Transit or Delivered.
6. Enforce state transitions on the backend, not only in UI.
7. Return/Returning does not release stock. Return Completed does.
8. Return Completed sets order revenue and COGS to zero, releases held goods, returns them to available stock, reallocates and creates one separate return-shipping expense.
9. Cancellation releases reservations and shortage demand. Restore only within 24 hours of current cancelledAt; restored order goes to bottom of New priority.
10. Order editing is allowed in every state and must recalculate inventory, FIFO, financials, shipping/COD and dashboard according to current state.
11. Editing a confirmed receipt recalculates FIFO and downstream COGS. Quantity reduction may create shortage with temporary zero COGS; never rewrite delivered quantities.
12. One order has exactly one shipping record, created in the same DB transaction.
13. One receipt has one supplier text, multiple SKU lines and one receipt confirmation. No multi-stage partial receipt events.
14. Product deletion is soft deletion and is allowed even while referenced by open orders/receipts. Historical references remain; deleted products cannot be selected for new transactions.
15. V1 has one login account bootstrapped from environment variables; hash password.
16. No order status/action history feature. Store current status and current cancelledAt only.
17. No SPX or Facebook integrations in V1.

## Implementation rules
- Store VND money as integer amounts, never floating point.
- Never trust client-submitted stock, COGS, profit or totals.
- Use PostgreSQL transactions and row locking/serialization for allocation concurrency.
- Recalculate allocation on backend; make operations deterministic and idempotent where possible.
- Keep `OrderPriorityService`, `StockAllocationService`, `FifoCostingService` and reconciliation logic separate.
- Use Prisma migrations; do not rely on `db push` in production.
- Validate DTOs and uploads. Protect APIs with authentication.
- Do not commit secrets, customer records or `.env`.
- Image replacement/removal: commit DB association first, then delete old file if unreferenced; retry failed cleanup.

## Required task workflow
1. Identify impacted business rules.
2. Inspect existing code/tests.
3. Add/update tests for critical behavior.
4. Implement smallest coherent change.
5. Run format, lint, typecheck, unit and relevant integration tests.
6. Update docs and report changed files, commands, results and risks.

## Stop and ask
Stop if a change conflicts with approved rules, affects financial/inventory outcomes not specified here, requires destructive migration, adds external integration/cost, or depends on an unresolved business decision. Do not invent behavior.
