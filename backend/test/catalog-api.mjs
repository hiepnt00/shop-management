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
    async function upload(id, position) {
      const form = new FormData();
      if (position) form.set("position", String(position));
      form.set("file", new Blob([png], { type: "image/png" }), "sample.png");
      return request("/products/" + id + "/images", "POST", form);
    }
    assert.equal((await request("/products")).status, 401);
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

    const code = "TEST-" + randomUUID();
    const product = await check(
      "/products",
      "POST",
      {
        code,
        name: "Synthetic catalog fixture",
        skus: [
          {
            skuCode: code + "-L",
            color: "Red",
            size: "L",
            defaultSalePrice: 120000,
          },
          { skuCode: code + "-M", color: "Red", size: "M" },
        ],
      },
      201,
    );
    const path = "/products/" + product.id;
    try {
      assert.equal(product.skus.length, 2);
      assert.equal(product.code, code);
      assert.deepEqual(product.skus.map((sku) => sku.skuCode).sort(), [
        code + "-L",
        code + "-M",
      ]);
      const automatic = {
        name: "Synthetic automatic codes",
        skus: [
          { color: "Red", size: "S" },
          { color: "Red", size: "M" },
        ],
      };
      const created = await Promise.all([
        check("/products", "POST", automatic, 201),
        check("/products", "POST", automatic, 201),
      ]);
      try {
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
      const images = [];
      for (let position = 1; position <= 5; position++) {
        const image = await upload(product.id, position);
        assert.equal(image.status, 201);
        images.push(await image.json());
      }
      assert.equal((await upload(product.id)).status, 409);
      const replaced = await upload(product.id, 1);
      assert.equal(replaced.status, 201);
      const replacement = await replaced.json();
      assert.notEqual(replacement.publicUrl, images[0].publicUrl);
      const getImage = (asset) =>
        fetch(new URL(asset.publicUrl, base), { headers: { Cookie: cookie } });
      assert.equal((await getImage(images[0])).status, 404);
      const current = await getImage(replacement);
      assert.equal(current.status, 200);
      assert.match(current.headers.get("Content-Type"), /image\/png/);
      const imageIds = images
        .map((i, n) => (n === 0 ? replacement.id : i.id))
        .reverse();
      await check(path + "/images/reorder", "PATCH", { imageIds }, 200);
      const updated = await check(path, "GET", undefined, 200);
      assert.deepEqual(
        updated.images.map((i) => i.id),
        imageIds,
      );
      await check(path + "/images/" + replacement.id, "DELETE", undefined, 204);
      assert.equal((await getImage(replacement)).status, 404);
      // Remove synthetic files while the product is active.
      for (const image of images.slice(1))
        await check(path + "/images/" + image.id, "DELETE", undefined, 204);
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
    await check("/auth/logout", "POST", undefined, 204);
    assert.equal((await request("/auth/me")).status, 401);
  },
);
