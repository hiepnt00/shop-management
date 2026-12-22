import type { Sku } from "../types";

export function skuVariantLabel(sku: Pick<Sku, "color" | "size">) {
  return [
    sku.color?.trim() || "Không phân màu",
    sku.size?.trim() || "Không phân cỡ",
  ].join(" - ");
}

export function skuLabel(sku?: Pick<Sku, "product" | "color" | "size">) {
  if (!sku) return "Sản phẩm đã lưu";
  return (sku.product?.name || "Sản phẩm") + " - " + skuVariantLabel(sku);
}
