# 03 — Architecture

## Style
Use a modular monolith: one React SPA, one NestJS API, one PostgreSQL database, one monorepo. No microservices in V1.

## Repository layout
```text
shop-management/
├── frontend/src/{app,components,features,lib,store,routes}/
├── backend/src/{auth,users,products,purchasing,inventory,orders,shipping,returns,expenses,advertising,dashboard,common}/
├── backend/test/
├── database/prisma/{schema.prisma,migrations/}
├── database/seeds/
├── docker/nginx/
├── docs/
├── docker-compose.yml
├── docker-compose.prod.yml
├── .env.example
├── .gitignore
├── AGENTS.md
└── README.md
```

## Module boundaries
- products: products, SKUs, image metadata, soft delete.
- purchasing: receipts, confirmation and receipt-edit orchestration.
- inventory: lots, reservations, shortages, FIFO costing and reconciliation.
- orders: order CRUD, state transitions, New ordering, cancellation/restore.
- shipping: one-to-one shipping record and manual data.
- returns: return completion and generated return expense.
- expenses/advertising: manual cost records and advertising.
- dashboard: read-only aggregates.
- auth/users: login and first-user bootstrap.

Controllers stay thin. Business rules belong in domain/application services.

## Frontend state
- TanStack Query owns server data, loading and mutations.
- Redux Toolkit owns shared client/UI state only.
- Do not duplicate API entities in Redux unnecessarily.
- Do not optimistically report success for allocation or state transitions before backend confirmation.

## Transactions and concurrency
Use PostgreSQL transactions for:
- create order + shipping record;
- confirm receipt + create lots + reallocate;
- edit confirmed receipt + recalculate FIFO/COGS;
- edit order + recalculate affected SKUs;
- cancel/restore + release/reallocate;
- complete return + release/reallocate + create expense.

Prevent double allocation with row locks or a documented serializable strategy. Lock affected SKUs/lots in deterministic order. Re-read quantities inside transaction. Use unique constraints/idempotency for generated expenses. Retry only bounded transient conflicts.

Recalculation must be atomic from the user's perspective. For larger datasets, consider per-SKU serialized recalculation or staged rebuild/swap.

## Separate domain services
- `OrderPriorityService`: order demand ordering.
- `StockAllocationService`: assigns physical quantities to demand.
- `FifoCostingService`: chooses oldest eligible lots and calculates COGS.
- `InventoryReconciliationService`: rebuilds affected current allocations and balances.

Do not merge these into one opaque algorithm.

## File storage
Use persistent local storage behind an abstraction so object storage can be added later. DB stores storage key and metadata. Validate MIME type, extension, size and decoded image. Limit five images per SKU. Update DB first, then delete the old file after commit if no SKU still references it. Failed cleanup must be retryable.

## Security
- Login required for protected APIs.
- Bootstrap initial user only if no user exists.
- Hash password using Argon2id or bcrypt.
- Use secure HTTP-only session cookies or another documented strategy; protect cookie sessions against CSRF.
- Restrict CORS; rate-limit login.
- Validate DTOs and uploads.
- Never log passwords, secrets or unnecessary customer PII.

## Docker and deployment
Development:
- Docker Compose for PostgreSQL; optionally FE/BE.
- Support FE/BE local development while DB runs in Docker.
- Persistent DB and image volumes; health checks.

Production:
- Docker Compose, Nginx reverse proxy, HTTPS.
- Do not expose PostgreSQL publicly.
- Keep secrets outside Git.
- Document backup/restore.
- Run Prisma migrations as a controlled deployment step.

## Observability
Structured logs, health endpoint, stable error codes and correlation IDs for recalculation failures. Avoid logging full addresses/phone numbers unless necessary.
