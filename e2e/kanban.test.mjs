import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import test from "node:test";
import { chromium } from "playwright-core";

const baseURL = process.env.SHOP_BROWSER_TEST_URL;

test(
  "Kanban persists dragged orders, checks handoff confirmation and reallocates at New priority",
  { skip: !baseURL },
  async () => {
    assert.ok(["localhost", "127.0.0.1"].includes(new URL(baseURL).hostname));
    const browser = await chromium.launch({
      channel: process.env.CHROME_PATH ? undefined : "chrome",
      executablePath: process.env.CHROME_PATH,
      headless: true,
    });
    try {
      const page = await browser.newPage({
        baseURL,
        viewport: { width: 1440, height: 900 },
        hasTouch: true,
      });
      const request = page.request;
      const headers = { "X-Requested-With": "XMLHttpRequest" };
      async function post(path, data) {
        const r = await request.post("/api/v1" + path, { headers, data });
        assert.ok(r.ok(), path + " " + r.status());
        return r.json();
      }
      await post("/auth/login", {
        username: process.env.INITIAL_ADMIN_USERNAME,
        password: process.env.INITIAL_ADMIN_PASSWORD,
      });
      const code = "DRAG-" + randomUUID();
      const p = await post("/products", {
        code,
        name: "Kanban fixture",
        skus: [{ skuCode: code }],
      });
      const skuId = p.skus[0].id;
      const receipt = await post("/purchase-receipts", {
        supplierName: code,
        lines: [
          { skuId, orderedQuantity: 1, receivedQuantity: 1, unitCost: 50 },
        ],
      });
      await post("/purchase-receipts/" + receipt.id + "/confirm", {});
      const create = (label) =>
        post("/orders", {
          customerName: code + label,
          phone: "000",
          shippingAddress: "Test",
          items: [{ skuId, quantity: 1, unitSalePrice: 100 }],
        });
      const a = await create(" A"),
        b = await create(" B");
      const card = (o) =>
        page.locator('.order-card[data-order-id="' + o.id + '"]');
      const lane = (col) => page.locator('.lane[data-column="' + col + '"]');
      const laneCard = (col, o) =>
        lane(col).locator('[data-order-id="' + o.id + '"]');
      const state = async (o) =>
        (await request.get("/api/v1/orders/" + o.id)).json();
      async function openBoard() {
        await page.goto("/");
        await page
          .getByRole("navigation")
          .getByRole("button", { name: "Đơn hàng", exact: true })
          .click();
        await page.getByLabel("Tìm đơn hàng").fill(code);
        await card(a).waitFor();
      }
      async function dropIntoGap(o, point, destination, before) {
        await card(o).scrollIntoViewIfNeeded();
        const from = await card(o).boundingBox();
        const gap = lane(destination).locator(".order-drop-placeholder");
        await page.mouse.move(from.x + from.width / 2, from.y + 20);
        await page.mouse.down();
        await page.mouse.move(point.x, point.y, { steps: 12 });
        await page.mouse.move(point.x + 1, point.y);
        await gap.waitFor();
        const bounds = await gap.boundingBox();
        assert.ok(Math.abs(bounds.height - from.height) <= 1);
        assert.equal(await gap.innerText(), "");
        assert.equal(
          await gap.evaluate((el) => getComputedStyle(el).borderStyle),
          "dashed",
        );
        assert.equal(
          await gap.evaluate(
            (el) => el.nextElementSibling?.dataset.orderId ?? null,
          ),
          before,
        );
        if (before) {
          const next = await lane(destination)
            .locator('[data-order-id="' + before + '"]')
            .boundingBox();
          assert.ok(next.y >= bounds.y + bounds.height);
        }
        await page.mouse.move(
          bounds.x + bounds.width / 2,
          bounds.y + bounds.height / 2,
        );
        assert.equal((await gap.boundingBox()).y, bounds.y);
        await page.mouse.up();
        await gap.waitFor({ state: "detached" });
        return bounds.y;
      }
      async function drop(o, to) {
        await page
          .locator(
            '.order-card[draggable="true"][data-order-id="' + o.id + '"]',
          )
          .waitFor();
        const response = page.waitForResponse(
          (r) =>
            r.url().endsWith("/orders/" + o.id + "/transition") &&
            r.request().method() === "POST",
        );
        if (to === "NEW") {
          const header = await lane("NEW").locator("h3").boundingBox();
          await dropIntoGap(
            o,
            { x: header.x + 15, y: header.y + 8 },
            "NEW",
            null,
          );
        } else {
          await card(o).dragTo(lane(to).locator("h3"));
        }
        assert.ok((await response).ok());
        await laneCard(to, o).waitFor();
      }
      await openBoard();
      const reorder = page.waitForResponse(
        (r) =>
          r.url().endsWith("/orders/reorder-new") &&
          r.request().method() === "POST",
      );
      const first = await card(a).boundingBox();
      await dropIntoGap(b, { x: first.x + 15, y: first.y + 4 }, "NEW", a.id);
      assert.ok((await reorder).ok());
      assert.ok(
        (await state(b)).newColumnSortOrder <
          (await state(a)).newColumnSortOrder,
      );
      async function moveToBottom(source, previous) {
        const last = await card(previous).boundingBox();
        const saved = page.waitForResponse((r) =>
          r.url().endsWith("/orders/reorder-new"),
        );
        const previewY = await dropIntoGap(
          source,
          { x: last.x + 15, y: last.y + last.height - 6 },
          "NEW",
          null,
        );
        assert.ok((await saved).ok());
        await page.waitForFunction(
          ({ current, prior }) =>
            document.querySelector('[data-order-id="' + current + '"]')
              ?.previousElementSibling?.dataset.orderId === prior,
          { current: source.id, prior: previous.id },
        );
        assert.ok(
          Math.abs((await card(source).boundingBox()).y - previewY) <= 1,
        );
      }
      await moveToBottom(b, a);
      await moveToBottom(a, b);
      await drop(a, "SHIPPING");
      assert.equal((await state(a)).status, "WAITING");
      await drop(a, "NEW");
      assert.ok(
        (await state(b)).newColumnSortOrder <
          (await state(a)).newColumnSortOrder,
      );
      await drop(a, "SHIPPING");
      page.once("dialog", (d) => d.accept());
      await card(a).getByRole("switch").click();
      await card(a).getByRole("switch", { checked: true }).waitFor();

      page.once("dialog", (d) => d.dismiss());
      await card(a).dragTo(lane("NEW").locator("h3"));
      assert.equal((await state(a)).status, "IN_TRANSIT");
      const body = { targetColumn: "NEW", targetStatus: "NEW" };
      const rejected = await request.post(
        "/api/v1/orders/" + a.id + "/transition",
        { headers, data: body },
      );
      assert.equal(rejected.status(), 409);
      assert.equal(
        (await rejected.json()).code,
        "GOODS_RETURN_CONFIRMATION_REQUIRED",
      );

      page.once("dialog", async (d) => {
        assert.match(d.message(), /về shop/i);
        await d.accept();
      });
      await drop(a, "NEW");
      await openBoard();
      await laneCard("NEW", a).waitFor();
      const restored = await state(a);
      assert.equal(restored.shipping.shippedAt, null);
      assert.equal(restored.items[0].shortageQuantity, 1);
      assert.equal((await state(b)).items[0].allocatedQuantity, 1);
      assert.ok(
        restored.newColumnSortOrder > (await state(b)).newColumnSortOrder,
      );

      // Exercise the touch handle independently of Chrome's native HTML drag events.
      await page.setViewportSize({ width: 640, height: 480 });
      const grip = card(b).locator(".drag-grip");
      await grip.scrollIntoViewIfNeeded();
      const start = await grip.boundingBox();
      const target = await lane("SHIPPING").boundingBox();
      assert.ok(start && target);
      const x = start.x + start.width / 2,
        y = start.y + start.height / 2;
      const end = target.x + Math.min(60, target.width / 2);
      const session = await page.context().newCDPSession(page);
      const send = (type, points) =>
        session.send("Input.dispatchTouchEvent", { type, touchPoints: points });
      const transition = page.waitForResponse((r) =>
        r.url().endsWith("/orders/" + b.id + "/transition"),
      );
      await send("touchStart", [{ x, y }]);
      for (let n = 1; n <= 8; n++)
        await send("touchMove", [{ x: x + ((end - x) * n) / 8, y }]);
      await lane("SHIPPING").locator(".order-drop-placeholder").waitFor();
      await send("touchEnd", []);
      assert.ok((await transition).ok());
      await laneCard("SHIPPING", b).waitFor();

      // Hold near the screen edge to reach a card initially below the viewport.
      let last;
      for (let i = 0; i < 6; i++) last = await create(" extra " + i);
      await page.setViewportSize({ width: 1440, height: 900 });
      await openBoard();
      await page.setViewportSize({ width: 640, height: 480 });
      const handle = card(a).locator(".drag-grip");
      await handle.scrollIntoViewIfNeeded();
      const box = await handle.boundingBox();
      const fingerX = box.x + box.width / 2;
      const fingerY = 466;
      assert.ok((await card(last).boundingBox()).y > 480);
      await send("touchStart", [{ x: fingerX, y: box.y + box.height / 2 }]);
      await send("touchMove", [{ x: fingerX, y: fingerY }]);
      await page.waitForFunction(
        ({ id, y }) => {
          const r = document
            .querySelector('[data-order-id="' + id + '"]')
            .getBoundingClientRect();
          return r.top + r.height / 2 < y;
        },
        { id: last.id, y: fingerY },
      );
      const sorted = page.waitForResponse((r) =>
        r.url().endsWith("/orders/reorder-new"),
      );
      await send("touchEnd", []);
      assert.ok((await sorted).ok());
      assert.ok(
        (await state(a)).newColumnSortOrder >
          (await state(last)).newColumnSortOrder,
      );
    } finally {
      await browser.close();
    }
  },
);
