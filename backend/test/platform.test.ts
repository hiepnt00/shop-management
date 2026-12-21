import assert from "node:assert/strict";
import { test } from "node:test";
import sharp from "sharp";
import {
  newProduct,
  slotSchema,
  reorderSchema,
  updateProduct,
} from "../src/products/catalog-input";
import { decodeImage } from "../src/products/local-images";

test("catalog codes may be omitted on creation and edit", () => {
  const sku = { color: "Red", size: "L" };
  const input = { name: "Example", skus: [sku] };
  assert.deepEqual(newProduct.parse(input), input);
  const edit = {
    skus: [{ ...sku, id: "8e024632-ab5e-4aae-be59-848d4356c724" }],
  };
  assert.deepEqual(updateProduct.parse(edit), edit);
  assert.equal(newProduct.safeParse({ ...input, code: " " }).success, false);
  assert.equal(
    newProduct.safeParse({ ...input, skus: [{ ...sku, skuCode: "" }] }).success,
    false,
  );
});

test("catalog requires independent variants and validates URLs and amounts", () => {
  const fields = { name: "Example", code: "EX" };
  assert.equal(newProduct.safeParse({ ...fields, skus: [] }).success, false);
  const skus = [
    { skuCode: "A", color: "Red", size: "L", defaultSalePrice: 20000 },
  ];
  assert.equal(newProduct.safeParse({ ...fields, skus }).success, true);
  assert.equal(
    newProduct.safeParse({ ...fields, skus, productUrl: "javascript:void(0)" })
      .success,
    false,
  );
  assert.equal(
    newProduct.safeParse({
      ...fields,
      skus: [{ skuCode: "A", defaultSalePrice: 1.1 }],
    }).success,
    false,
  );
  assert.equal(slotSchema.safeParse({ position: "6" }).success, false);
  const id = "8e024632-ab5e-4aae-be59-848d4356c724";
  assert.equal(reorderSchema.safeParse({ imageIds: [id, id] }).success, false);
});

test("images require matching decoded raster data, extension and MIME", async () => {
  const buffer = await sharp({
    create: { width: 8, height: 8, channels: 3, background: "white" },
  })
    .png()
    .toBuffer();
  const file = {
    originalname: "example.png",
    mimetype: "image/png",
    buffer,
  } as Express.Multer.File;
  const image = await decodeImage(file);
  assert.match(image.key, /^[a-f0-9-]+\.png$/);
  assert.equal((await sharp(image.buffer).metadata()).width, 8);
  await assert.rejects(decodeImage({ ...file, mimetype: "image/jpeg" }));
  await assert.rejects(decodeImage({ ...file, originalname: "bad.txt" }));
  await assert.rejects(
    decodeImage({ ...file, buffer: buffer.subarray(0, 12) }),
  );
});
