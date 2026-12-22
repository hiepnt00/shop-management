# 04 — Proposed REST API Contract

Base path: `/api/v1`. JSON. UUIDs. ISO-8601 timestamps. VND amounts as integers. Paginate list endpoints. Validate all DTOs server-side.

## Error shape
```json
{
  "statusCode": 409,
  "code": "ORDER_STOCK_INSUFFICIENT",
  "message": "Order does not have enough allocated stock to enter transit.",
  "details": {"skuId": "uuid", "required": 3, "allocated": 2}
}
```

## Auth
| Method | Path | Purpose |
|---|---|---|
| POST | `/auth/login` | Login |
| POST | `/auth/logout` | Logout |
| GET | `/auth/me` | Current user |

## Products
| Method | Path | Purpose |
|---|---|---|
| GET | `/products` | Search/list/filter |
| POST | `/products` | Create product and variants |
| POST | `/product-image-staging` | Validate and stage one multipart `file`, returning an upload token |
| GET | `/products/:id` | Detail |
| PATCH | `/products/:id` | Update |
| DELETE | `/products/:id` | Soft delete |
| POST | `/skus/:id/images` | Upload or replace in a SKU's gallery |
| PATCH | `/skus/:id/images/reorder` | Reorder all images of one SKU |
| DELETE | `/skus/:id/images/:imageId` | Remove from the specified SKU |
| GET | `/product-images/:key` | Read an image with an active file reference |
| GET | `/skus` | Active SKU selector |
| PATCH | `/skus/:id` | Update SKU |

Product responses include `skus[].images`, ordered by slot. Order and receipt
lines include only the primary image of the selected SKU. Image uploads use the
multipart `file` field and optional `position` (1–5). Without a position, the
server uses the first free slot. Reordering takes every image ID for the SKU.
Deleted products remain readable historically but are excluded from new selectors.

For product create or edit, an optional `skus[].images` array specifies the
SKU's complete gallery. Each entry has a position from 1–5 and either a saved
`imageId` from that SKU or a single-use `uploadToken`. Omitting the array keeps
the existing gallery. An empty array clears it. For an edit, the form sends
`expectedImages` with the original IDs, URLs and positions to guard against
concurrent image changes. The product, SKU and image association changes commit
together. Unused staged files expire after one hour and are cleaned up.
Staging reserves free space on the shared image volume and bounds the number of
pending uploads. Product create and update requests accept up to 2 MiB of JSON.

## Purchase receipts
| Method | Path | Purpose |
|---|---|---|
| GET | `/purchase-receipts` | List |
| POST | `/purchase-receipts` | Create draft |
| GET | `/purchase-receipts/:id` | Detail |
| PATCH | `/purchase-receipts/:id` | Edit draft or received |
| POST | `/purchase-receipts/:id/confirm` | One-time confirmation |
| POST | `/purchase-receipts/:id/recalculate-preview` | Optional impact preview |

Receipt confirmation accepts actual received quantity per line. No multi-event partial receipt endpoint.

## Orders
| Method | Path | Purpose |
|---|---|---|
| GET | `/orders` | Active orders by column/status |
| POST | `/orders` | Create order + shipping atomically |
| GET | `/orders/:id` | Detail |
| PATCH | `/orders/:id` | Edit in any state |
| POST | `/orders/:id/transition` | Valid state transition |
| POST | `/orders/reorder-new` | Persist New order |
| POST | `/orders/:id/cancel` | Cancel |
| POST | `/orders/:id/restore` | Restore within 24h |
| GET | `/cancelled-orders` | Search/filter cancelled table |

Example transition:
```json
{"targetColumn":"SHIPPING","targetStatus":"IN_TRANSIT"}
```
Server derives whether allowed. Do not accept client-supplied stock, COGS or profit as authority. Restore after 24h returns `409 RESTORE_WINDOW_EXPIRED`.

## Shipping
| Method | Path | Purpose |
|---|---|---|
| GET | `/orders/:id/shipping` | Read shipping |
| PATCH | `/orders/:id/shipping` | Update carrier, tracking, fees, payer, COD |

No SPX integration or carrier-rate calculation in V1.

## Inventory
| Method | Path | Purpose |
|---|---|---|
| GET | `/inventory/summary` | Physical, reserved, available, shortage by SKU |
| GET | `/inventory/skus/:skuId/lots` | FIFO lots |
| GET | `/inventory/skus/:skuId/allocations` | Current allocation/shortage |
| POST | `/inventory/reconcile` | Protected maintenance recalculation |

Do not add unrestricted manual stock adjustment without approval.

## Expenses and advertising
| Method | Path | Purpose |
|---|---|---|
| GET/POST | `/expenses` | List/create |
| PATCH/DELETE | `/expenses/:id` | Edit/delete manual expense |
| GET/POST | `/advertising-expenses` | List/create |
| PATCH/DELETE | `/advertising-expenses/:id` | Edit/delete advertising record |

Generated return-shipping expenses must retain source linkage and idempotency; do not expose unrestricted deletion.

## Dashboard
| Method | Path | Purpose |
|---|---|---|
| GET | `/dashboard/summary` | Existing KPIs |
| GET | `/dashboard/orders-by-status` | Counts |
| GET | `/dashboard/top-products` | Top 10 |
| GET | `/dashboard/time-series` | Revenue, profit, total expenses |

Optional query params: `from`, `to`. If omitted, all time. Validate `from <= to`.

## Stable error codes
`VALIDATION_ERROR`, `AUTH_INVALID_CREDENTIALS`, `RESOURCE_NOT_FOUND`, `PRODUCT_DELETED`, `ORDER_TRANSITION_INVALID`, `ORDER_STOCK_INSUFFICIENT`, `RESTORE_WINDOW_EXPIRED`, `RECEIPT_ALREADY_CONFIRMED`, `INVENTORY_RECALCULATION_FAILED`, `CONCURRENT_INVENTORY_UPDATE`, `IMAGE_LIMIT_EXCEEDED`, `RETURN_EXPENSE_ALREADY_EXISTS`.

## Precision of report totals

VND is stored as integers. Dashboard aggregate amounts and Top 10 quantities are JSON numbers within the JavaScript safe integer range. Larger absolute values are returned as base-10 integer strings. The web UI formats those values exactly. Chart coordinates use numeric approximations for drawing. Detailed tables and tooltips preserve the original values.

### Shipping back to New

POST /orders/:id/transition with targetColumn NEW and targetStatus NEW requeues a WAITING or IN_TRANSIT order at the bottom of New. IN_TRANSIT requires an explicit boolean goodsBackAtShop set to true; otherwise the server returns HTTP 409 with GOODS_RETURN_CONFIRMATION_REQUIRED. For an In Transit reversal, send the current shippedAt timestamp as expectedShippedAt. A stale handoff or mismatched expectedStatus raises ORDER_TRANSITION_INVALID within the same transaction. New-column reordering uses the separate reorder endpoint.

### Product and SKU codes

POST /products accepts a product without code and variants without skuCode. The server generates unique SP- and SKU-prefixed codes and returns them with the saved records. PATCH /products/:id preserves omitted codes on existing records and assigns codes to newly added variants. Existing API clients can still submit explicit codes.
