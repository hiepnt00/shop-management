import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import test from "node:test";
import { chromium } from "playwright-core";

const baseURL = process.env.SHOP_BROWSER_TEST_URL;
test(
  "operator logs in, visits all modules and saves an expense through Nginx",
  { skip: !baseURL },
  async () => {
    assert.ok(["localhost", "127.0.0.1"].includes(new URL(baseURL).hostname));
    const browser = await chromium.launch({
      executablePath: process.env.CHROME_PATH,
      channel: process.env.CHROME_PATH ? undefined : "chrome",
      headless: true,
    });
    try {
      const page = await browser.newPage({
        baseURL,
        viewport: { width: 1440, height: 900 },
      });
      const errors = [];
      page.on("pageerror", (e) => errors.push(e.message));
      await page.goto("/");
      const signIn = page.getByRole("button", {
        name: "Đăng nhập",
        exact: true,
      });
      await signIn.click();
      await page.getByText("Nhập tên đăng nhập.", { exact: true }).waitFor();
      assert.equal(
        await page.getByLabel("Tên đăng nhập").getAttribute("aria-invalid"),
        "true",
      );
      await page
        .getByLabel("Tên đăng nhập")
        .fill(process.env.INITIAL_ADMIN_USERNAME);
      await page
        .locator("input[type=password]")
        .fill(process.env.INITIAL_ADMIN_PASSWORD);
      await signIn.click();
      await page.getByRole("heading", { name: "Tổng quan cửa hàng" }).waitFor();
      const nav = page.getByRole("navigation");
      for (const section of [
        "Đơn hàng",
        "Đơn đã hủy",
        "Sản phẩm",
        "Nhập hàng",
        "Tồn kho",
        "Vận chuyển COD",
        "BC ADS",
        "Mẫu tin nhắn",
        "Chi phí phát sinh",
      ]) {
        await nav.getByRole("button", { name: section, exact: true }).click();
        await page
          .getByRole("heading", { name: section, exact: true, level: 1 })
          .waitFor();
        await page.waitForLoadState("networkidle");
      }
      const description = "Browser fixture " + randomUUID();
      await page.getByRole("button", { name: "Thêm chi phí" }).click();
      const amount = page.getByLabel("Số tiền (₫)");
      const expenseSave = page.getByRole("button", { name: "Lưu thay đổi" });
      await amount.fill("-1");
      await expenseSave.click();
      assert.equal(await amount.getAttribute("aria-invalid"), "true");
      assert.equal(
        await page.getByLabel("Diễn giải").getAttribute("aria-invalid"),
        "true",
      );
      await page.waitForFunction(() =>
        document.activeElement?.matches('[aria-invalid="true"]'),
      );
      await page.getByLabel("Diễn giải").fill(description);
      await amount.fill("12500");
      const expenseResponse = page.waitForResponse(
        (response) =>
          response.url().endsWith("/api/v1/expenses") &&
          response.request().method() === "POST",
      );
      await expenseSave.click();
      assert.equal((await expenseResponse).status(), 201);
      await page
        .getByRole("dialog", { name: "Thêm chi phí phát sinh" })
        .waitFor({ state: "hidden" });
      await page
        .getByRole("searchbox", { name: "Tìm chi phí phát sinh" })
        .fill(description);
      await page.getByText(description, { exact: true }).waitFor();
      await page.reload();
      await nav.getByRole("button", { name: "Chi phí phát sinh" }).click();
      await page
        .getByRole("searchbox", { name: "Tìm chi phí phát sinh" })
        .fill(description);
      const row = page.getByRole("row").filter({ hasText: description });
      await row.waitFor();
      assert.match(await row.innerText(), /12.500/);
      await row.getByRole("button", { name: "Xóa" }).click();
      await page
        .getByRole("dialog", { name: "Xóa khoản chi" })
        .getByRole("button", { name: "Xóa khoản chi" })
        .click();
      await row.waitFor({ state: "detached" });
      await page.getByRole("button", { name: "Đăng xuất" }).click();
      await page.getByRole("heading", { name: "Đăng nhập" }).waitFor();
      assert.deepEqual(errors, []);
    } finally {
      await browser.close();
    }
  },
);
