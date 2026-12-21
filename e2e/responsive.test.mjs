import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import test from "node:test";
import { chromium } from "playwright-core";

const baseURL = process.env.SHOP_BROWSER_TEST_URL;

async function navigate(page, name) {
  const menu = page.getByRole("button", { name: "Mở trình đơn" });
  if (await menu.isVisible()) await menu.click();
  await page.getByRole("navigation").getByRole("button", { name, exact: true }).click();
}

async function checkBounds(dialog) {
  const metrics = await dialog.evaluate(el => {
    const rect = el.getBoundingClientRect();
    const fields = [...el.querySelectorAll('input:not([type=file]), select, textarea, button')];
    const outside = fields.filter(field => {
      const r = field.getBoundingClientRect();
      return r.width && (r.left < rect.left - 1 || r.right > rect.right + 1);
    }).map(field => field.getAttribute("aria-label") || field.closest("label")?.textContent?.trim().slice(0, 30) || field.tagName);
    return {width: rect.width, viewport: innerWidth, outside, overflow: el.scrollWidth - el.clientWidth};
  });
  assert.ok(metrics.width <= metrics.viewport + 1);
  assert.ok(metrics.overflow <= 1, "Dialog overflows by " + metrics.overflow + "px");
  assert.deepEqual(metrics.outside, []);
}

async function checkSave(dialog) {
  await checkBounds(dialog);
  const save = dialog.getByRole("button", {name:"Lưu thay đổi"});
  const reachable = await save.evaluate(button => {
    const r = button.getBoundingClientRect();
    return r.top >= 0 && r.bottom <= innerHeight + 1 &&
      button.contains(document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2));
  });
  assert.ok(reachable, "Save must be visible and unobstructed before automatic scrolling");
}

test("responsive drawers keep fields inside and Save reachable on short and narrow screens", {skip: !baseURL}, async () => {
  assert.ok(["localhost", "127.0.0.1"].includes(new URL(baseURL).hostname));
  const browser = await chromium.launch({executablePath:process.env.CHROME_PATH, channel:process.env.CHROME_PATH ? undefined : "chrome", headless:true});
  try {
    const page = await browser.newPage({baseURL});
    await page.goto("/");
    await page.getByLabel("Tên đăng nhập").fill(process.env.INITIAL_ADMIN_USERNAME);
    await page.locator("input[type=password]").fill(process.env.INITIAL_ADMIN_PASSWORD);
    await page.getByRole("button", {name:"Đăng nhập",exact:true}).click();
    await page.getByRole("heading", {name:"Tổng quan cửa hàng"}).waitFor();
    const code = "LAYOUT-" + randomUUID();
    const productName = code + " " + "W".repeat(60);
    const dialog = page.getByRole("dialog");
    const close = () => dialog.getByRole("button", {name:"Đóng",exact:true}).click();
    let fixtureOrder, fixtureProduct;
    for (const [width,height] of [[320,568],[667,375],[820,720],[1440,900]]) {
      await page.setViewportSize({width,height});
      await navigate(page, "Sản phẩm");
      await page.getByRole("button",{name:"Thêm sản phẩm"}).click();
      await dialog.getByRole("button",{name:"Thêm biến thể"}).click();
      await checkSave(dialog);
      if (width === 320) {
        await dialog.getByRole("button",{name:"Lưu thay đổi"}).click();
        assert.equal(await dialog.locator("input:invalid").count() > 0, true);
        assert.equal(await dialog.getByLabel("Mã sản phẩm",{exact:true}).count(),0);
        assert.equal(await dialog.getByLabel("Mã SKU",{exact:true}).count(),0);
        await dialog.getByLabel("Tên sản phẩm").fill(productName);
        for (const [i, color] of ["Xanh","Đỏ"].entries()) {
          await dialog.getByLabel("Màu",{exact:true}).nth(i).fill(color);
          await dialog.getByLabel("Kích cỡ").nth(i).fill("M");
        }
        const saved = page.waitForResponse(r => r.url().endsWith("/api/v1/products") && r.request().method() === "POST");
        await dialog.getByRole("button",{name:"Lưu thay đổi"}).click();
        const response = await saved;
        assert.equal(response.status(),201);
        const product = await response.json();
        fixtureProduct = product;
        assert.ok(product.code);
        assert.ok(product.skus.every(s => s.skuCode));
        assert.notEqual(product.skus[0].skuCode,product.skus[1].skuCode);
        await dialog.waitFor({state:"hidden"});
        const order=await page.request.post("/api/v1/orders",{headers:{"X-Requested-With":"XMLHttpRequest"},data:{customerName:code,phone:"000",shippingAddress:"Test",items:[{skuId:product.skus[0].id,quantity:1,unitSalePrice:100}]}});
        assert.equal(order.status(),201);
        fixtureOrder = await order.json();
      } else {
        await close();
      }
      await page.getByRole("row").filter({hasText:code}).getByRole("button",{name:"Chỉnh sửa"}).click();
      await dialog.getByLabel("Tải ảnh vào ô 5").waitFor({state:"attached"});
      if (width === 320) {
        const upload = page.waitForResponse(r=>r.url().endsWith("/products/"+fixtureProduct.id+"/images") && r.request().method()==="POST");
        await dialog.getByLabel("Tải ảnh vào ô 1").setInputFiles({
          name:"sample.png",mimeType:"image/png",
          buffer:Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAIAAACQd1PeAAAADElEQVR4nGOoFg8AAAHzAOOk+rx6AAAAAElFTkSuQmCC","base64")
        });
        assert.equal((await upload).status(),201);
      }
      await checkSave(dialog);
      await dialog.getByRole("button",{name:"Xóa sản phẩm"}).click({trial:true});
      await checkSave(dialog);
      await close();

      for (const [section,action,addLine] of [
        ["Đơn hàng","Tạo đơn hàng",true], ["Nhập hàng","Tạo phiếu nhập",true],
        ["Chi phí phát sinh","Thêm chi phí",false], ["BC ADS","Thêm chi phí",false],
      ]) {
        await navigate(page,section);
        await page.getByRole("button",{name:action,exact:true}).click();
        if (addLine) {
          await dialog.getByRole("button",{name:"Thêm dòng"}).click();
          const selector=dialog.locator("select").filter({has:page.locator("option",{hasText:code})}).first();
          await selector.selectOption({label:productName+" - Xanh - M"});
          assert.equal(await selector.inputValue(),fixtureProduct.skus.find(s=>s.color==="Xanh").id);
        }
        await checkSave(dialog);
        await close();
      }
      await navigate(page,"Vận chuyển COD");
      await page.getByRole("row").filter({hasText:code}).getByRole("button").first().click();
      await dialog.getByRole("button",{name:"Sửa vận chuyển"}).waitFor();
      await checkBounds(dialog);
      assert.ok(!(await dialog.innerText()).includes(fixtureOrder.orderCode));
      const thumbnail=dialog.locator(".order-thumbnail");
      await thumbnail.hover();
      const zoom=page.locator(".order-image-preview:popover-open");
      await zoom.waitFor();
      const big=await zoom.boundingBox(), thumb=await thumbnail.boundingBox();
      assert.ok(big.width>thumb.width && big.x>=0 && big.x+big.width<=width+1);
      await page.keyboard.press("Escape");
      await zoom.waitFor({state:"hidden"});
      await dialog.getByRole("button",{name:"Sửa vận chuyển"}).click();
      await checkSave(dialog);
      console.info("Verified drawers at " + width + "×" + height);
      await close();
      if (await dialog.isVisible()) await close();
    }
    await navigate(page,"Đơn hàng");
    await page.getByLabel("Tìm đơn hàng").fill(code);
    const card = page.locator('.order-card[data-order-id="'+fixtureOrder.id+'"]');
    const badge = card.getByRole("switch");
    await badge.waitFor();
    assert.ok(!(await card.innerText()).includes(fixtureOrder.orderCode));
    const bounds = await card.boundingBox(), tag = await badge.boundingBox();
    assert.ok(tag.y < bounds.y+40 && tag.x+tag.width/2 > bounds.x+bounds.width/2);
    const border = () => card.evaluate(el => getComputedStyle(el).borderLeftColor);
    const newColor = await border();
    await badge.click();
    await card.getByRole("switch",{checked:true}).waitFor();
    assert.notEqual(await border(),newColor);
  } finally {
    await browser.close();
  }
});
