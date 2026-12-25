# 02 — Domain Model and ERD

Proposed technical model. Preserve approved behavior; refine implementation details only.

## Entities

### User
`id, username(unique), passwordHash, fullName, isActive, createdAt, updatedAt`

### Product
`id, code(unique), name, category?, productUrl?, isDeleted, deletedAt?, createdAt, updatedAt`

### SKU
`id, productId, skuCode(unique), color?, size?, createdAt, updatedAt`
Unique product/color/size combination. Historical references remain valid after soft deletion. Consider parent-product soft delete cascading to its SKUs as one atomic operation; verify in implementation.

### SkuImage
`id, skuId, storageKey, publicUrl, position(1..5), createdAt, updatedAt`
Unique position per SKU, constrained to 1–5. The legacy gallery migration assigns the gallery to each existing SKU by retaining the existing file references. New variants start with empty slots.

### PurchaseReceipt
`id, receiptCode(unique), supplierName, status(DRAFT|RECEIVED), orderedAt, receivedAt?, note?, createdAt, updatedAt`

### PurchaseReceiptLine
`id, receiptId, skuId, orderedQuantity, receivedQuantity, unitCost, createdAt, updatedAt`

### StockLot
`id, receiptLineId, skuId, receivedQuantity, remainingQuantity, unitCost, receivedAt, createdAt, updatedAt`
A confirmed line with received quantity > 0 creates a FIFO lot.

### SalesOrder
`id, orderCode(unique), orderDate, customerName, phone, shippingAddress, note?, column/status, newColumnSortOrder?, cancelledAt?, deliveredAt?, returnCompletedAt?, paymentMethod(COD|PREPAID), createdAt, updatedAt`
No order status history table.

### SalesOrderItem
`id, orderId, skuId, quantity, unitSalePrice, createdAt, updatedAt`
Sale price is entered per order item and is not overwritten by product default price. Image is not snapshotted.

### ShippingRecord
`id, orderId(unique), carrierName?, trackingCode?, shippedAt?, deliveredAt?, shippingFee?, shippingPayer(SHOP|CUSTOMER)?, codAmount(legacy), customerShippingFee(legacy), actualReturnShippingFee?, note?, createdAt, updatedAt`

The API derives COD and the customer-paid share from current order lines,
payment method, `shippingFee` and `shippingPayer`. The stored legacy amounts
are retained in the schema for compatibility.
One-to-one with order.

### InventoryAllocation
Current allocation projection, not status history:
`id, orderItemId, skuId, stockLotId?, allocatedQuantity, unitCost, allocationKind(STOCK|SHORTAGE), createdAt, updatedAt`
Must represent physical reservation, FIFO lot cost and uncovered shortage. A split reservation-vs-COGS model is acceptable if clearer. Recalculation replaces affected allocation set transactionally.

### Expense
`id, expenseDate, amount, description, sourceType(MANUAL|RETURN_SHIPPING), sourceId?, createdAt, updatedAt`
Unique generated return expense per order/return completion.

### AdvertisingExpense
`id, expenseDate, amount, manuallyEnteredFields..., createdAt, updatedAt`
Exact fields must be mapped from source workbook; do not invent.

## Order state
Recommended logical columns:
- NEW: NEW, CONFIRMED
- SHIPPING: WAITING, IN_TRANSIT
- RETURN: RETURNING, RETURN_COMPLETED
- DELIVERED: DELIVERED
- CANCELLED: outside Kanban
Use separate enums or one enum as appropriate, preserving behavior.

## ERD
```mermaid
erDiagram
 USER ||--o{ SALES_ORDER : manages
 PRODUCT ||--|{ SKU : has
 SKU ||--o{ SKU_IMAGE : displays
 SKU ||--o{ PURCHASE_RECEIPT_LINE : purchased
 PURCHASE_RECEIPT ||--|{ PURCHASE_RECEIPT_LINE : contains
 PURCHASE_RECEIPT_LINE ||--o{ STOCK_LOT : creates
 SALES_ORDER ||--|{ SALES_ORDER_ITEM : contains
 SKU ||--o{ SALES_ORDER_ITEM : sold_as
 SALES_ORDER ||--|| SHIPPING_RECORD : ships_with
 SALES_ORDER_ITEM ||--o{ INVENTORY_ALLOCATION : allocated_by
 SKU ||--o{ INVENTORY_ALLOCATION : allocated
 STOCK_LOT o|--o{ INVENTORY_ALLOCATION : cost_source
```

## Constraints and cautions
- Unique order/product/SKU codes as applicable.
- Unique shipping record per order.
- Unique image position per SKU.
- Nonnegative quantities and money where applicable.
- Receipt receivedQuantity must not exceed orderedQuantity unless user approves over-receipt.
- `cancelledAt` exists only while currently cancelled; clear on restore.
- Generated return expense must have a unique source reference.
- Index order state, cancelledAt, New sort order, SKU, receipt date/status, lot FIFO order and allocation foreign keys.
- Do not model stock as one manually edited stockQuantity. Reconcile it from received lots, current allocations, deliveries, cancellations and returns.
- An immutable stock movement ledger may be considered for reconciliation, but it must not become an order status/action history feature or user-facing history timeline.
