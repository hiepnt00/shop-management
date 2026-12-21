import { expect, it } from "vitest";
import { skuLabel } from "./sku-label";

it("labels variants consistently, including products with just one attribute", () => {
  const product = { name: "Áo thun", code: "SP-1" };
  expect(skuLabel({ product, color: "Xanh", size: "M" })).toBe(
    "Áo thun - Xanh - M",
  );
  expect(skuLabel({ product, size: "M" })).toBe("Áo thun - Không phân màu - M");
  expect(skuLabel({ product, color: "Xanh" })).toBe(
    "Áo thun - Xanh - Không phân cỡ",
  );
});
