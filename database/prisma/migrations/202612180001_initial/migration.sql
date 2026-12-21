CREATE TABLE "User" (
  "id" TEXT NOT NULL PRIMARY KEY,
  "username" TEXT NOT NULL UNIQUE,
  "passwordHash" TEXT NOT NULL,
  "fullName" TEXT,
  "isActive" BOOLEAN NOT NULL DEFAULT true,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL
);

CREATE TABLE "Session" (
  "tokenHash" TEXT NOT NULL PRIMARY KEY,
  "userId" TEXT NOT NULL,
  "expiresAt" TIMESTAMP(3) NOT NULL
);

CREATE TABLE "Product" (
  "id" TEXT NOT NULL PRIMARY KEY,
  "code" TEXT NOT NULL UNIQUE,
  "name" TEXT NOT NULL,
  "category" TEXT,
  "productUrl" TEXT,
  "isDeleted" BOOLEAN NOT NULL DEFAULT false,
  "deletedAt" TIMESTAMP(3),
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL
);

CREATE TABLE "Sku" (
  "id" TEXT NOT NULL PRIMARY KEY,
  "productId" TEXT NOT NULL,
  "skuCode" TEXT NOT NULL UNIQUE,
  "color" TEXT NOT NULL DEFAULT '',
  "size" TEXT NOT NULL DEFAULT '',
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL
);

CREATE UNIQUE INDEX "Sku_productId_color_size_key" ON "Sku" ("productId", "color", "size");
CREATE TABLE "ProductImage" (
  "id" TEXT NOT NULL PRIMARY KEY,
  "productId" TEXT NOT NULL,
  "storageKey" TEXT NOT NULL,
  "publicUrl" TEXT NOT NULL,
  "position" INTEGER NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL
);

CREATE UNIQUE INDEX "ProductImage_productId_position_key" ON "ProductImage" ("productId", "position");
CREATE INDEX "ProductImage_storageKey_idx" ON "ProductImage" ("storageKey");
CREATE TABLE "ImageCleanup" (
  "storageKey" TEXT NOT NULL PRIMARY KEY,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE "PurchaseReceipt" (
  "id" TEXT NOT NULL PRIMARY KEY,
  "receiptCode" TEXT NOT NULL UNIQUE,
  "supplierName" TEXT NOT NULL,
  "status" TEXT NOT NULL DEFAULT 'DRAFT',
  "orderedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "receivedAt" TIMESTAMP(3),
  "note" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL
);

CREATE INDEX "PurchaseReceipt_status_receivedAt_idx" ON "PurchaseReceipt" ("status", "receivedAt");
CREATE TABLE "PurchaseReceiptLine" (
  "id" TEXT NOT NULL PRIMARY KEY,
  "receiptId" TEXT NOT NULL,
  "skuId" TEXT NOT NULL,
  "orderedQuantity" INTEGER NOT NULL,
  "receivedQuantity" INTEGER NOT NULL DEFAULT 0,
  "unitCost" INTEGER NOT NULL
);

CREATE INDEX "PurchaseReceiptLine_skuId_idx" ON "PurchaseReceiptLine" ("skuId");
CREATE INDEX "PurchaseReceiptLine_receiptId_idx" ON "PurchaseReceiptLine" ("receiptId");
CREATE TABLE "StockLot" (
  "id" TEXT NOT NULL PRIMARY KEY,
  "receiptLineId" TEXT NOT NULL UNIQUE,
  "skuId" TEXT NOT NULL,
  "receivedQuantity" INTEGER NOT NULL,
  "remainingQuantity" INTEGER NOT NULL,
  "unitCost" INTEGER NOT NULL,
  "receivedAt" TIMESTAMP(3) NOT NULL
);

CREATE INDEX "StockLot_skuId_receivedAt_idx" ON "StockLot" ("skuId", "receivedAt");
CREATE TABLE "SalesOrder" (
  "id" TEXT NOT NULL PRIMARY KEY,
  "orderCode" TEXT NOT NULL UNIQUE,
  "orderDate" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "customerName" TEXT NOT NULL,
  "phone" TEXT NOT NULL,
  "shippingAddress" TEXT NOT NULL,
  "note" TEXT,
  "status" TEXT NOT NULL DEFAULT 'NEW',
  "newColumnSortOrder" INTEGER NOT NULL DEFAULT 0,
  "shippingPriority" INTEGER NOT NULL DEFAULT 0,
  "cancelledAt" TIMESTAMP(3),
  "deliveredAt" TIMESTAMP(3),
  "returnCompletedAt" TIMESTAMP(3),
  "paymentMethod" TEXT NOT NULL DEFAULT 'COD',
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL
);

CREATE INDEX "SalesOrder_status_newColumnSortOrder_idx" ON "SalesOrder" ("status", "newColumnSortOrder");
CREATE INDEX "SalesOrder_cancelledAt_idx" ON "SalesOrder" ("cancelledAt");
CREATE TABLE "SalesOrderItem" (
  "id" TEXT NOT NULL PRIMARY KEY,
  "orderId" TEXT NOT NULL,
  "skuId" TEXT NOT NULL,
  "quantity" INTEGER NOT NULL,
  "unitSalePrice" INTEGER NOT NULL
);

CREATE INDEX "SalesOrderItem_skuId_idx" ON "SalesOrderItem" ("skuId");
CREATE INDEX "SalesOrderItem_orderId_idx" ON "SalesOrderItem" ("orderId");
CREATE TABLE "ShippingRecord" (
  "id" TEXT NOT NULL PRIMARY KEY,
  "orderId" TEXT NOT NULL UNIQUE,
  "carrierName" TEXT,
  "trackingCode" TEXT,
  "shippedAt" TIMESTAMP(3),
  "deliveredAt" TIMESTAMP(3),
  "shippingFee" INTEGER NOT NULL DEFAULT 0,
  "shippingPayer" TEXT,
  "codAmount" INTEGER NOT NULL DEFAULT 0,
  "actualReturnShippingFee" INTEGER NOT NULL DEFAULT 0,
  "note" TEXT
);

CREATE TABLE "InventoryAllocation" (
  "id" TEXT NOT NULL PRIMARY KEY,
  "orderItemId" TEXT NOT NULL,
  "skuId" TEXT NOT NULL,
  "stockLotId" TEXT,
  "allocatedQuantity" INTEGER NOT NULL,
  "unitCost" INTEGER NOT NULL,
  "allocationKind" TEXT NOT NULL
);

CREATE INDEX "InventoryAllocation_orderItemId_idx" ON "InventoryAllocation" ("orderItemId");
CREATE INDEX "InventoryAllocation_skuId_idx" ON "InventoryAllocation" ("skuId");
CREATE INDEX "InventoryAllocation_stockLotId_idx" ON "InventoryAllocation" ("stockLotId");
CREATE TABLE "Expense" (
  "id" TEXT NOT NULL PRIMARY KEY,
  "expenseDate" TIMESTAMP(3) NOT NULL,
  "amount" INTEGER NOT NULL,
  "description" TEXT NOT NULL,
  "sourceType" TEXT NOT NULL DEFAULT 'MANUAL',
  "sourceId" TEXT UNIQUE,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX "Expense_expenseDate_idx" ON "Expense" ("expenseDate");
CREATE TABLE "AdvertisingExpense" (
  "id" TEXT NOT NULL PRIMARY KEY,
  "expenseDate" TIMESTAMP(3) NOT NULL,
  "amount" INTEGER NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX "AdvertisingExpense_expenseDate_idx" ON "AdvertisingExpense" ("expenseDate");
ALTER TABLE "Session" ADD FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "Sku" ADD FOREIGN KEY ("productId") REFERENCES "Product"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "ProductImage" ADD FOREIGN KEY ("productId") REFERENCES "Product"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "PurchaseReceiptLine" ADD FOREIGN KEY ("receiptId") REFERENCES "PurchaseReceipt"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "PurchaseReceiptLine" ADD FOREIGN KEY ("skuId") REFERENCES "Sku"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "StockLot" ADD FOREIGN KEY ("receiptLineId") REFERENCES "PurchaseReceiptLine"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "StockLot" ADD FOREIGN KEY ("skuId") REFERENCES "Sku"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "SalesOrderItem" ADD FOREIGN KEY ("orderId") REFERENCES "SalesOrder"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "SalesOrderItem" ADD FOREIGN KEY ("skuId") REFERENCES "Sku"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "ShippingRecord" ADD FOREIGN KEY ("orderId") REFERENCES "SalesOrder"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "InventoryAllocation" ADD FOREIGN KEY ("orderItemId") REFERENCES "SalesOrderItem"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "InventoryAllocation" ADD FOREIGN KEY ("skuId") REFERENCES "Sku"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "InventoryAllocation" ADD FOREIGN KEY ("stockLotId") REFERENCES "StockLot"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "Sku" ADD COLUMN "defaultSalePrice" INTEGER NOT NULL DEFAULT 0;
ALTER TABLE "PurchaseReceipt" ADD COLUMN "isPaid" BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE "SalesOrder" ADD COLUMN "salesChannel" TEXT;
ALTER TABLE "ShippingRecord" ADD COLUMN "customerShippingFee" INTEGER NOT NULL DEFAULT 0;
ALTER TABLE "AdvertisingExpense" ADD COLUMN "campaignName" TEXT NOT NULL DEFAULT '';
ALTER TABLE "AdvertisingExpense" ADD COLUMN "adName" TEXT NOT NULL DEFAULT '';
ALTER TABLE "AdvertisingExpense" ADD COLUMN "messageCount" INTEGER NOT NULL DEFAULT 0;
ALTER TABLE "AdvertisingExpense" ADD COLUMN "potentialMessages" INTEGER NOT NULL DEFAULT 0;
ALTER TABLE "AdvertisingExpense" ADD COLUMN "closedOrders" INTEGER NOT NULL DEFAULT 0;
ALTER TABLE "AdvertisingExpense" ADD COLUMN "unitsSold" INTEGER NOT NULL DEFAULT 0;
ALTER TABLE "AdvertisingExpense" ADD COLUMN "revenue" INTEGER NOT NULL DEFAULT 0;
ALTER TABLE "AdvertisingExpense" ADD COLUMN "unitCost" INTEGER NOT NULL DEFAULT 0;
ALTER TABLE "AdvertisingExpense" ADD COLUMN "packagingPerOrder" INTEGER NOT NULL DEFAULT 0;
ALTER TABLE "AdvertisingExpense" ADD COLUMN "otherCost" INTEGER NOT NULL DEFAULT 0;

ALTER TABLE "PurchaseReceipt" ADD CHECK ("status" IN ('DRAFT','RECEIVED') AND (("status"='RECEIVED') = ("receivedAt" IS NOT NULL)));
ALTER TABLE "PurchaseReceiptLine" ADD CHECK ("orderedQuantity" > 0 AND "receivedQuantity" BETWEEN 0 AND "orderedQuantity" AND "unitCost" >= 0);
ALTER TABLE "StockLot" ADD CHECK ("receivedQuantity" > 0 AND "remainingQuantity" BETWEEN 0 AND "receivedQuantity" AND "unitCost" >= 0);
ALTER TABLE "SalesOrder" ADD CHECK ("status" IN ('NEW','CONFIRMED','WAITING','IN_TRANSIT','DELIVERED','RETURNING','RETURN_COMPLETED','CANCELLED') AND (("status"='CANCELLED') = ("cancelledAt" IS NOT NULL)));
ALTER TABLE "SalesOrder" ADD CHECK ("paymentMethod" IN ('COD','PREPAID'));
ALTER TABLE "SalesOrderItem" ADD CHECK ("quantity" > 0 AND "unitSalePrice" >= 0);
ALTER TABLE "ShippingRecord" ADD CHECK ("shippingFee" >= 0 AND "customerShippingFee" >= 0 AND "actualReturnShippingFee" >= 0 AND "codAmount" >= 0);
ALTER TABLE "InventoryAllocation" ADD CHECK ("allocatedQuantity" > 0 AND "unitCost" >= 0 AND (("allocationKind"='SHORTAGE' AND "stockLotId" IS NULL AND "unitCost"=0) OR ("allocationKind"='STOCK' AND "stockLotId" IS NOT NULL)));
ALTER TABLE "Expense" ADD CHECK ("amount" >= 0 AND (("sourceType"='MANUAL' AND "sourceId" IS NULL) OR ("sourceType"='RETURN_SHIPPING' AND "sourceId" IS NOT NULL)));
ALTER TABLE "AdvertisingExpense" ADD CHECK ("amount" >= 0 AND "messageCount" >= 0 AND "potentialMessages" >= 0 AND "closedOrders" >= 0 AND "unitsSold" >= 0 AND "revenue" >= 0 AND "unitCost" >= 0 AND "packagingPerOrder" >= 0 AND "otherCost" >= 0);
ALTER TABLE "Sku" ADD CHECK ("defaultSalePrice" >= 0);

