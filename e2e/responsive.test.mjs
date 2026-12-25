import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import test from "node:test";
import { chromium } from "playwright-core";

const baseURL = process.env.SHOP_BROWSER_TEST_URL;

async function navigate(page, name) {
  const menu = page.getByRole("button", { name: "Mở trình đơn" });
  if (await menu.isVisible()) await menu.click();
  await page
    .getByRole("navigation")
    .getByRole("button", { name, exact: true })
    .click();
}

async function checkBounds(dialog) {
  const metrics = await dialog.evaluate((el) => {
    const rect = el.getBoundingClientRect();
    const fields = [
      ...el.querySelectorAll(
        "input:not([type=file]), select, textarea, button",
      ),
    ];
    const outside = fields
      .filter((field) => {
        const r = field.getBoundingClientRect();
        return r.width && (r.left < rect.left - 1 || r.right > rect.right + 1);
      })
      .map(
        (field) =>
          field.getAttribute("aria-label") ||
          field.closest("label")?.textContent?.trim().slice(0, 30) ||
          field.tagName,
      );
    return {
      width: rect.width,
      viewport: innerWidth,
      outside,
      overflow: el.scrollWidth - el.clientWidth,
    };
  });
  assert.ok(metrics.width <= metrics.viewport + 1);
  assert.ok(
    metrics.overflow <= 1,
    "Dialog overflows by " + metrics.overflow + "px",
  );
  assert.deepEqual(metrics.outside, []);
}

async function checkSave(dialog) {
  await checkBounds(dialog);
  const save = dialog.getByRole("button", { name: "Lưu thay đổi" });
  const reachable = await save.evaluate((button) => {
    const r = button.getBoundingClientRect();
    return (
      r.top >= 0 &&
      r.bottom <= innerHeight + 1 &&
      button.contains(
        document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2),
      )
    );
  });
  assert.ok(
    reachable,
    "Save must be visible and unobstructed before automatic scrolling",
  );
}

test(
  "responsive drawers keep fields inside and Save reachable on short and narrow screens",
  { skip: !baseURL },
  async () => {
    assert.ok(["localhost", "127.0.0.1"].includes(new URL(baseURL).hostname));
    const browser = await chromium.launch({
      executablePath: process.env.CHROME_PATH,
      channel: process.env.CHROME_PATH ? undefined : "chrome",
      headless: true,
    });
    try {
      const page = await browser.newPage({ baseURL, hasTouch: true });
      await page.goto("/");
      await page
        .getByLabel("Tên đăng nhập")
        .fill(process.env.INITIAL_ADMIN_USERNAME);
      await page
        .locator("input[type=password]")
        .fill(process.env.INITIAL_ADMIN_PASSWORD);
      await page
        .getByRole("button", { name: "Đăng nhập", exact: true })
        .click();
      await page.getByRole("heading", { name: "Tổng quan cửa hàng" }).waitFor();
      const code = "LAYOUT-" + randomUUID();
      const productName = code + " " + "W".repeat(60);
      const dialog = page.locator("dialog.sheet[open]");
      const lightbox = page.locator("dialog.image-lightbox[open]");
      const close = () =>
        dialog.getByRole("button", { name: "Đóng", exact: true }).click();
      const variantRows = dialog.locator(".variant-editor");
      const sample = {
        name: "sample.png",
        mimeType: "image/png",
        buffer: Buffer.from(
          "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAIAAACQd1PeAAAADElEQVR4nGOoFg8AAAHzAOOk+rx6AAAAAElFTkSuQmCC",
          "base64",
        ),
      };
      let fixtureOrder, fixtureProduct, orderImage, coverImage;
      for (const [width, height] of [
        [320, 568],
        [667, 375],
        [820, 720],
        [1440, 900],
      ]) {
        await page.setViewportSize({ width, height });
        await navigate(page, "Sản phẩm");
        await page.getByRole("button", { name: "Thêm sản phẩm" }).click();
        await dialog.getByRole("button", { name: "Thêm biến thể" }).click();
        await checkSave(dialog);
        const box = await dialog.boundingBox();
        assert.ok(Math.abs(box.x + box.width / 2 - width / 2) <= 1);
        assert.ok(Math.abs(box.y + box.height / 2 - height / 2) <= 1);
        await page.mouse.click(2, 2);
        await dialog.waitFor({ state: "hidden" });
        if (width === 320) {
          await page.getByRole("button", { name: "Thêm sản phẩm" }).click();
          await dialog.getByRole("button", { name: "Thêm biến thể" }).click();
          await dialog.getByRole("button", { name: "Lưu thay đổi" }).click();
          await dialog
            .getByText("Nhập tên sản phẩm.", { exact: true })
            .waitFor();
          assert.equal(
            await dialog
              .getByLabel("Tên sản phẩm")
              .getAttribute("aria-invalid"),
            "true",
          );
          assert.equal(
            await dialog.getByLabel("Mã sản phẩm", { exact: true }).count(),
            0,
          );
          assert.equal(
            await dialog.getByLabel("Mã SKU", { exact: true }).count(),
            0,
          );
          await dialog.getByLabel("Tên sản phẩm").fill(productName);
          for (const [i, color] of ["Xanh", "Đỏ"].entries()) {
            await dialog.getByLabel("Màu", { exact: true }).nth(i).fill(color);
            await dialog.getByLabel("Kích cỡ").nth(i).fill("M");
            await dialog.getByLabel("Giá bán (₫)").nth(i).fill("12345");
          }
          await variantRows
            .first()
            .getByLabel("Tải ảnh vào ô 2")
            .setInputFiles(sample);
          await variantRows
            .first()
            .getByLabel("Xem ảnh lớn · Xanh - M · Ảnh 1")
            .waitFor();
          await variantRows
            .first()
            .getByLabel("Tải ảnh vào ô 2")
            .waitFor({ state: "attached" });
          await variantRows
            .nth(1)
            .getByLabel("Thêm nhiều ảnh")
            .setInputFiles(sample);
          const draft = variantRows
            .first()
            .locator(".slot-photo .product-thumbnail");
          await draft.locator("img[src^='blob:']").waitFor();
          await draft.tap();
          await lightbox.waitFor();
          assert.match(
            await lightbox.locator("img").getAttribute("src"),
            /^blob:/,
          );
          await lightbox.getByRole("button", { name: "Đóng ảnh" }).click();
          const saved = page.waitForResponse(
            (r) =>
              r.url().endsWith("/api/v1/products") &&
              r.request().method() === "POST",
          );
          await dialog.getByRole("button", { name: "Lưu thay đổi" }).click();
          const response = await saved;
          assert.equal(response.status(), 201);
          const product = await response.json();
          fixtureProduct = product;
          assert.ok(product.code);
          assert.ok(product.skus.every((s) => s.skuCode));
          assert.notEqual(product.skus[0].skuCode, product.skus[1].skuCode);
          coverImage = product.skus[0].images[0].publicUrl;
          orderImage = product.skus[1].images[0].publicUrl;
          assert.notEqual(coverImage, orderImage);
          await dialog.waitFor({ state: "hidden" });
          const order = await page.request.post("/api/v1/orders", {
            headers: { "X-Requested-With": "XMLHttpRequest" },
            data: {
              customerName: code,
              phone: "000",
              shippingAddress: "Test",
              items: [
                { skuId: product.skus[1].id, quantity: 1, unitSalePrice: 100 },
              ],
            },
          });
          assert.equal(order.status(), 201);
          fixtureOrder = await order.json();
        }
        await page.getByRole("searchbox", { name: "Tìm sản phẩm" }).fill(code);
        await page
          .getByRole("row")
          .filter({ hasText: code })
          .getByRole("button", { name: "Chỉnh sửa" })
          .click();
        await variantRows
          .first()
          .getByLabel("Tải ảnh vào ô 5")
          .waitFor({ state: "attached" });
        if (width === 320) {
          const readProduct = async () =>
            (
              await page.request.get("/api/v1/products/" + fixtureProduct.id)
            ).json();
          const firstGallery = variantRows.first().locator(".variant-gallery");
          const otherGallery = variantRows.nth(1).locator(".variant-gallery");
          const photos = firstGallery.locator(".slot-photo");
          const thumbnails = photos.locator(".product-thumbnail img");
          const dropFiles = async (widths, omitMimeForWidth) => {
            const dataTransfer = await page.evaluateHandle(
              async ({ widths, omitMimeForWidth }) => {
                const data = new DataTransfer();
                for (const width of widths) {
                  if (width === null) {
                    data.items.add(
                      new File(["text"], "other.txt", { type: "text/plain" }),
                    );
                    continue;
                  }
                  const canvas = document.createElement("canvas");
                  canvas.width = width;
                  canvas.height = 1;
                  const blob = await new Promise((resolve) =>
                    canvas.toBlob(resolve, "image/png"),
                  );
                  data.items.add(
                    new File([blob], `width-${width}.png`, {
                      type: width === omitMimeForWidth ? "" : "image/png",
                    }),
                  );
                }
                return data;
              },
              { widths, omitMimeForWidth },
            );
            await firstGallery.dispatchEvent("drop", {
              dataTransfer,
              cancelable: true,
            });
            await dataTransfer.dispose();
          };
          await dropFiles([2, 3], 3);
          assert.equal(await thumbnails.count(), 3);
          assert.equal(
            await thumbnails.first().getAttribute("src"),
            coverImage,
          );
          for (const [index, width] of [2, 3].entries()) {
            const actualWidth = await thumbnails
              .nth(index + 1)
              .evaluate(async (image) => {
                await image.decode();
                return image.naturalWidth;
              });
            assert.equal(actualWidth, width);
          }
          const footerDropCancelled = await dialog
            .locator(".form-footer")
            .evaluate((footer) => {
              const dataTransfer = new DataTransfer();
              dataTransfer.items.add(new File(["text"], "outside.txt"));
              return !footer.dispatchEvent(
                new DragEvent("drop", {
                  bubbles: true,
                  cancelable: true,
                  dataTransfer,
                }),
              );
            });
          assert.equal(footerDropCancelled, true);
          assert.equal(await thumbnails.count(), 3);
          await dropFiles([4, null]);
          await firstGallery
            .getByRole("alert")
            .filter({ hasText: "Hãy chọn ảnh định dạng" })
            .waitFor();
          assert.equal(await thumbnails.count(), 3);
          await dropFiles([4, 5, 6]);
          await firstGallery
            .getByRole("alert")
            .filter({ hasText: "Còn 2 ô trống" })
            .waitFor();
          assert.equal(await thumbnails.count(), 3);
          await photos.first().dragTo(photos.nth(1));
          assert.equal(await thumbnails.nth(1).getAttribute("src"), coverImage);
          const internalTransfer = await page.evaluateHandle(
            () => new DataTransfer(),
          );
          await photos
            .nth(1)
            .dispatchEvent("dragstart", { dataTransfer: internalTransfer });
          await otherGallery
            .locator(".slot-photo")
            .dispatchEvent("drop", { dataTransfer: internalTransfer });
          await photos
            .nth(1)
            .dispatchEvent("dragend", { dataTransfer: internalTransfer });
          await internalTransfer.dispose();
          assert.equal(await thumbnails.nth(1).getAttribute("src"), coverImage);
          assert.equal(
            await otherGallery
              .locator(".slot-photo .product-thumbnail img")
              .getAttribute("src"),
            orderImage,
          );
          await firstGallery.getByRole("button", { name: "Xóa ảnh 1" }).click();
          assert.equal(await thumbnails.count(), 2);
          assert.equal(
            await thumbnails.first().getAttribute("src"),
            coverImage,
          );
          await firstGallery
            .getByLabel("Tải ảnh vào ô 3")
            .waitFor({ state: "attached" });
          await variantRows
            .first()
            .getByLabel("Thay ảnh ở ô 1")
            .setInputFiles(sample);
          await close();
          assert.equal(
            (await readProduct()).skus[0].images[0].publicUrl,
            coverImage,
          );
          const editProduct = page
            .getByRole("row")
            .filter({ hasText: code })
            .getByRole("button", { name: "Chỉnh sửa" });
          await editProduct.click();
          await variantRows
            .first()
            .getByLabel("Tải ảnh vào ô 2")
            .setInputFiles(sample);
          const replaced = await page.request.post(
            "/api/v1/skus/" + fixtureProduct.skus[0].id + "/images",
            {
              headers: { "X-Requested-With": "XMLHttpRequest" },
              multipart: { file: sample, position: "1" },
            },
          );
          assert.equal(replaced.status(), 201);
          coverImage = (await replaced.json()).publicUrl;
          const patchResponse = () =>
            page.waitForResponse(
              (r) =>
                r.url().endsWith("/products/" + fixtureProduct.id) &&
                r.request().method() === "PATCH",
            );
          const stale = patchResponse();
          await dialog.getByRole("button", { name: "Lưu thay đổi" }).click();
          assert.equal((await stale).status(), 409);
          await dialog
            .locator("form")
            .getByRole("alert")
            .filter({ hasText: "Ảnh của biến thể đã thay đổi" })
            .waitFor();
          assert.equal(
            await variantRows.first().locator(".slot-photo").count(),
            2,
          );
          await close();
          await editProduct.click();
          assert.equal(
            await variantRows
              .first()
              .locator(".slot-photo .product-thumbnail img")
              .first()
              .getAttribute("src"),
            coverImage,
          );
          await dropFiles([3], 3);
          await variantRows
            .first()
            .getByRole("button", { name: "Dời ảnh 2 sang trái" })
            .click();
          await variantRows.first().getByLabel("Giá bán (₫)").fill("");
          const updated = patchResponse();
          await dialog.getByRole("button", { name: "Lưu thay đổi" }).click();
          const response = await updated;
          assert.equal(response.status(), 200);
          const result = await response.json();
          assert.equal(result.skus[0].defaultSalePrice, 0);
          assert.equal(result.skus[0].images[1].publicUrl, coverImage);
          assert.equal(result.skus[1].images[0].publicUrl, orderImage);
          coverImage = result.skus[0].images[0].publicUrl;
          await dialog.waitFor({ state: "hidden" });
          await editProduct.click();
          const savedImageWidth = await thumbnails
            .first()
            .evaluate(async (image) => {
              await image.decode();
              return image.naturalWidth;
            });
          assert.equal(savedImageWidth, 3);
        }
        await checkSave(dialog);
        await dialog
          .getByRole("button", { name: "Xóa sản phẩm" })
          .click({ trial: true });
        await checkSave(dialog);
        await close();
        const catalogThumbnail = page
          .getByRole("row")
          .filter({ hasText: code })
          .locator(".product-thumbnail");
        assert.equal(
          await catalogThumbnail.locator("img").getAttribute("src"),
          coverImage,
        );

        for (const [section, action, addLine] of [
          ["Đơn hàng", "Tạo đơn hàng", true],
          ["Nhập hàng", "Tạo phiếu nhập", true],
          ["Chi phí phát sinh", "Thêm chi phí", false],
          ["BC ADS", "Thêm chi phí", false],
        ]) {
          await navigate(page, section);
          await page.getByRole("button", { name: action, exact: true }).click();
          if (addLine) {
            await dialog.getByRole("button", { name: "Thêm dòng" }).click();
            const selector = dialog
              .locator("select")
              .filter({ has: page.locator("option", { hasText: code }) })
              .first();
            await selector.selectOption({ label: productName + " - Xanh - M" });
            assert.equal(
              await selector.inputValue(),
              fixtureProduct.skus.find((s) => s.color === "Xanh").id,
            );
          }
          await checkSave(dialog);
          await close();
        }
        await navigate(page, "Vận chuyển COD");
        const shippingPath = `/api/v1/orders/${fixtureOrder.id}/shipping`;
        async function setTracking(code) {
          const updated = await page.request.patch(shippingPath, {
            headers: { "X-Requested-With": "XMLHttpRequest" },
            data: { trackingCode: code },
          });
          assert.ok(updated.ok());
        }
        if (width === 1440) await setTracking("Tracking after initial view");
        await page.getByRole("searchbox", { name: "Tìm đơn hàng" }).fill(code);
        await page
          .getByRole("row")
          .filter({ hasText: code })
          .getByRole("button")
          .first()
          .click();
        await page
          .getByRole("dialog", { name: `Vận chuyển COD · ${code}` })
          .waitFor();
        const fee = dialog.getByLabel("Phí vận chuyển (₫)");
        await fee.waitFor();
        await checkBounds(dialog);
        assert.ok(!(await dialog.innerText()).includes(fixtureOrder.orderCode));
        assert.equal(
          await dialog.getByRole("button", { name: "Sửa vận chuyển" }).count(),
          0,
        );
        const thumbnail = dialog.locator(".product-thumbnail");
        assert.equal(
          await thumbnail.locator("img").getAttribute("src"),
          orderImage,
        );
        await thumbnail.hover();
        const zoom = page.locator(".image-hover-preview:popover-open");
        await zoom.waitFor();
        const big = await zoom.boundingBox(),
          thumb = await thumbnail.boundingBox();
        assert.ok(
          big.width > thumb.width * 3 &&
            big.x >= 0 &&
            big.x + big.width <= width + 1,
        );
        if (width === 1440) assert.ok(big.width >= 400);
        await page.keyboard.press("Escape");
        await zoom.waitFor({ state: "hidden" });
        await thumbnail.click();
        await lightbox.waitFor();
        const full = await lightbox.boundingBox();
        assert.ok(full.width > big.width);
        assert.equal(
          await lightbox.locator("img").getAttribute("src"),
          orderImage,
        );
        await page.mouse.click(2, 2);
        await lightbox.waitFor({ state: "hidden" });
        await dialog.waitFor();
        await thumbnail.focus();
        await page.keyboard.press("Enter");
        await lightbox.waitFor();
        await page.keyboard.press("Escape");
        await lightbox.waitFor({ state: "hidden" });
        await dialog.waitFor();
        await checkSave(dialog);
        if (width === 1440) {
          assert.equal(
            await dialog.getByLabel("Mã vận đơn").inputValue(),
            "Tracking after initial view",
          );
          await setTracking("Tracking from another session");
          const save = dialog.getByRole("button", { name: "Lưu thay đổi" });
          await fee.fill("-1");
          await save.click();
          assert.equal(await fee.getAttribute("aria-invalid"), "true");
          await fee.fill("25000");
          await dialog.getByLabel("Bên trả phí").selectOption("CUSTOMER");
          const saved = page.waitForResponse(
            (r) =>
              r.url().endsWith(`/orders/${fixtureOrder.id}/shipping`) &&
              r.request().method() === "PATCH",
          );
          await save.click();
          const update = await saved;
          assert.ok(update.ok());
          assert.deepEqual(update.request().postDataJSON(), {
            shippingFee: 25000,
            shippingPayer: "CUSTOMER",
          });
          const shipping = await update.json();
          assert.equal(shipping.shippingFee, 25000);
          assert.equal(shipping.codAmount, 25100);
          assert.equal(shipping.trackingCode, "Tracking from another session");
          await dialog.waitFor({ state: "hidden" });
        }
        console.info("Verified drawers at " + width + "×" + height);
        if (await dialog.isVisible()) await close();
      }
      await navigate(page, "Đơn hàng");
      const matchedOrders = page.waitForResponse((response) => {
        const url = new URL(response.url());
        return (
          url.pathname === "/api/v1/orders" &&
          url.searchParams.get("q") === code
        );
      });
      await page.getByLabel("Tìm đơn hàng").fill(code);
      assert.ok((await matchedOrders).ok());
      const card = page.locator(
        '.order-card[data-order-id="' + fixtureOrder.id + '"]',
      );
      const badge = card.getByRole("switch");
      await badge.waitFor();
      assert.ok(!(await card.innerText()).includes(fixtureOrder.orderCode));
      const bounds = await card.boundingBox(),
        tag = await badge.boundingBox();
      assert.ok(
        tag.y < bounds.y + 40 &&
          tag.x + tag.width / 2 > bounds.x + bounds.width / 2,
      );
      const border = () =>
        card.evaluate((el) => getComputedStyle(el).borderLeftColor);
      const newColor = await border();
      assert.ok(
        await card.evaluate(
          (el) => parseFloat(getComputedStyle(el).borderLeftWidth) >= 6,
        ),
      );
      await badge.click();
      await card.getByRole("switch", { checked: true }).waitFor();
      assert.notEqual(await border(), newColor);
    } finally {
      await browser.close();
    }
  },
);
