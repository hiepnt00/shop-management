BEGIN;

-- Keep the set of variants fixed throughout the backfill.
LOCK TABLE "Sku" IN SHARE MODE;
ALTER TABLE "ProductImage" ADD COLUMN "skuId" TEXT;

-- The first existing SKU keeps the original image ID. Soft-deleted products
-- participate as well, so historical transaction thumbnails stay available.
WITH first_sku AS (
  SELECT DISTINCT ON ("productId") "productId", "id"
  FROM "Sku"
  ORDER BY "productId", "skuCode"
)
UPDATE "ProductImage" AS image
SET "skuId" = first_sku."id"
FROM first_sku
WHERE image."productId" = first_sku."productId";

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM "ProductImage" WHERE "skuId" IS NULL) THEN
    RAISE EXCEPTION 'Cannot migrate product images: an image belongs to a product without a SKU.';
  END IF;
END;
$$;

DROP INDEX "ProductImage_productId_position_key";

-- Copy references and metadata only. Every SKU shares the same stored file
-- until that SKU's image is removed or replaced.
INSERT INTO "ProductImage" ("id", "productId", "skuId", "storageKey", "publicUrl", "position", "createdAt", "updatedAt")
SELECT gen_random_uuid()::text, image."productId", sku."id", image."storageKey",
       image."publicUrl", image."position", image."createdAt", image."updatedAt"
FROM "ProductImage" AS image
JOIN "Sku" AS sku
  ON sku."productId" = image."productId" AND sku."id" <> image."skuId";

ALTER TABLE "ProductImage" DROP COLUMN "productId";
ALTER TABLE "ProductImage" RENAME TO "SkuImage";
ALTER TABLE "SkuImage" RENAME CONSTRAINT "ProductImage_pkey" TO "SkuImage_pkey";
ALTER INDEX "ProductImage_storageKey_idx" RENAME TO "SkuImage_storageKey_idx";

ALTER TABLE "SkuImage"
  ALTER COLUMN "skuId" SET NOT NULL,
  ADD CONSTRAINT "SkuImage_skuId_fkey" FOREIGN KEY ("skuId")
    REFERENCES "Sku"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  ADD CONSTRAINT "SkuImage_position_check" CHECK ("position" BETWEEN 1 AND 5);
CREATE UNIQUE INDEX "SkuImage_skuId_position_key" ON "SkuImage" ("skuId", "position");

COMMIT;
