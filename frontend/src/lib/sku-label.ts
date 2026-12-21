import type { Sku } from "../types";

export function skuLabel(sku?: Pick<Sku, "product" | "color" | "size">) {
  if (!sku) return "Sản phẩm đã lưu";
  return [
    sku.product?.name || "Sản phẩm",
    sku.color?.trim() || "Không phân màu",
    sku.size?.trim() || "Không phân cỡ",
  ].join(" - ");
}
