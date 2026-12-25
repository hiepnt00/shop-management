import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import test from "node:test";
import { chromium } from "playwright-core";

const baseURL = process.env.SHOP_BROWSER_TEST_URL;

test(
  "tables request one server page and search across the fields supported by each screen",
  { skip: !baseURL },
  async () => {
    assert.ok(["localhost", "127.0.0.1"].includes(new URL(baseURL).hostname));
    const browser = await chromium.launch({
      channel: process.env.CHROME_PATH ? undefined : "chrome",
      executablePath: process.env.CHROME_PATH,
      headless: true,
    });
    try {
      const page = await browser.newPage({ baseURL });
      const headers = { "X-Requested-With": "XMLHttpRequest" };
      async function post(path, data) {
        const response = await page.request.post("/api/v1" + path, {
          headers,
          data,
        });
        assert.ok(response.ok(), `${path} returned ${response.status()}`);
        return response.json();
      }
      await post("/auth/login", {
        username: process.env.INITIAL_ADMIN_USERNAME,
        password: process.env.INITIAL_ADMIN_PASSWORD,
      });
      const marker = randomUUID().slice(0, 12);
      const collection = "Bộ sưu tập " + marker;
      const color = "Màu riêng " + marker;
      const productName = (index) => `Mẫu phân trang ${marker} ${index}`;
      let anchor;
      for (let index = 0; index < 21; index++) {
        const product = await post("/products", {
          code: `PAGE-${marker}-${String(index).padStart(2, "0")}`,
          name: productName(index),
          category: collection,
          skus: [{ color: index === 20 ? color : "Trắng", size: "M" }],
        });
        if (index === 20) anchor = product;
      }
      const supplierName = "Nhà cung cấp " + marker;
      await post("/purchase-receipts", {
        supplierName,
        lines: [{ skuId: anchor.skus[0].id, orderedQuantity: 2, unitCost: 80 }],
      });
      const expenseDate = new Intl.DateTimeFormat("sv-SE", {
        timeZone: "Asia/Ho_Chi_Minh",
        year: "numeric",
        month: "2-digit",
        day: "2-digit",
      }).format(Date.now());
      const description = "Khoản chi " + marker;
      await post("/expenses", { expenseDate, amount: 313, description });
      const campaignName = "Chiến dịch " + marker;
      const adName = "Quảng cáo riêng " + marker;
      await post("/advertising-expenses", {
        expenseDate,
        amount: 313,
        campaignName,
        adName,
      });

      await page.goto("/");
      const sidebar = page.getByRole("navigation", {
        name: "Điều hướng chính",
      });
      async function open(name) {
        await sidebar.getByRole("button", { name, exact: true }).click();
        await page
          .getByRole("heading", { name, level: 1, exact: true })
          .waitFor();
      }
      const pager = page.getByRole("navigation", { name: "Phân trang" });
      const bodyRows = page.locator("table tbody tr");
      function pageResponse(endpoint, keyword, number, size) {
        return page.waitForResponse((response) => {
          const url = new URL(response.url());
          return (
            url.pathname === "/api/v1" + endpoint &&
            url.searchParams.get("q") === keyword &&
            url.searchParams.get("page") === String(number) &&
            (size === undefined ||
              (url.searchParams.get("pageSize") ??
                url.searchParams.get("limit")) === String(size))
          );
        });
      }
      async function search(endpoint, label, keyword) {
        const matched = pageResponse(endpoint, keyword, 1);
        await page.getByRole("searchbox", { name: label }).fill(keyword);
        const response = await matched;
        assert.ok(response.ok());
        return response.json();
      }

      await open("Sản phẩm");
      const first = await search("/products", "Tìm sản phẩm", collection);
      assert.equal(first.total, 21);
      assert.equal(first.items.length, 20);
      const size = pager.getByRole("combobox", { name: "Số dòng mỗi trang" });
      assert.equal(await size.inputValue(), "20");
      await pager
        .getByText("Trang 1 / 2 · 21 kết quả", { exact: true })
        .waitFor();
      assert.equal(await bodyRows.count(), 20);
      const desktopButtons = [
        pager.getByText("Trang 1 / 2 · 21 kết quả", { exact: true }),
        size,
        pager.getByRole("button", { name: "Trước" }),
        pager.getByRole("button", { name: "Sau" }),
      ];
      const desktopBounds = await Promise.all(
        desktopButtons.map((control) => control.boundingBox()),
      );
      const centers = desktopBounds.map(({ y, height }) => y + height / 2);
      assert.ok(Math.max(...centers) - Math.min(...centers) <= 2);
      assert.ok(desktopBounds.slice(2).every(({ height }) => height <= 33));
      const next = pageResponse("/products", collection, 2);
      await pager.getByRole("button", { name: "Sau" }).click();
      const second = await (await next).json();
      assert.equal(second.items.length, 1);
      assert.equal(second.items[0].name, productName(20));
      await pager
        .getByText("Trang 2 / 2 · 21 kết quả", { exact: true })
        .waitFor();
      assert.equal(await bodyRows.count(), 1);
      assert.equal(
        await pager.getByRole("button", { name: "Sau" }).isDisabled(),
        true,
      );
      const resized = pageResponse("/products", collection, 1, 10);
      await size.selectOption("10");
      assert.equal((await (await resized).json()).items.length, 10);
      await pager
        .getByText("Trang 1 / 3 · 21 kết quả", { exact: true })
        .waitFor();
      assert.equal(await bodyRows.count(), 10);
      const viewport = page.viewportSize();
      await page.setViewportSize({ width: 320, height: 568 });
      for (const control of [
        size,
        pager.getByRole("button", { name: "Trước" }),
        pager.getByRole("button", { name: "Sau" }),
      ]) {
        const { x, width } = await control.boundingBox();
        assert.ok(x >= 0 && x + width <= 321);
      }
      await page.setViewportSize(viewport);
      const byVariant = await search("/products", "Tìm sản phẩm", color);
      assert.equal(byVariant.total, 1);
      assert.equal(byVariant.page, 1);
      assert.equal(byVariant.pageSize, 10);
      await bodyRows.filter({ hasText: productName(20) }).waitFor();

      await open("Nhập hàng");
      assert.equal(
        (await search("/purchase-receipts", "Tìm phiếu nhập", color)).total,
        1,
      );
      await bodyRows.filter({ hasText: supplierName }).waitFor();
      assert.equal(
        (await search("/purchase-receipts", "Tìm phiếu nhập", supplierName))
          .total,
        1,
      );
      await open("Tồn kho");
      assert.equal(
        (await search("/inventory/summary", "Tìm tồn kho", productName(20)))
          .total,
        1,
      );
      await bodyRows.filter({ hasText: color }).waitFor();
      await open("Chi phí phát sinh");
      assert.equal(
        (await search("/expenses", "Tìm chi phí phát sinh", description)).total,
        1,
      );
      await bodyRows.filter({ hasText: description }).waitFor();
      await open("BC ADS");
      assert.equal(
        (await search("/advertising-expenses", "Tìm chi phí quảng cáo", adName))
          .total,
        1,
      );
      await bodyRows.filter({ hasText: campaignName }).waitFor();
    } finally {
      await browser.close();
    }
  },
);
