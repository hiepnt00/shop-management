# 06 — Implementation Plan

Implement in phases; do not create one giant unreviewable change.

## Phase 0 — Foundation
- Monorepo, TypeScript strict, lint/format.
- Vite React and NestJS skeleton.
- PostgreSQL, Prisma and migrations.
- Docker Compose, health checks, `.env.example`.
Acceptance: clone/configure/start; frontend reaches API health; DB persists.

## Phase 1 — Auth and catalog
- Login/logout/me; idempotent first-user bootstrap.
- Products, SKUs, soft delete.
- Five image slots and ordering per SKU.
Acceptance: password hashed; historical refs survive soft delete; deleted SKUs excluded from new selectors.

## Phase 2 — Purchasing and inventory core
- Receipt draft, multi-line, one supplier.
- Full receipt confirmation, undo correction and stock lots.
- FIFO costing, priority allocation, shortage queue.
Acceptance: only actual received quantity enters stock; FIFO and order priority tests independent.

## Phase 3 — Orders and shipping
- Order CRUD, one-to-one shipping creation.
- Kanban state machine and New-column reorder.
- Detail modal and shipping information with derived COD.
- Full allocation required for In Transit/Delivered.
Acceptance: invalid transitions rejected server-side; concurrent allocation cannot over-allocate.

## Phase 4 — Cancellation and returns
- Cancelled orders table, search/filter.
- Cancellation release/reallocation.
- Restore within 24h, bottom of New.
- Return in progress/completed and generated expense.
Acceptance: expiry boundary tested; return in progress holds stock; completion releases once; expense cannot duplicate.

## Phase 5 — Historical recalculation
- Edit orders in all states.
- Edit confirmed receipts.
- FIFO and dependent COGS replay.
- Shortage after receipt reduction.
- Dashboard recalculation.
Acceptance: deterministic replay; atomic rollback on failure; delivered quantities preserved; Return Completed stays excluded from revenue/COGS.

## Phase 6 — Expenses, advertising and dashboard
- Manual expenses, advertising records.
- Existing KPIs and Top 10.
- Orders by status and three time-series charts.
- Date filter; all-time default.
Acceptance: exact profit formula/date rules; no double subtraction of purchase spend and COGS.

## Phase 7 — UI completion and deployment
- Responsive desktop-first UI.
- Message-template placeholder.
- Production Compose, Nginx, HTTPS, backup/restore.
Acceptance: fresh deploy documented; persistent DB/images; backup restore smoke test.

At each phase run format, lint, typecheck, unit and integration tests. Update docs and report completed scope, results and risks before proceeding.
