import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import test from "node:test";
import { chromium } from "playwright-core";

const baseURL = process.env.SHOP_BROWSER_TEST_URL;

test(
  "receipt uses one quantity, confirms in full and reverses through a common dialog",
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
        viewport: { width: 1280, height: 800 },
      });
      const headers = { "X-Requested-With": "XMLHttpRequest" };
      const post = async (path, data) => {
        const response = await page.request.post("/api/v1" + path, {
          headers,
          data,
        });
        assert.ok(response.ok(), path + " " + response.status());
        return response.json();
      };
      await post("/auth/login", {
        username: process.env.INITIAL_ADMIN_USERNAME,
        password: process.env.INITIAL_ADMIN_PASSWORD,
      });
      const name = "RECEIPT-" + randomUUID();
      const product = await post("/products", {
        name,
        skus: [{ color: "Đỏ", size: "S" }],
      });
      const skuId = product.skus[0].id;
      const order = await post("/orders", {
        customerName: name,
        phone: "000",
        shippingAddress: "Địa chỉ kiểm thử",
        items: [{ skuId, quantity: 2, unitSalePrice: 1800 }],
      });
      const readOrder = async () =>
        (await page.request.get("/api/v1/orders/" + order.id)).json();
      assert.equal((await readOrder()).items[0].shortageQuantity, 2);

      await page.goto("/");
      await page
        .getByRole("navigation")
        .getByRole("button", { name: "Nhập hàng" })
        .click();
      await page.getByRole("button", { name: "Tạo phiếu nhập" }).click();
      const form = page.getByRole("dialog", { name: "Tạo phiếu nhập" });
      await form.getByRole("button", { name: "Lưu thay đổi" }).click();
      assert.equal(
        await form.getByLabel("Nhà cung cấp").getAttribute("aria-invalid"),
        "true",
      );
      assert.equal(
        await form.getByRole("combobox").getAttribute("aria-invalid"),
        "true",
      );
      await form.getByLabel("Nhà cung cấp").fill(name);
      await form
        .getByRole("combobox")
        .selectOption({ label: name + " - Đỏ - S" });
      await form.getByLabel("Số lượng", { exact: true }).fill("3");
      assert.equal(
        await form.getByLabel("Thực nhận", { exact: true }).count(),
        0,
      );
      await form.getByLabel("Giá nhập (₫)").fill("1200");
      const created = page.waitForResponse(
        (response) =>
          response.url().endsWith("/purchase-receipts") &&
          response.request().method() === "POST",
      );
      await form.getByRole("button", { name: "Lưu thay đổi" }).click();
      const receiptResponse = await created;
      assert.equal(receiptResponse.status(), 201);
      const receipt = await receiptResponse.json();
      await page.getByRole("searchbox", { name: "Tìm phiếu nhập" }).fill(name);
      const row = page.getByRole("row").filter({ hasText: name });
      await row.waitFor();
      assert.equal(await row.locator("td").first().innerText(), name);
      assert.ok(!(await row.innerText()).includes(receipt.receiptCode));
      assert.equal(await row.locator("td").nth(2).innerText(), "3");
      assert.match(await row.locator("td").nth(3).innerText(), /3\.600/);
      await row.getByRole("button", { name, exact: true }).click();
      const detail = page.getByRole("dialog", { name: "Phiếu nhập · " + name });
      await detail.getByLabel("Nhà cung cấp").waitFor();
      await detail.getByRole("button", { name: "Đóng", exact: true }).click();

      await row.getByRole("button", { name: "Xác nhận nhận hàng" }).click();
      await page
        .getByRole("dialog", { name: "Xác nhận nhận hàng" })
        .getByRole("button", { name: "Xác nhận nhận đủ hàng" })
        .click();
      await row.getByText("Đã nhận", { exact: true }).waitFor();
      assert.equal((await readOrder()).items[0].allocatedQuantity, 2);
      const getReceipt = async () =>
        (
          await page.request.get("/api/v1/purchase-receipts/" + receipt.id)
        ).json();
      assert.equal((await getReceipt()).lines[0].receivedQuantity, 3);

      await row.getByRole("button", { name: "Hoàn tác nhận hàng" }).click();
      const undo = page.getByRole("dialog", {
        name: "Chuyển phiếu về Chưa nhận",
      });
      await undo.getByRole("button", { name: "Quay lại" }).click();
      await undo.waitFor({ state: "hidden" });
      assert.equal((await getReceipt()).status, "RECEIVED");
      await row.getByRole("button", { name: "Hoàn tác nhận hàng" }).click();
      await undo.getByRole("button", { name: "Đưa về Chưa nhận" }).click();
      await row.getByText("Chưa nhận", { exact: true }).waitFor();
      assert.equal((await getReceipt()).lines[0].receivedQuantity, 0);
      assert.equal((await readOrder()).items[0].shortageQuantity, 2);
    } finally {
      await browser.close();
    }
  },
);
