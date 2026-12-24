import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import test from "node:test";
import { chromium } from "playwright-core";

const baseURL = process.env.SHOP_BROWSER_TEST_URL;
const themes = ["green", "dark", "blue", "amber"];
const labels = {
  green: "Xanh lá",
  dark: "Tối",
  blue: "Xanh dương",
  amber: "Vàng nâu",
};

function luminance(rgb) {
  const channels = rgb.map((channel) => channel / 255);
  const [r, g, b] = channels.map((channel) =>
    channel <= 0.04045 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4,
  );
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

async function checkContrast(
  locator,
  description,
  { property = "color", min = 4.5 } = {},
) {
  const { foreground, background } = await locator.evaluate(
    (target, property) => {
      const canvas = document.createElement("canvas");
      canvas.width = canvas.height = 1;
      const context = canvas.getContext("2d");
      const draw = (color) => {
        context.fillStyle = color;
        context.fillRect(0, 0, 1, 1);
      };
      const pixel = () =>
        [...context.getImageData(0, 0, 1, 1).data].slice(0, 3);
      const layers = [];
      for (let node = target; node; node = node.parentElement) {
        layers.unshift(getComputedStyle(node).backgroundColor);
      }
      draw("#fff");
      layers.forEach(draw);
      const background = pixel();
      draw(getComputedStyle(target).getPropertyValue(property));
      return { background, foreground: pixel() };
    },
    property,
  );
  const [low, high] = [luminance(foreground), luminance(background)].sort(
    (a, b) => a - b,
  );
  const ratio = (high + 0.05) / (low + 0.05);
  assert.ok(
    ratio >= min,
    `${description} at ${ratio.toFixed(2)}:1, expected ${min}:1`,
  );
}

test(
  "all themes persist, style every view, and retain contrast and mobile controls",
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
      page.on("pageerror", (error) => errors.push(error.message));
      const picker = page.getByRole("button", { name: /^Giao diện hiện tại:/ });
      const themeOptions = page.getByRole("group", { name: "Chọn giao diện" });
      const currentTheme = () =>
        picker.locator(".theme-swatch").getAttribute("data-swatch");
      async function pickTheme(theme) {
        await picker.click();
        await themeOptions
          .getByRole("button", { name: labels[theme], exact: true })
          .click();
      }
      const nav = page.getByRole("navigation", { name: "Điều hướng chính" });
      const heading = (name) =>
        page.getByRole("heading", { name, exact: true, level: 1 });
      const login = () => heading("Đăng nhập");
      const sheet = page.locator("dialog.sheet[open]");
      const html = page.locator("html");
      const token = (name) =>
        html.evaluate(
          (el, name) => getComputedStyle(el).getPropertyValue(name).trim(),
          name,
        );

      async function open(section) {
        const menu = page.getByRole("button", { name: "Mở trình đơn" });
        if (await menu.isVisible()) await menu.click();
        await nav.getByRole("button", { name: section, exact: true }).click();
        await heading(
          section === "Dashboard" ? "Tổng quan cửa hàng" : section,
        ).waitFor();
      }

      async function searchList(label, endpoint, keyword) {
        const matched = page.waitForResponse((response) => {
          const url = new URL(response.url());
          return (
            url.pathname === `/api/v1/${endpoint}` &&
            url.searchParams.get("q") === keyword
          );
        });
        await page.getByRole("searchbox", { name: label }).fill(keyword);
        assert.ok((await matched).ok());
      }

      async function closeSheet() {
        await sheet.getByRole("button", { name: "Đóng", exact: true }).click();
        await sheet.waitFor({ state: "hidden" });
      }

      const headers = { "X-Requested-With": "XMLHttpRequest" };
      async function post(path, data) {
        const response = await page.request.post("/api/v1" + path, {
          headers,
          data,
        });
        assert.ok(response.ok(), path + " " + response.status());
        return response.json();
      }

      await page.goto("/");
      await login().waitFor();
      await page.evaluate(() => localStorage.setItem("shop-theme", "unknown"));
      await page.reload();
      await login().waitFor();
      assert.equal(await currentTheme(), "green");
      await picker.click();
      const swatches = new Set();
      for (const theme of themes) {
        const option = themeOptions.getByRole("button", {
          name: labels[theme],
          exact: true,
        });
        const swatch = option.locator(".theme-swatch");
        assert.equal(await swatch.getAttribute("data-swatch"), theme);
        swatches.add(
          await swatch.evaluate((el) => getComputedStyle(el).backgroundImage),
        );
      }
      assert.equal(swatches.size, 4);
      assert.ok(!swatches.has("none"));
      await page.keyboard.press("Escape");
      await themeOptions.waitFor({ state: "hidden" });
      await pickTheme("dark");
      await checkContrast(login(), "dark login heading");
      await checkContrast(
        page.getByRole("button", { name: "Đăng nhập" }),
        "dark login button",
      );
      await page
        .getByLabel("Tên đăng nhập")
        .fill(process.env.INITIAL_ADMIN_USERNAME);
      await page
        .locator('input[type="password"]')
        .fill(process.env.INITIAL_ADMIN_PASSWORD);
      await page
        .getByRole("button", { name: "Đăng nhập", exact: true })
        .click();
      await heading("Tổng quan cửa hàng").waitFor();
      assert.equal(await html.getAttribute("data-theme"), "dark");

      const fixture = "THEME-" + randomUUID();
      const product = await post("/products", {
        name: fixture,
        skus: [{ color: "Xanh", size: "M" }],
      });
      const skuId = product.skus[0].id;
      const uploaded = await page.request.post(
        "/api/v1/skus/" + skuId + "/images",
        {
          headers,
          multipart: {
            position: "1",
            file: {
              name: "sample.png",
              mimeType: "image/png",
              buffer: Buffer.from(
                "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAIAAACQd1PeAAAADElEQVR4nGOoFg8AAAHzAOOk+rx6AAAAAElFTkSuQmCC",
                "base64",
              ),
            },
          },
        },
      );
      assert.equal(uploaded.status(), 201);
      await post("/purchase-receipts", {
        supplierName: fixture,
        lines: [
          { skuId, orderedQuantity: 1, receivedQuantity: 0, unitCost: 25 },
        ],
      });
      await post("/orders", {
        customerName: fixture,
        phone: "000",
        shippingAddress: "Địa chỉ kiểm thử",
        items: [{ skuId, quantity: 1, unitSalePrice: 100 }],
      });
      await post("/expenses", {
        expenseDate: new Date().toISOString().slice(0, 10),
        amount: 12500,
        description: fixture,
      });

      const backgrounds = new Set();
      const accents = new Set();
      for (const theme of themes) {
        await pickTheme(theme);
        assert.equal(await html.getAttribute("data-theme"), theme);
        assert.equal(
          await html.evaluate((el) => getComputedStyle(el).colorScheme),
          theme === "dark" ? "dark" : "light",
        );
        assert.equal(
          await page
            .locator('meta[name="theme-color"]')
            .getAttribute("content"),
          await token("--sidebar"),
        );
        backgrounds.add(await token("--canvas"));
        accents.add(await token("--accent"));
        await checkContrast(picker, theme + " theme selector");

        await open("Dashboard");
        await checkContrast(
          heading("Tổng quan cửa hàng"),
          theme + " page heading",
        );
        const activeLink = nav.getByRole("button", { name: "Dashboard" });
        await checkContrast(activeLink, theme + " active sidebar link");
        await page.keyboard.press("Tab");
        await activeLink.focus();
        assert.ok(
          await activeLink.evaluate(
            (el) =>
              el.matches(":focus-visible") &&
              parseFloat(getComputedStyle(el).outlineOffset) < 0,
          ),
        );
        await checkContrast(activeLink, theme + " active sidebar focus ring", {
          property: "outline-color",
          min: 3,
        });
        await checkContrast(
          nav.getByRole("button", { name: "Đơn hàng", exact: true }),
          theme + " sidebar link",
        );
        await checkContrast(
          page.locator(".metrics strong").first(),
          theme + " metric",
        );
        await checkContrast(
          page.locator("svg.trend polyline").last(),
          theme + " chart stroke",
          { property: "stroke", min: 3 },
        );

        await open("Đơn hàng");
        await searchList("Tìm đơn hàng", "orders", fixture);
        const cards = page.locator(".order-card");
        await cards.nth(1).waitFor({ state: "detached" });
        const card = cards.filter({ hasText: fixture });
        await checkContrast(
          card.locator(".card-main strong"),
          theme + " order card",
        );
        await checkContrast(card.getByRole("switch"), theme + " order status");
        await card.locator(".card-main").click();
        await sheet
          .getByRole("heading", { name: "Chi tiết đơn", exact: true })
          .waitFor();
        await checkContrast(
          sheet.locator("thead th").filter({ hasText: "Sản phẩm" }),
          theme + " modal table heading",
        );
        await sheet.locator("button.product-thumbnail").click();
        const lightbox = page.locator("dialog.image-lightbox[open]");
        const closeImage = lightbox.getByRole("button", { name: "Đóng ảnh" });
        await checkContrast(closeImage, theme + " enlarged-image close button");
        assert.ok(
          await lightbox.evaluate(
            (el) =>
              getComputedStyle(el).backgroundColor ===
              getComputedStyle(document.querySelector(".shell aside"))
                .backgroundColor,
          ),
        );
        await closeImage.click();
        await closeSheet();

        await open("Sản phẩm");
        await searchList("Tìm sản phẩm", "products", fixture);
        const row = page.getByRole("row").filter({ hasText: fixture });
        await checkContrast(row.locator("b"), theme + " table row");
        await row.getByRole("button", { name: "Chỉnh sửa" }).click();
        await checkContrast(
          sheet.getByLabel("Tên sản phẩm"),
          theme + " form input",
        );
        await checkContrast(
          sheet.getByRole("button", { name: "Lưu thay đổi" }),
          theme + " modal Save button",
        );
        await checkContrast(
          sheet.getByRole("button", { name: "Xóa sản phẩm" }),
          theme + " destructive button",
        );
        await closeSheet();

        for (const section of [
          "Nhập hàng",
          "Tồn kho",
          "Vận chuyển COD",
          "Đơn đã hủy",
          "BC ADS",
          "Mẫu tin nhắn",
          "Chi phí phát sinh",
        ]) {
          await open(section);
          await checkContrast(heading(section), theme + " " + section);
        }
        await searchList("Tìm chi phí phát sinh", "expenses", fixture);
        await checkContrast(
          page
            .getByRole("row")
            .filter({ hasText: fixture })
            .locator("td")
            .first(),
          theme + " expense table",
        );
      }
      assert.equal(backgrounds.size, 4);
      assert.equal(accents.size, 4);

      const sidebar = page.locator("#shop-sidebar");
      const expandedWidth = (await sidebar.boundingBox()).width;
      await page.getByRole("button", { name: "Thu gọn thanh bên" }).click();
      assert.ok((await sidebar.boundingBox()).width < expandedWidth / 2);
      await open("Đơn hàng");
      await page.reload();
      await heading("Tổng quan cửa hàng").waitFor();
      assert.equal(await currentTheme(), "amber");
      await page.getByRole("button", { name: "Mở rộng thanh bên" }).click();
      assert.equal((await sidebar.boundingBox()).width, expandedWidth);
      await page.setViewportSize({ width: 320, height: 568 });
      await nav.waitFor({ state: "hidden" });
      await page.getByRole("button", { name: "Mở trình đơn" }).focus();
      await page.keyboard.press("Tab");
      assert.ok(await picker.evaluate((el) => document.activeElement === el));
      for (const theme of themes) {
        await pickTheme(theme);
        const bounds = await picker.boundingBox();
        assert.ok(bounds.x > 160 && bounds.x + bounds.width <= 320);
        await open("Sản phẩm");
        await page.getByRole("button", { name: "Thêm sản phẩm" }).click();
        const save = sheet.getByRole("button", { name: "Lưu thay đổi" });
        const button = await save.boundingBox();
        assert.ok(button.y >= 0 && button.y + button.height <= 568);
        await closeSheet();
      }

      await open("Chi phí phát sinh");
      await searchList("Tìm chi phí phát sinh", "expenses", fixture);
      const expenseRow = page.getByRole("row").filter({ hasText: fixture });
      await expenseRow
        .getByRole("button", { name: "Xóa", exact: true })
        .click();
      const confirm = page.getByRole("dialog", { name: "Xóa khoản chi" });
      const confirmBounds = await confirm.boundingBox();
      assert.ok(confirmBounds.height < 300 && confirmBounds.width <= 320);
      assert.ok(confirmBounds.y > 90 && confirmBounds.x >= 0);
      await confirm.getByRole("button", { name: "Xóa khoản chi" }).click();
      await confirm.waitFor({ state: "hidden" });
      await expenseRow.waitFor({ state: "hidden" });
      const toast = page.locator('.toast[role="status"]');
      await toast.waitFor();
      const placement = await toast.evaluate((el) => {
        const css = getComputedStyle(el);
        const bounds = el.getBoundingClientRect();
        return {
          top: parseInt(css.top, 10),
          center: bounds.x + bounds.width / 2,
          animation: css.animationName,
        };
      });
      assert.equal(placement.top, 12);
      assert.ok(Math.abs(placement.center - 160) < 2);
      assert.equal(placement.animation, "toast-enter");
      const started = performance.now();
      await toast.waitFor({ state: "hidden", timeout: 7000 });
      assert.ok(performance.now() - started >= 4500);
      await page.getByRole("button", { name: "Mở trình đơn" }).click();
      await page.getByRole("button", { name: "Đăng xuất" }).click();
      await login().waitFor();
      assert.equal(await currentTheme(), "amber");
      assert.deepEqual(errors, []);
    } finally {
      await browser.close();
    }
  },
);
