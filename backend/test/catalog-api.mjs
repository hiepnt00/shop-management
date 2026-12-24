import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { test } from "node:test";

const base = process.env.SHOP_TEST_API_URL?.replace(/\/$/, "");
const csrf = { "X-Requested-With": "XMLHttpRequest" };
const png = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAIAAACQd1PeAAAADElEQVR4nGOoFg8AAAHzAOOk+rx6AAAAAElFTkSuQmCC",
  "base64",
);

test(
  "authenticated catalog, image lifecycle and soft deletion",
  { skip: !base },
  async () => {
    const username = process.env.INITIAL_ADMIN_USERNAME;
    const password = process.env.INITIAL_ADMIN_PASSWORD;
    assert.ok(
      username && password,
      "Set the disposable API's admin credentials.",
    );
    let cookie;
    async function request(path, method = "GET", body, headers = {}) {
      const isForm = body instanceof FormData;
      return fetch(base + path, {
        method,
        headers: {
          ...(cookie ? { Cookie: cookie } : {}),
          ...csrf,
          ...(!isForm && body ? { "Content-Type": "application/json" } : {}),
          ...headers,
        },
        body: body && (isForm ? body : JSON.stringify(body)),
      });
    }
    async function check(path, method, body, expected) {
      const response = await request(path, method, body);
      assert.equal(response.status, expected, method + " " + path);
      return response.status === 204 ? undefined : response.json();
    }
    async function upload(id, position, { bytes = png, headers = {} } = {}) {
      const form = new FormData();
      if (position !== undefined) form.set("position", String(position));
      form.set("file", new Blob([bytes], { type: "image/png" }), "sample.png");
      return request("/skus/" + id + "/images", "POST", form, headers);
    }
    async function stage({
      bytes = png,
      headers = {},
      type = "image/png",
    } = {}) {
      const form = new FormData();
      form.set("file", new Blob([bytes], { type }), "sample.png");
      return request("/product-image-staging", "POST", form, headers);
    }
    async function stagedToken() {
      const response = await stage();
      assert.equal(response.status, 201);
      return (await response.json()).uploadToken;
    }
    assert.equal((await request("/products")).status, 401);
    assert.equal((await stage()).status, 401);
    const protectedSku = "/skus/" + randomUUID() + "/images";
    assert.equal((await upload(randomUUID())).status, 401);
    await check(protectedSku + "/reorder", "PATCH", { imageIds: [] }, 401);
    await check(protectedSku + "/" + randomUUID(), "DELETE", undefined, 401);
    const credentials = { username, password };
    assert.equal(
      (
        await request("/auth/login", "POST", credentials, {
          "X-Requested-With": "",
        })
      ).status,
      403,
    );
    const login = await request("/auth/login", "POST", credentials);
    assert.equal(login.status, 200);
    const setCookie = login.headers.get("set-cookie");
    assert.match(setCookie, /HttpOnly/i);
    assert.match(setCookie, /SameSite=Strict/i);
    cookie = setCookie.split(";")[0];
    assert.equal(
      (await check("/auth/me", "GET", undefined, 200)).username,
      username,
    );
    assert.equal(
      (await stage({ headers: { "X-Requested-With": "" } })).status,
      403,
    );
    assert.equal((await stage({ bytes: "invalid image" })).status, 400);
    assert.equal((await stage({ type: "image/jpeg" })).status, 400);
    const oversized = await stage({
      bytes: new Uint8Array(32 * 1024 * 1024 + 1),
    });
    assert.equal(oversized.status, 413);
    assert.equal(
      (
        await request("/products", "POST", {
          name: "a".repeat(2 * 1024 * 1024),
        })
      ).status,
      413,
    );

    const code = "TEST-" + randomUUID();
    const product = await check(
      "/products",
      "POST",
      {
        code,
        name: "Synthetic catalog fixture",
        skus: [
          { skuCode: code + "-M", color: "Red", size: "M" },
          {
            skuCode: code + "-L",
            color: "Red",
            size: "L",
            defaultSalePrice: 120000,
          },
        ],
      },
      201,
    );
    const path = "/products/" + product.id;
    try {
      const fullManifest = Array.from({ length: 500 }, (_, index) => ({
        color: "Mẫu".repeat(40),
        size: String(index),
        images: Array.from({ length: 5 }, (_, slot) => ({
          position: slot + 1,
          uploadToken: randomUUID() + ".png",
        })),
      }));
      const fullCreate = { name: "Full fixture", skus: fullManifest };
      assert.ok(Buffer.byteLength(JSON.stringify(fullCreate)) > 100 * 1024);
      const fullCreateResult = await check(
        "/products",
        "POST",
        fullCreate,
        409,
      );
      assert.equal(fullCreateResult.code, "IMAGE_UPLOAD_UNAVAILABLE");
      const fullEdit = {
        skus: fullManifest.map((sku) => ({
          ...sku,
          id: randomUUID(),
          expectedImages: sku.images.map(({ position, uploadToken }) => ({
            id: randomUUID(),
            position,
            publicUrl: "/api/v1/product-images/" + uploadToken,
          })),
        })),
      };
      const fullEditResult = await check(path, "PATCH", fullEdit, 409);
      assert.equal(fullEditResult.code, "IMAGE_UPLOAD_UNAVAILABLE");
      assert.equal(product.skus.length, 2);
      assert.equal(product.code, code);
      assert.deepEqual(
        product.skus.map((sku) => sku.skuCode),
        [code + "-L", code + "-M"],
      );
      assert.ok(!Object.hasOwn(product, "images"));
      assert.deepEqual(
        product.skus.map((sku) => sku.images),
        [[], []],
      );
      const category = "Category-" + randomUUID();
      const dimension = "Dimension-" + randomUUID();
      const automatic = {
        name: "Synthetic automatic codes",
        category,
        skus: [
          { color: "Red", size: dimension },
          { color: "Red", size: "M" },
        ],
      };
      const created = await Promise.all([
        check("/products", "POST", automatic, 201),
        check("/products", "POST", automatic, 201),
      ]);
      try {
        const parameter = new URLSearchParams({
          q: category.toLowerCase(),
          page: "2",
          pageSize: "1",
        });
        const catalogPage = await check(
          "/products?" + parameter,
          "GET",
          undefined,
          200,
        );
        assert.equal(catalogPage.total, 2);
        assert.deepEqual(
          catalogPage.items.map((item) => item.code),
          [created.map((entry) => entry.code).sort()[1]],
        );
        parameter.set("q", dimension.toLowerCase());
        const skusBySize = await check(
          "/skus?" + parameter,
          "GET",
          undefined,
          200,
        );
        assert.equal(skusBySize.total, 2);
        assert.equal(skusBySize.items[0].size, dimension);
        for (const entry of created) {
          assert.match(entry.code, /^SP-[A-F0-9]{12}$/);
          for (const sku of entry.skus)
            assert.match(sku.skuCode, /^SKU-[A-F0-9]{12}$/);
        }
        assert.notEqual(created[0].code, created[1].code);
        const skuCodes = created.flatMap((p) => p.skus.map((s) => s.skuCode));
        assert.equal(new Set(skuCodes).size, 4);
        const existing = created[0].skus[0];
        const edited = await check(
          "/products/" + created[0].id,
          "PATCH",
          {
            name: "Renamed",
            skus: [
              { id: existing.id, color: "Blue", size: existing.size },
              { color: "Green", size: "L" },
            ],
          },
          200,
        );
        assert.equal(edited.code, created[0].code);
        for (const sku of created[0].skus)
          assert.equal(
            edited.skus.find((s) => s.id === sku.id)?.skuCode,
            sku.skuCode,
          );
        const added = edited.skus.find((s) => s.color === "Green");
        assert.match(added.skuCode, /^SKU-[A-F0-9]{12}$/);
        assert.ok(!skuCodes.includes(added.skuCode));
        await check("/products", "POST", { ...automatic, code }, 409);
        await check(
          "/products",
          "POST",
          { ...automatic, skus: [{ skuCode: existing.skuCode }] },
          409,
        );
      } finally {
        for (const entry of created)
          await check("/products/" + entry.id, "DELETE", undefined, 200);
      }
      assert.equal(
        (await check("/skus?q=" + code, "GET", undefined, 200)).total,
        2,
      );
      const [large, medium] = product.skus;
      const largePath = "/skus/" + large.id + "/images";
      const mediumPath = "/skus/" + medium.id + "/images";
      assert.equal((await upload(large.id, 6)).status, 400);
      assert.equal((await upload(large.id, 1, { bytes: "bad" })).status, 400);
      assert.equal(
        (
          await upload(large.id, 1, {
            headers: { "X-Requested-With": "" },
          })
        ).status,
        403,
      );
      assert.equal((await upload(randomUUID(), 1)).status, 404);
      const images = [];
      for (let position = 1; position <= 5; position++) {
        const image = await upload(large.id, position);
        assert.equal(image.status, 201);
        const asset = await image.json();
        assert.equal(asset.skuId, large.id);
        assert.equal(asset.position, position);
        images.push(asset);
      }
      const overflow = await upload(large.id);
      assert.equal(overflow.status, 409);
      assert.equal((await overflow.json()).code, "IMAGE_LIMIT_EXCEEDED");
      const addedToMedium = await upload(medium.id);
      assert.equal(addedToMedium.status, 201);
      const mediumImage = await addedToMedium.json();
      assert.equal(mediumImage.skuId, medium.id);
      assert.equal(mediumImage.position, 1);

      await check(largePath + "/" + mediumImage.id, "DELETE", undefined, 404);
      await check(
        mediumPath + "/reorder",
        "PATCH",
        { imageIds: [images[0].id] },
        400,
      );
      await check(
        largePath + "/reorder",
        "PATCH",
        { imageIds: [images[0].id, images[0].id] },
        400,
      );
      const replaced = await upload(large.id, 1);
      assert.equal(replaced.status, 201);
      const replacement = await replaced.json();
      assert.equal(replacement.id, images[0].id);
      assert.notEqual(replacement.publicUrl, images[0].publicUrl);
      const imageUrl = (asset) => new URL(asset.publicUrl, base);
      const getImage = (asset) =>
        fetch(imageUrl(asset), { headers: { Cookie: cookie } });
      assert.equal((await getImage(images[0])).status, 404);
      assert.equal((await fetch(imageUrl(replacement))).status, 401);
      const current = await getImage(replacement);
      assert.equal(current.status, 200);
      assert.match(current.headers.get("Content-Type"), /image\/png/);
      const imageIds = images
        .map((i, n) => (n === 0 ? replacement.id : i.id))
        .reverse();
      await check(largePath + "/reorder", "PATCH", { imageIds }, 200);
      const updated = await check(path, "GET", undefined, 200);
      assert.ok(!Object.hasOwn(updated, "images"));
      assert.deepEqual(
        updated.skus[0].images.map(({ id, position }) => [id, position]),
        imageIds.map((id, index) => [id, index + 1]),
      );
      assert.deepEqual(
        updated.skus[1].images.map((image) => image.id),
        [mediumImage.id],
      );
      const listed = await check("/products?q=" + code, "GET", undefined, 200);
      assert.equal(listed.total, 1);
      assert.equal(listed.items[0].skus[0].images[0].id, imageIds[0]);
      assert.equal(listed.items[0].skus[1].images[0].id, mediumImage.id);
      await check(largePath + "/" + replacement.id, "DELETE", undefined, 204);
      assert.equal((await getImage(replacement)).status, 404);
      assert.equal((await getImage(mediumImage)).status, 200);
      // Remove synthetic files while the product is active.
      for (const image of images.slice(1))
        await check(largePath + "/" + image.id, "DELETE", undefined, 204);
      await check(mediumPath + "/" + mediumImage.id, "DELETE", undefined, 204);

      const [front, back, other, addedPhoto] = await Promise.all(
        Array.from({ length: 4 }, () => stagedToken()),
      );
      const stagedPath = (token) => "/product-images/" + token;
      assert.equal((await request(stagedPath(front))).status, 404);
      const inlineCode = "TEST-" + randomUUID();
      const inlineInput = {
        code: inlineCode,
        name: "Synthetic inline galleries",
        skus: [
          {
            skuCode: inlineCode + "-Z",
            color: "Red",
            size: "M",
            images: [
              { position: 1, uploadToken: front },
              { position: 4, uploadToken: back },
            ],
          },
          {
            skuCode: inlineCode + "-A",
            color: "Blue",
            size: "M",
            images: [{ position: 2, uploadToken: other }],
          },
        ],
      };
      await check(
        "/products",
        "POST",
        {
          ...inlineInput,
          skus: [
            inlineInput.skus[0],
            {
              ...inlineInput.skus[1],
              images: [{ position: 2, uploadToken: front }],
            },
          ],
        },
        400,
      );
      await check(
        "/products",
        "POST",
        { ...inlineInput, code, skus: [inlineInput.skus[0]] },
        409,
      );
      const inline = await check("/products", "POST", inlineInput, 201);
      const inlinePath = "/products/" + inline.id;
      try {
        const [blue, red] = inline.skus;
        assert.equal(blue.color, "Blue");
        assert.equal(red.color, "Red");
        assert.deepEqual(
          blue.images.map(({ publicUrl }) => publicUrl),
          ["/api/v1" + stagedPath(other)],
        );
        assert.deepEqual(
          red.images.map(({ publicUrl, position }) => [publicUrl, position]),
          [
            ["/api/v1" + stagedPath(front), 1],
            ["/api/v1" + stagedPath(back), 4],
          ],
        );
        assert.equal((await request(stagedPath(front))).status, 200);
        const reused = await check(
          "/products",
          "POST",
          {
            name: "Used upload",
            skus: [{ images: [{ position: 1, uploadToken: front }] }],
          },
          409,
        );
        assert.equal(reused.code, "IMAGE_UPLOAD_UNAVAILABLE");

        const moved = { imageId: red.images[1].id, position: 1 };
        const redChange = {
          id: red.id,
          color: red.color,
          size: red.size,
          expectedImages: red.images,
          images: [moved],
        };
        const greenAddition = {
          color: "Green",
          size: "L",
          images: [{ position: 5, uploadToken: addedPhoto }],
        };
        await check(
          inlinePath,
          "PATCH",
          {
            name: "Must roll back",
            skus: [
              redChange,
              greenAddition,
              {
                id: blue.id,
                color: blue.color,
                size: blue.size,
                images: [{ imageId: red.images[0].id, position: 2 }],
              },
            ],
          },
          400,
        );
        const unedited = await check(inlinePath, "GET", undefined, 200);
        assert.equal(unedited.name, inline.name);
        assert.deepEqual(unedited.skus, inline.skus);
        assert.equal((await request(stagedPath(addedPhoto))).status, 404);
        assert.equal((await request(stagedPath(front))).status, 200);

        const edited = await check(
          inlinePath,
          "PATCH",
          { name: "Saved inline edit", skus: [redChange, greenAddition] },
          200,
        );
        assert.deepEqual(edited.skus.find(({ id }) => id === red.id).images, [
          { ...red.images[1], position: 1 },
        ]);
        assert.deepEqual(
          edited.skus.find(({ id }) => id === blue.id).images,
          blue.images,
        );
        assert.equal(
          edited.skus.find(({ color }) => color === "Green").images[0]
            .publicUrl,
          "/api/v1" + stagedPath(addedPhoto),
        );
        assert.equal((await request(stagedPath(front))).status, 404);
        assert.equal((await request(stagedPath(back))).status, 200);

        const blueReplacement = await upload(blue.id, 2);
        assert.equal(blueReplacement.status, 201);
        const replacement = await blueReplacement.json();
        assert.equal(replacement.id, blue.images[0].id);
        const stale = await check(
          inlinePath,
          "PATCH",
          {
            skus: [
              {
                id: blue.id,
                color: blue.color,
                size: blue.size,
                images: [],
                expectedImages: blue.images,
              },
            ],
          },
          409,
        );
        assert.equal(stale.code, "IMAGE_GALLERY_CHANGED");
        const cleared = await check(
          inlinePath,
          "PATCH",
          {
            skus: [
              {
                id: blue.id,
                color: blue.color,
                size: blue.size,
                images: [],
                expectedImages: [
                  {
                    id: replacement.id,
                    position: replacement.position,
                    publicUrl: replacement.publicUrl,
                  },
                ],
              },
            ],
          },
          200,
        );
        assert.deepEqual(
          cleared.skus.find(({ id }) => id === blue.id).images,
          [],
        );
        assert.equal((await getImage(replacement)).status, 404);
      } finally {
        const inlineCurrent = await check(inlinePath, "GET", undefined, 200);
        for (const sku of inlineCurrent.skus)
          for (const image of sku.images)
            await check(
              "/skus/" + sku.id + "/images/" + image.id,
              "DELETE",
              undefined,
              204,
            );
        await check(inlinePath, "DELETE", undefined, 200);
      }
    } finally {
      await check(path, "DELETE", undefined, 200);
    }
    assert.equal(
      (await check("/skus?q=" + code, "GET", undefined, 200)).total,
      0,
    );
    const deleted = await check(path, "GET", undefined, 200);
    assert.equal(deleted.isDeleted, true);
    assert.equal(deleted.skus.length, 2);
    const deletedUpload = await upload(deleted.skus[0].id, 1);
    assert.equal(deletedUpload.status, 409);
    assert.equal((await deletedUpload.json()).code, "PRODUCT_DELETED");
    await check("/auth/logout", "POST", undefined, 204);
    assert.equal((await request("/auth/me")).status, 401);
  },
);
