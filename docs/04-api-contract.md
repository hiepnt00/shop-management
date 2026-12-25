# 04 — Proposed REST API Contract

Base path: `/api/v1`. JSON. UUIDs. ISO-8601 timestamps. VND amounts as integers. Paginate list endpoints. Validate all DTOs server-side.

## List queries

Use `q` for a case-insensitive substring match across the relevant fields.
`/products` returns `{ items, total, page, pageSize }` with `page` and `pageSize`.
`/orders`, `/cancelled-orders`, `/purchase-receipts`, `/inventory/summary`, the
inventory lot and allocation endpoints, `/expenses` and `/advertising-expenses`
accept `page` and `limit` or `pageSize`. Add `withTotal=true` to receive the
same envelope as products. The existing array shape is the default. `total`
counts the filtered records before pagination. The app defaults to 20 rows per
page and allows 10, 20, 50 or 100 rows in each list.

## Error shape
```json
{
  "statusCode": 409,
  "code": "ORDER_STOCK_INSUFFICIENT",
  "message": "Order does not have enough allocated stock to enter transit.",
  "details": {
    "shortages": [
      {"productName": "Áo thun", "color": "Đỏ", "size": "M", "required": 3, "allocated": 2, "missing": 1}
    ]
  }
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
| POST | `/purchase-receipts/:id/confirm` | Confirm, receiving each line in full by default |
| POST | `/purchase-receipts/:id/unconfirm` | Undo a mistaken confirmation and replay inventory |

An empty confirmation body receives each line's ordered quantity. The API
still accepts an explicit `lines` array with one actual quantity per line.
Undo accepts optional `expectedReceivedAt` to guard against a stale confirmation.
The edit form sends `expectedStatus` and `expectedReceivedAt` from the receipt
it opened, so a draft edit cannot write over a confirmation from another tab.
Receipt status, lots, allocations and report changes commit together.

## Orders
| Method | Path | Purpose |
|---|---|---|
| GET | `/orders` | Active orders by column/status |
| GET | `/orders/new-priority` | Complete array of New and Confirmed order IDs in priority order |
| POST | `/orders` | Create order + shipping atomically |
| GET | `/orders/:id` | Detail |
| PATCH | `/orders/:id` | Edit in any state |
| POST | `/orders/:id/transition` | Valid state transition |
| POST | `/orders/reorder-new` | Persist New order |
| POST | `/orders/:id/cancel` | Cancel |
| POST | `/orders/:id/restore` | Restore within 24h |
| GET | `/cancelled-orders` | Search/filter cancelled table |

Order keyword search includes recipient name, phone, order code, carrier and
tracking code. `from` and `to` are inclusive dates in `Asia/Ho_Chi_Minh`.
On `/orders` these limits apply to Delivered rows by `deliveredAt` only.
`returnFrom` and `returnTo` independently apply to Returning rows by `updatedAt`
and Return Completed rows by `returnCompletedAt`. `/cancelled-orders` uses
`from` and `to` on `cancelledAt` when supplied. The Cancelled Orders screen
loads all cancellation dates. The Kanban sends explicit delivery defaults
and uses the complete New priority IDs when a keyword hides orders.

Order lines include `unitPurchasePrice`, the rounded quantity-weighted cost
of current FIFO stock allocations, or `null` without any stock allocation.
The existing `cogs`, allocation and shortage fields retain their meaning.

Example transition:
```json
{"targetColumn":"SHIPPING","targetStatus":"IN_TRANSIT"}
```
Server derives whether allowed. Do not accept client-supplied stock, COGS or profit as authority. Restore after 24h returns `409 RESTORE_WINDOW_EXPIRED`.

Leaving the return lane requires `confirmReturnCorrection: true`. The app
includes `expectedUpdatedAt` to reject a stale correction. Order
corrections to In Transit or Delivered require full allocation. A shortage
response lists every affected variant, including its product name, color,
size and missing quantity. For an unchanged delivery, reuse its recorded date.
The app supplies these flags from the user's direct status selection.

Correcting a Delivered order to SHIPPING/WAITING requires
`confirmDeliveryCorrection: true` and the current `expectedUpdatedAt`. A
missing confirmation gives `409 DELIVERY_CORRECTION_CONFIRMATION_REQUIRED`.
A missing or stale version gives `409 ORDER_DELIVERY_CORRECTION_CHANGED`.
Success clears the order and shipping delivery timestamps and the shipping
handoff timestamp, and places the order at the end of Shipping priority.

## Shipping
| Method | Path | Purpose |
|---|---|---|
| GET | `/orders/:id/shipping` | Read shipping |
| PATCH | `/orders/:id/shipping` | Update carrier, tracking, outbound fee, payer, note or actual return fee |

`shippingFee` is the outbound fee. `shippingPayer` is `SHOP` or `CUSTOMER`,
with `SHOP` used when no payer was set. The response derives `codAmount` from
the current order subtotal for COD payment, or zero for prepaid, plus the
outbound fee when the customer pays. Larger amounts use a decimal string.
Legacy submitted `codAmount` and `customerShippingFee` have no effect. The
compatibility response field `customerShippingFee` reflects the outbound fee
for `CUSTOMER` and zero for `SHOP`.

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
`VALIDATION_ERROR`, `AUTH_INVALID_CREDENTIALS`, `RESOURCE_NOT_FOUND`, `PRODUCT_DELETED`, `ORDER_TRANSITION_INVALID`, `ORDER_RETURN_CORRECTION_CHANGED`, `ORDER_DELIVERY_CORRECTION_CHANGED`, `ORDER_STOCK_INSUFFICIENT`, `RETURN_CORRECTION_CONFIRMATION_REQUIRED`, `DELIVERY_CORRECTION_CONFIRMATION_REQUIRED`, `GOODS_RETURN_CONFIRMATION_REQUIRED`, `RESTORE_WINDOW_EXPIRED`, `RECEIPT_ALREADY_CONFIRMED`, `RECEIPT_NOT_CONFIRMED`, `RECEIPT_CONFIRMATION_CHANGED`, `IMAGE_LIMIT_EXCEEDED`.

## Precision of report totals

VND is stored as integers. Dashboard aggregate amounts and Top 10 quantities are JSON numbers within the JavaScript safe integer range. Larger absolute values are returned as base-10 integer strings. The web UI formats those values exactly. Chart coordinates use numeric approximations for drawing. Detailed tables and tooltips preserve the original values.

### Shipping back to New

POST /orders/:id/transition with targetColumn NEW and targetStatus NEW requeues a WAITING or IN_TRANSIT order at the bottom of New. IN_TRANSIT requires an explicit boolean goodsBackAtShop set to true; otherwise the server returns HTTP 409 with GOODS_RETURN_CONFIRMATION_REQUIRED. For an In Transit reversal, send the current shippedAt timestamp as expectedShippedAt. A stale handoff or mismatched expectedStatus raises ORDER_TRANSITION_INVALID within the same transaction. New-column reordering uses the separate reorder endpoint.

### Product and SKU codes

POST /products accepts a product without code and variants without skuCode. The server generates unique SP- and SKU-prefixed codes and returns them with the saved records. PATCH /products/:id preserves omitted codes on existing records and assigns codes to newly added variants. Existing API clients can still submit explicit codes.
