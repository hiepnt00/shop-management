import "reflect-metadata";
import { HttpException } from "@nestjs/common";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import test from "node:test";
import { PrismaService } from "../src/common/prisma.service";
import { InventoryService } from "../src/domain/inventory.service";
import { OrdersService } from "../src/domain/orders.service";
import { PurchasingService } from "../src/domain/purchasing.service";
import { InventoryReconciliationService } from "../src/domain/store";
import { CatalogService } from "../src/products/catalog.service";
import { ImagesService } from "../src/products/images.service";
import { LocalImages } from "../src/products/local-images";

const databaseUrl = process.env.SKU_IMAGE_TEST_DATABASE_URL;
const backend = resolve(__dirname, "..");
const schemaFile = resolve(backend, "../database/prisma/schema.prisma");
const migration = (path: string) =>
  readFileSync(
    resolve(schemaFile, "../migrations", path, "migration.sql"),
    "utf8",
  );

test(
  "migrates historical images to ordered SKU references and cleans up the last reference",
  { skip: !databaseUrl },
  async () => {
    const url = new URL(databaseUrl!);
    assert.ok(
      ["127.0.0.1", "localhost", "[::1]", "db-test"].includes(url.hostname) &&
        /_test$/.test(url.pathname),
      "Image migration fixtures require an owner connection to a disposable local database ending in _test.",
    );
    const schema = "sku_image_fixture_" + randomUUID().replaceAll("-", "");
    url.searchParams.set("schema", schema);
    const db = new PrismaService({ datasourceUrl: url.toString() });

    function execute(sql: string) {
      return spawnSync(
        process.execPath,
        [
          resolve(backend, "node_modules/prisma/build/index.js"),
          "db",
          "execute",
          "--stdin",
          "--schema",
          schemaFile,
        ],
        {
          cwd: backend,
          env: { ...process.env, DATABASE_URL: url.toString() },
          input: `SET search_path TO "${schema}";\n` + sql,
          encoding: "utf8",
          timeout: 30000,
        },
      );
    }
    function run(sql: string) {
      const result = execute(sql);
      assert.ifError(result.error);
      assert.equal(result.status, 0, result.stderr);
    }

    const firstSkuId = randomUUID();
    const secondSkuId = randomUUID();
    const primaryKey = "11111111-1111-4111-8111-111111111111.png";
    const secondKey = "22222222-2222-4222-8222-222222222222.png";
    const primaryUrl = "/api/v1/product-images/" + primaryKey;
    const secondUrl = "/api/v1/product-images/" + secondKey;
    try {
      await db.$executeRawUnsafe(`CREATE SCHEMA "${schema}"`);
      run(migration("202612180001_initial"));
      run(`
        INSERT INTO "Product" ("id", "code", "name", "isDeleted", "deletedAt", "updatedAt") VALUES
          ('active', 'P-A', 'Active fixture', false, NULL, now()),
          ('deleted', 'P-B', 'Deleted fixture', true, now(), now()),
          ('orphan', 'P-C', 'Orphan fixture', false, NULL, now());
        INSERT INTO "Sku" ("id", "productId", "skuCode", "size", "updatedAt") VALUES
          ('${secondSkuId}', 'active', 'SKU-B', 'L', now()),
          ('${firstSkuId}', 'active', 'SKU-A', 'S', now()),
          ('historical', 'deleted', 'SKU-C', '', now());
        INSERT INTO "ProductImage" ("id", "productId", "storageKey", "publicUrl", "position", "createdAt", "updatedAt") VALUES
          ('primary-image', 'active', '${primaryKey}', '${primaryUrl}', 2, '2025-01-01', '2025-02-01'),
          ('second-image', 'active', '${secondKey}', '${secondUrl}', 5, '2025-03-01', '2025-04-01'),
          ('historical-image', 'deleted', 'historical.png', '/historical.png', 3, '2025-01-01', '2025-02-01'),
          ('orphan-image', 'orphan', 'orphan.png', '/orphan.png', 1, '2025-01-01', '2025-02-01');
      `);
      const next = migration("202612220001_sku_images");
      const failed = execute(next);
      assert.ifError(failed.error);
      assert.equal(failed.status, 1);
      assert.match(failed.stderr, /image belongs to a product without a SKU/);
      const untouched = await db.$queryRaw<{ id: string }[]>`
        SELECT "id" FROM "ProductImage" ORDER BY "id"`;
      assert.deepEqual(
        untouched.map((row) => row.id),
        ["historical-image", "orphan-image", "primary-image", "second-image"],
      );
      await db.$executeRaw`DELETE FROM "ProductImage" WHERE "id" = 'orphan-image'`;
      run(next);

      const rows = await db.skuImage.findMany({
        where: { skuId: { in: [firstSkuId, secondSkuId] } },
        orderBy: { position: "asc" },
      });
      const first = rows.filter((row) => row.skuId === firstSkuId);
      const second = rows.filter((row) => row.skuId === secondSkuId);
      assert.deepEqual(
        first.map((row) => [
          row.id,
          row.position,
          row.storageKey,
          row.publicUrl,
        ]),
        [
          ["primary-image", 2, primaryKey, primaryUrl],
          ["second-image", 5, secondKey, secondUrl],
        ],
      );
      const metadata = ({
        position,
        storageKey,
        publicUrl,
        createdAt,
        updatedAt,
      }: (typeof rows)[number]) => [
        position,
        storageKey,
        publicUrl,
        createdAt.toISOString(),
        updatedAt.toISOString(),
      ];
      assert.deepEqual(second.map(metadata), first.map(metadata));
      assert.deepEqual(
        first.map((row) => [
          row.createdAt.toISOString(),
          row.updatedAt.toISOString(),
        ]),
        [
          ["2025-01-01T00:00:00.000Z", "2025-02-01T00:00:00.000Z"],
          ["2025-03-01T00:00:00.000Z", "2025-04-01T00:00:00.000Z"],
        ],
      );
      for (const row of second) assert.match(row.id, /^[a-f0-9-]{36}$/);
      await assert.rejects(
        db.skuImage.create({
          data: {
            skuId: firstSkuId,
            storageKey: primaryKey,
            publicUrl: primaryUrl,
            position: 6,
          },
        }),
        /SkuImage_position_check/,
      );
      const removed: string[] = [];
      const files = new LocalImages();
      let failRemoval = false;
      files.remove = async (key) => {
        if (failRemoval) throw Error("Synthetic file removal failure");
        removed.push(key);
      };
      const images = new ImagesService(db, files);
      const catalog = new CatalogService(db, images);
      const historical = await catalog.get("deleted");
      assert.equal(historical.isDeleted, true);
      assert.deepEqual(historical.skus[0].images, [
        { id: "historical-image", position: 3, publicUrl: "/historical.png" },
      ]);

      const store = new InventoryReconciliationService(db);
      const orders = new OrdersService(store);
      const receipts = new PurchasingService(store);
      const inventory = new InventoryService(store);
      const order = await orders.create({
        customerName: "Synthetic image fixture",
        phone: "000",
        shippingAddress: "Fixture",
        items: [{ skuId: secondSkuId, quantity: 1, unitSalePrice: 120 }],
      });
      const receipt = await receipts.create({
        supplierName: "Fixture",
        lines: [{ skuId: secondSkuId, orderedQuantity: 1, unitCost: 100 }],
      });
      const representative = second[0];
      assert.deepEqual((await orders.get(order.id)).items[0].sku.images, [
        representative,
      ]);
      assert.deepEqual((await receipts.get(receipt.id)).lines[0].sku.images, [
        representative,
      ]);
      const inventoryList = await inventory.summary({});
      assert.ok(Array.isArray(inventoryList));
      const balance = inventoryList.find((row) => row.skuId === secondSkuId);
      assert.deepEqual(balance?.sku.images, [representative]);
      assert.ok(!Object.hasOwn(balance!.sku.product, "images"));

      await catalog.update("active", {
        skus: [{ id: firstSkuId, size: "S", images: [] }],
      });
      assert.deepEqual(removed, []);
      assert.equal(await images.path(primaryKey), files.path(primaryKey));
      assert.equal(await images.path(secondKey), files.path(secondKey));
      await images.remove(secondSkuId, second[0].id);
      assert.deepEqual(removed, [primaryKey]);
      await assert.rejects(images.path(primaryKey), /Not Found/);
      assert.deepEqual((await orders.get(order.id)).items[0].sku.images, [
        second[1],
      ]);
      failRemoval = true;
      const cleared = await catalog.update("active", {
        skus: [{ id: secondSkuId, size: "L", images: [] }],
      });
      assert.deepEqual(
        cleared.skus.find(({ id }) => id === secondSkuId)?.images,
        [],
      );
      assert.ok(
        await db.imageCleanup.findUnique({ where: { storageKey: secondKey } }),
      );
      await assert.rejects(images.path(secondKey), /Not Found/);
      failRemoval = false;
      await images.cleanupDisplaced([secondKey]);
      assert.deepEqual(removed, [primaryKey, secondKey]);
      assert.equal(await db.imageCleanup.count(), 0);

      await db.imageCleanup.createMany({
        data: Array.from({ length: 2499 }, (_, index) => ({
          storageKey: "stage:capacity-fixture-" + index,
        })),
      });
      const stagedWrites: string[] = [];
      files.canStage = async () => true;
      files.write = async (key) => {
        stagedWrites.push(key);
      };
      const file = {
        buffer: Buffer.from(
          "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAIAAACQd1PeAAAADElEQVR4nGOoFg8AAAHzAOOk+rx6AAAAAElFTkSuQmCC",
          "base64",
        ),
        mimetype: "image/png",
        originalname: "fixture.png",
      } as Express.Multer.File;
      const attempts = await Promise.allSettled([
        images.stage(file),
        images.stage(file),
      ]);
      const accepted = attempts.filter(
        (attempt) => attempt.status === "fulfilled",
      );
      const rejected = attempts.filter(
        (attempt) => attempt.status === "rejected",
      );
      assert.equal(accepted.length, 1);
      assert.equal(rejected.length, 1);
      assert.ok(rejected[0].reason instanceof HttpException);
      assert.equal(rejected[0].reason.getStatus(), 429);
      assert.match(
        JSON.stringify(rejected[0].reason.getResponse()),
        /IMAGE_STAGING_LIMIT_EXCEEDED/,
      );
      assert.deepEqual(stagedWrites, [accepted[0].value.uploadToken]);
      assert.equal(await db.imageCleanup.count(), 2500);

      await db.imageCleanup.delete({
        where: { storageKey: "stage:capacity-fixture-0" },
      });
      files.canStage = async () => false;
      await assert.rejects(images.stage(file), (error) => {
        assert.ok(error instanceof HttpException);
        assert.equal(error.getStatus(), 507);
        assert.match(
          JSON.stringify(error.getResponse()),
          /IMAGE_STORAGE_INSUFFICIENT/,
        );
        return true;
      });
      assert.equal(stagedWrites.length, 1);
      assert.equal(await db.imageCleanup.count(), 2499);
    } finally {
      try {
        await db.$executeRawUnsafe(`DROP SCHEMA IF EXISTS "${schema}" CASCADE`);
      } finally {
        await db.$disconnect();
      }
    }
  },
);
