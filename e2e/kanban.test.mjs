import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import test from "node:test";
import { chromium } from "playwright-core";

const baseURL = process.env.SHOP_BROWSER_TEST_URL;

test(
  "Kanban persists priority, transitions directly with stock checks, and filters terminal dates",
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
        viewport: { width: 1440, height: 1100 },
        hasTouch: true,
      });
      await page.addInitScript(() => {
        const writes = [];
        window.fixtureClipboardWrites = writes;
        Object.defineProperty(navigator, "clipboard", {
          value: {
            writeText: async (text) => {
              writes.push(text);
            },
          },
        });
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
        skus: [{ skuCode: code }, { skuCode: code + "-HIDDEN", size: "L" }],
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
      const hidden = await post("/orders", {
        customerName: "Hidden " + randomUUID(),
        phone: "001",
        shippingAddress: "Test",
        items: [{ skuId: p.skus[1].id, quantity: 1, unitSalePrice: 200 }],
      });
      const card = (o) =>
        page.locator('.order-card[data-order-id="' + o.id + '"]');
      const lane = (col) => page.locator('.lane[data-column="' + col + '"]');
      const laneCard = (col, o) =>
        lane(col).locator('[data-order-id="' + o.id + '"]');
      const state = async (o) =>
        (await request.get("/api/v1/orders/" + o.id)).json();
      const statusCard = (o, status) =>
        card(o).and(page.locator('[data-status="' + status + '"]'));
      const transitionResponse = (o) =>
        page.waitForResponse(
          (r) =>
            r.url().endsWith("/orders/" + o.id + "/transition") &&
            r.request().method() === "POST",
        );
      async function filterBoard(keyword) {
        const matched = page.waitForResponse((r) => {
          const url = new URL(r.url());
          return (
            url.pathname === "/api/v1/orders" &&
            url.searchParams.get("q") === keyword
          );
        });
        await page.getByLabel("Tìm đơn hàng").fill(keyword);
        assert.ok((await matched).ok());
      }
      async function openBoard() {
        await page.goto("/");
        await page
          .getByRole("navigation", { name: "Điều hướng chính" })
          .getByRole("button", { name: "Đơn hàng", exact: true })
          .click();
        await filterBoard(code);
        await card(a).waitFor();
      }
      async function dropIntoGap(o, point, destination, before) {
        await card(o).scrollIntoViewIfNeeded();
        await page
          .locator(`.order-card[draggable="true"][data-order-id="${o.id}"]`)
          .waitFor();
        const from = await card(o).boundingBox();
        const gap = lane(destination).locator(".order-drop-placeholder");
        await page.mouse.move(from.x + 28, from.y + 20);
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
        const x = bounds.x + bounds.width / 2;
        const y = bounds.y + bounds.height / 2;
        await page.mouse.move(x, y);
        await page.mouse.move(x + 1, y);
        assert.equal((await gap.boundingBox()).y, bounds.y);
        await page.mouse.up();
        await gap.waitFor({ state: "detached" });
        return bounds.y;
      }
      async function dragToHeader(o, to) {
        await card(o).dragTo(lane(to).locator("h3"), {
          sourcePosition: { x: 28, y: 20 },
        });
      }
      async function drop(o, to) {
        await page
          .locator(
            '.order-card[draggable="true"][data-order-id="' + o.id + '"]',
          )
          .waitFor();
        const response = transitionResponse(o);
        if (to === "NEW") {
          const header = await lane("NEW").locator("h3").boundingBox();
          await dropIntoGap(
            o,
            { x: header.x + 15, y: header.y + 8 },
            "NEW",
            null,
          );
        } else {
          await dragToHeader(o, to);
        }
        const saved = await response;
        assert.ok(saved.ok());
        assert.equal(await page.getByRole("dialog").count(), 0);
        await laneCard(to, o).waitFor();
        return saved.request().postDataJSON();
      }
      async function handoff(o) {
        const response = transitionResponse(o);
        const toggle = card(o).getByRole("switch", {
          name: "Bàn giao đơn cho vận chuyển",
        });
        await toggle.click();
        assert.ok((await response).ok());
        assert.equal(await page.getByRole("dialog").count(), 0);
        await statusCard(o, "IN_TRANSIT").waitFor();
        assert.equal(await card(o).getByRole("switch").count(), 0);
      }
      await openBoard();
      const pageTitle = page.locator(".order-page-title");
      await pageTitle.getByRole("heading", { name: "Đơn hàng" }).waitFor();
      await pageTitle.getByRole("button", { name: "Tạo đơn hàng" }).click();
      const createOrder = page.getByRole("dialog", { name: "Tạo đơn hàng" });
      await createOrder.getByRole("button", { name: "Lưu thay đổi" }).click();
      assert.equal(
        await createOrder.getByLabel("Người nhận").getAttribute("aria-invalid"),
        "true",
      );
      assert.equal(
        await createOrder
          .getByRole("combobox", { name: "Sản phẩm - màu sắc - kích thước" })
          .getAttribute("aria-invalid"),
        "true",
      );
      await createOrder
        .getByRole("button", { name: "Đóng", exact: true })
        .click();
      const near = new Intl.DateTimeFormat("sv-SE", {
        timeZone: "Asia/Ho_Chi_Minh",
        year: "numeric",
        month: "2-digit",
        day: "2-digit",
      });
      const now = Date.now();
      const today = near.format(now);
      const yesterday = near.format(now - 86400000);
      const rangeStart = near.format(now - 13 * 86400000);
      const deliveredDates = page.getByRole("group", {
        name: "Lọc theo ngày giao",
      });
      const returnDates = page.getByRole("group", {
        name: "Lọc theo ngày hoàn",
      });
      assert.equal(await returnDates.getByLabel("Từ ngày").inputValue(), "");
      assert.equal(await returnDates.getByLabel("Đến ngày").inputValue(), "");
      const keywordControl = page.getByRole("searchbox", {
        name: "Tìm đơn hàng",
      });
      const filterControls = [keywordControl, deliveredDates, returnDates];
      const desktopBounds = await Promise.all(
        filterControls.map((el) => el.boundingBox()),
      );
      const centers = desktopBounds.map(({ y, height }) => y + height / 2);
      assert.ok(Math.max(...centers) - Math.min(...centers) <= 2);
      const laneBounds = await Promise.all(
        ["NEW", "SHIPPING", "DELIVERED", "RETURN"].map((column) =>
          lane(column).boundingBox(),
        ),
      );
      assert.ok(
        laneBounds.every(({ y }) => Math.abs(y - laneBounds[0].y) <= 1),
      );
      assert.ok(
        desktopBounds.every(({ y, height }) => y + height < laneBounds[0].y),
      );
      assert.ok(Math.abs(desktopBounds[0].x - laneBounds[0].x) <= 1);
      assert.ok(
        Math.abs(
          desktopBounds[0].x +
            desktopBounds[0].width -
            laneBounds[1].x -
            laneBounds[1].width,
        ) <= 1,
      );
      async function assertAligned(filter, column) {
        const filterBounds = await filter.boundingBox();
        const columnBounds = await lane(column).boundingBox();
        assert.ok(Math.abs(filterBounds.x - columnBounds.x) <= 1);
        assert.ok(Math.abs(filterBounds.width - columnBounds.width) <= 1);
        assert.ok(filterBounds.y + filterBounds.height < columnBounds.y);
      }
      await assertAligned(deliveredDates, "DELIVERED");
      await assertAligned(returnDates, "RETURN");
      await page.setViewportSize({ width: 320, height: 568 });
      const board = page.locator(".board");
      assert.ok(await board.evaluate((el) => el.scrollWidth > el.clientWidth));
      for (const [control, column] of [
        [keywordControl, null],
        [deliveredDates, "DELIVERED"],
        [returnDates, "RETURN"],
      ]) {
        await control.scrollIntoViewIfNeeded();
        const { x, width } = await control.boundingBox();
        assert.ok(x >= 0 && x + width <= 321);
        if (column) await assertAligned(control, column);
      }
      await page.setViewportSize({ width: 1440, height: 1100 });
      await board.evaluate((el) => {
        el.scrollLeft = 0;
        window.scrollTo(0, 0);
      });
      assert.equal(
        await deliveredDates.getByLabel("Từ ngày").inputValue(),
        rangeStart,
      );
      assert.equal(
        await deliveredDates.getByLabel("Đến ngày").inputValue(),
        today,
      );
      await deliveredDates
        .getByLabel("Đến ngày")
        .fill(near.format(now - 14 * 86400000));
      await deliveredDates.getByRole("alert").waitFor();
      assert.ok(await laneCard("NEW", a).isVisible());
      await deliveredDates.getByLabel("Đến ngày").fill(today);
      await deliveredDates.getByRole("alert").waitFor({ state: "hidden" });
      const timestamps = card(a).locator(".order-timestamps");
      await timestamps.getByText("Tạo lúc", { exact: true }).waitFor();
      await timestamps.getByText("Cập nhật", { exact: true }).waitFor();
      assert.equal(
        await timestamps.locator("time").first().getAttribute("datetime"),
        a.createdAt,
      );
      assert.equal(
        await timestamps.locator("time").last().getAttribute("datetime"),
        a.updatedAt,
      );
      await card(a)
        .getByText("Điện thoại", { exact: true })
        .waitFor({ state: "attached" });
      assert.deepEqual(
        await page
          .locator(".board .lane")
          .evaluateAll((lanes) => lanes.map((el) => el.dataset.column)),
        ["NEW", "SHIPPING", "DELIVERED", "RETURN"],
      );
      const reorder = page.waitForResponse(
        (r) =>
          r.url().endsWith("/orders/reorder-new") &&
          r.request().method() === "POST",
      );
      const first = await card(a).boundingBox();
      await dropIntoGap(b, { x: first.x + 15, y: first.y + 4 }, "NEW", a.id);
      const reordered = await reorder;
      assert.ok(reordered.ok());
      assert.equal(await card(hidden).count(), 0);
      assert.ok(
        reordered.request().postDataJSON().orderIds.includes(hidden.id),
      );
      assert.ok(
        (await state(b)).newColumnSortOrder <
          (await state(a)).newColumnSortOrder,
      );
      async function moveToBottom(source, previous) {
        await page.waitForFunction(
          ({ current, follower }) => {
            const card = document.querySelector(
              '[data-order-id="' + current + '"]',
            );
            return (
              card?.draggable &&
              card.nextElementSibling?.dataset.orderId === follower
            );
          },
          { current: source.id, follower: previous.id },
        );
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
      await handoff(a);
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

      const requeue = await drop(a, "NEW");
      assert.equal(requeue.goodsBackAtShop, true);
      assert.equal(requeue.expectedStatus, "IN_TRANSIT");
      assert.ok(requeue.expectedShippedAt);
      await openBoard();
      await laneCard("NEW", a).waitFor();
      const restored = await state(a);
      assert.equal(restored.shipping.shippedAt, null);
      assert.equal(restored.items[0].shortageQuantity, 1);
      assert.equal((await state(b)).items[0].allocatedQuantity, 1);
      assert.ok(
        restored.newColumnSortOrder > (await state(b)).newColumnSortOrder,
      );

      const detail = page.getByRole("dialog", { name: /Chi tiết đơn ·/ });
      async function closeDetail() {
        await detail.getByRole("button", { name: "Đóng", exact: true }).click();
        await detail.waitFor({ state: "hidden" });
      }
      const copyLabel = "Sao chép thông tin người nhận";
      const expectedCopy = `${a.customerName}, ${a.phone}, ${a.shippingAddress}`;
      await card(a).getByRole("button", { name: copyLabel }).click();
      await page.waitForFunction(
        () => window.fixtureClipboardWrites.length === 1,
      );
      assert.equal(await page.getByRole("dialog").count(), 0);
      await card(a).locator(".card-main").click();
      await detail
        .locator("thead th")
        .filter({ hasText: "Giá nhập FIFO" })
        .waitFor();
      assert.equal(
        (
          await detail
            .getByRole("row")
            .last()
            .getByRole("cell")
            .nth(3)
            .innerText()
        ).trim(),
        "—",
      );
      await detail.getByRole("button", { name: copyLabel }).click();
      await page.waitForFunction(
        () => window.fixtureClipboardWrites.length === 2,
      );
      assert.deepEqual(
        await page.evaluate(() => window.fixtureClipboardWrites),
        [expectedCopy, expectedCopy],
      );
      await detail.getByRole("button", { name: "Sửa vận chuyển" }).click();
      const shippingForm = page.getByRole("dialog", {
        name: "Vận chuyển · " + code + " A",
      });
      const shippingFee = shippingForm.getByLabel("Phí vận chuyển (₫)");
      const payer = shippingForm.getByLabel("Bên trả phí");
      const cod = shippingForm.getByRole("status", {
        name: "Tiền thu hộ COD (tự tính)",
      });
      await shippingFee.fill("25");
      assert.equal(await cod.evaluate((output) => output.tagName), "OUTPUT");
      assert.match(await cod.innerText(), /^100\s*₫$/);
      await payer.selectOption("CUSTOMER");
      assert.match(await cod.innerText(), /^125\s*₫$/);
      const shippingEndpoint = "**/api/v1/orders/" + a.id + "/shipping";
      await page.route(
        shippingEndpoint,
        (route) => route.fulfill({ status: 409, json: { code: "CONFLICT" } }),
        { times: 1 },
      );
      const saveShipping = shippingForm.getByRole("button", {
        name: "Lưu thay đổi",
      });
      await saveShipping.click();
      const shippingError = shippingForm.locator('.toast[role="alert"]');
      await shippingError
        .getByRole("button", { name: "Đóng thông báo" })
        .click();
      await shippingError.waitFor({ state: "hidden" });
      assert.ok(await shippingForm.isVisible());
      const shippingSave = page.waitForResponse(
        (r) =>
          r.url().endsWith("/orders/" + a.id + "/shipping") &&
          r.request().method() === "PATCH",
      );
      await saveShipping.click();
      const shippingSaved = await shippingSave;
      assert.ok(shippingSaved.ok());
      const shippingBody = shippingSaved.request().postDataJSON();
      assert.equal(shippingBody.shippingFee, 25);
      assert.equal(shippingBody.shippingPayer, "CUSTOMER");
      assert.ok(!Object.hasOwn(shippingBody, "customerShippingFee"));
      assert.ok(!Object.hasOwn(shippingBody, "codAmount"));
      await detail.getByText(/^125\s*₫$/).waitFor();
      await detail.getByText("Khách hàng", { exact: true }).waitFor();
      await closeDetail();

      async function completeReturn(o) {
        await card(o)
          .getByRole("switch", { name: "Hoàn thành hoàn hàng" })
          .click();
        await detail.getByLabel("Phí vận chuyển hoàn thực tế (₫)").fill("20");
        const saved = transitionResponse(o);
        await detail
          .getByRole("button", { name: "Xác nhận hoàn hàng" })
          .click();
        assert.ok((await saved).ok());
        await detail
          .locator(".tag")
          .filter({ hasText: "Hoàn thành công" })
          .waitFor();
        await closeDetail();
        await statusCard(o, "RETURN_COMPLETED").waitFor();
        assert.equal(await card(o).getByRole("switch").count(), 0);
      }
      async function correctReturningOrder(o, to, status) {
        const original = await state(o);
        const body = await drop(o, to);
        assert.equal(body.expectedStatus, original.status);
        assert.equal(body.expectedUpdatedAt, original.updatedAt);
        assert.equal(body.confirmReturnCorrection, true);
        await statusCard(o, status).waitFor();
        const corrected = await state(o);
        if (status === "NEW") {
          assert.ok(
            corrected.newColumnSortOrder > (await state(b)).newColumnSortOrder,
          );
          assert.equal(corrected.shipping.shippedAt, null);
        }
        if (status === "WAITING")
          assert.equal(corrected.shipping.shippedAt, null);
      }
      async function correctFromDetail(o, statusLabel, status) {
        await card(o).locator(".card-main").click();
        const saved = transitionResponse(o);
        await detail
          .getByRole("button", { name: statusLabel, exact: true })
          .click();
        assert.ok((await saved).ok());
        assert.equal(await page.getByRole("dialog").count(), 1);
        await detail.locator(".tag").filter({ hasText: statusLabel }).waitFor();
        await closeDetail();
        await statusCard(o, status).waitFor();
      }

      await drop(a, "SHIPPING");
      await handoff(a);
      await drop(a, "RETURN");
      const filteredReturns = page.waitForResponse((response) => {
        const url = new URL(response.url());
        return (
          url.pathname === "/api/v1/orders" &&
          url.searchParams.get("returnTo") === yesterday &&
          url.searchParams.get("to") === today
        );
      });
      await returnDates.getByLabel("Đến ngày").fill(yesterday);
      const filtered = await filteredReturns;
      assert.ok(filtered.ok());
      const filteredOrders = await filtered.json();
      assert.ok(filteredOrders.some((order) => order.id === b.id));
      assert.ok(!filteredOrders.some((order) => order.id === a.id));
      await laneCard("RETURN", a).waitFor({ state: "detached" });
      await returnDates
        .getByRole("button", { name: "Tất cả thời gian" })
        .click();
      await laneCard("RETURN", a).waitFor();
      await correctReturningOrder(a, "SHIPPING", "WAITING");
      await handoff(a);
      await drop(a, "RETURN");
      await correctReturningOrder(a, "DELIVERED", "DELIVERED");
      assert.equal(await card(a).getByRole("switch").count(), 0);
      await card(a).locator(".card-main").click();
      await detail
        .locator("tbody td:nth-child(4)")
        .filter({ hasText: /^50\s*₫$/ })
        .waitFor();
      await closeDetail();
      const narrowDates = page.waitForResponse((r) => {
        const url = new URL(r.url());
        return (
          url.pathname === "/api/v1/orders" &&
          url.searchParams.get("to") === yesterday
        );
      });
      await deliveredDates.getByLabel("Đến ngày").fill(yesterday);
      assert.ok((await narrowDates).ok());
      await laneCard("NEW", b).waitFor();
      assert.equal(await laneCard("DELIVERED", a).count(), 0);
      await deliveredDates.getByLabel("Đến ngày").fill(today);
      await laneCard("DELIVERED", a).waitFor();
      const delivered = await state(a);
      const backToWaiting = await drop(a, "SHIPPING");
      assert.equal(backToWaiting.targetStatus, "WAITING");
      assert.equal(backToWaiting.expectedStatus, "DELIVERED");
      assert.equal(backToWaiting.expectedUpdatedAt, delivered.updatedAt);
      assert.equal(backToWaiting.confirmDeliveryCorrection, true);
      const waiting = await state(a);
      assert.equal(waiting.status, "WAITING");
      assert.equal(waiting.shipping.shippedAt, null);
      assert.equal(waiting.shipping.deliveredAt, null);
      await handoff(a);
      await drop(a, "RETURN");
      await correctFromDetail(a, "Đang vận chuyển", "IN_TRANSIT");
      await drop(a, "RETURN");
      await correctReturningOrder(a, "NEW", "NEW");

      await drop(a, "SHIPPING");
      await handoff(a);
      await drop(a, "RETURN");
      await completeReturn(a);
      await correctReturningOrder(a, "SHIPPING", "WAITING");
      await handoff(a);
      await drop(a, "RETURN");
      await completeReturn(a);
      await correctReturningOrder(a, "DELIVERED", "DELIVERED");
      await drop(a, "RETURN");
      await completeReturn(a);
      await correctFromDetail(a, "Đang vận chuyển", "IN_TRANSIT");
      await drop(a, "RETURN");
      await completeReturn(a);
      await correctReturningOrder(a, "NEW", "NEW");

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
      await page.setViewportSize({ width: 1440, height: 1100 });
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

      const variants = await post("/products", {
        name: "Mẫu thiếu hàng " + code,
        skus: [
          { color: "Đỏ", size: "S" },
          { color: "Xanh", size: "M" },
        ],
      });
      const shortageOrder = await post("/orders", {
        customerName: code + " shortage",
        phone: "000",
        shippingAddress: "Test",
        items: variants.skus.map(({ id, color }) => ({
          skuId: id,
          quantity: color === "Đỏ" ? 1 : 2,
          unitSalePrice: 100,
        })),
      });
      await page.setViewportSize({ width: 1440, height: 1100 });
      await openBoard();
      await filterBoard(code + " shortage");
      await drop(shortageOrder, "SHIPPING");
      const failedHandoff = transitionResponse(shortageOrder);
      await card(shortageOrder)
        .getByRole("switch", { name: "Bàn giao đơn cho vận chuyển" })
        .click();
      assert.equal((await failedHandoff).status(), 409);
      const toast = page.locator('.toast[role="alert"]');
      await toast.waitFor();
      const toastText = await toast.innerText();
      assert.match(toastText, /Đỏ - S · Thiếu 1 SP/);
      assert.match(toastText, /Xanh - M · Thiếu 2 SP/);
      assert.equal(await page.locator(".workspace .notice").count(), 0);
      assert.equal((await state(shortageOrder)).status, "WAITING");
      await toast.getByRole("button", { name: "Đóng thông báo" }).click();
      await toast.waitFor({ state: "hidden" });
      await card(shortageOrder).locator(".card-main").click();
      const shortageDetail = page.getByRole("dialog", {
        name: "Chi tiết đơn · " + code + " shortage",
      });
      const failedDetail = transitionResponse(shortageOrder);
      await shortageDetail
        .getByRole("button", { name: "Đang vận chuyển", exact: true })
        .click();
      assert.equal((await failedDetail).status(), 409);
      const detailToast = shortageDetail.locator('.toast[role="alert"]');
      await detailToast.waitFor();
      assert.match(await detailToast.innerText(), /Xanh - M · Thiếu 2 SP/);
      await shortageDetail
        .getByRole("button", { name: "Đóng", exact: true })
        .click();
      await detailToast.waitFor({ state: "hidden" });
      await toast.getByRole("button", { name: "Đóng thông báo" }).click();

      await filterBoard(a.customerName);
      await card(a).locator(".card-main").click();
      const cancelled = page.waitForResponse((r) =>
        r.url().endsWith(`/orders/${a.id}/cancel`),
      );
      await detail
        .getByRole("button", { name: "Hủy đơn", exact: true })
        .click();
      assert.ok((await cancelled).ok());
      await page.getByRole("dialog").waitFor({ state: "hidden" });
      await page
        .getByRole("navigation", { name: "Điều hướng chính" })
        .getByRole("button", { name: "Đơn đã hủy", exact: true })
        .click();
      assert.equal(await page.locator('input[type="date"]').count(), 0);
      const searchedCancelled = page.waitForResponse((response) => {
        const url = new URL(response.url());
        return (
          url.pathname === "/api/v1/cancelled-orders" &&
          url.searchParams.get("q") === a.customerName
        );
      });
      await page.getByLabel("Tìm đơn hàng").fill(a.customerName);
      const cancelledList = await searchedCancelled;
      const cancelledParams = new URL(cancelledList.url()).searchParams;
      assert.ok(cancelledList.ok());
      assert.equal(
        cancelledParams.has("from") || cancelledParams.has("to"),
        false,
      );
      const row = page.getByRole("row").filter({ hasText: a.customerName });
      await row.waitFor();
    } finally {
      await browser.close();
    }
  },
);
