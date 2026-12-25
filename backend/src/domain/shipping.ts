type SaleLine = { quantity: number; unitSalePrice: number };
type Freight = { shippingFee: number; shippingPayer: string | null };

export function orderSubtotal(items: readonly SaleLine[]) {
  return items.reduce(
    (subtotal, item) =>
      subtotal + BigInt(item.quantity) * BigInt(item.unitSalePrice),
    0n,
  );
}

export function shippingAmounts(record: Freight | null) {
  const shippingPayer =
    record?.shippingPayer === "CUSTOMER" ? "CUSTOMER" : "SHOP";
  const fee = BigInt(record?.shippingFee ?? 0);
  return {
    shippingPayer,
    shopShipping: shippingPayer === "SHOP" ? fee : 0n,
    customerShipping: shippingPayer === "CUSTOMER" ? fee : 0n,
  };
}

export function cashOnDelivery(
  paymentMethod: string,
  subtotal: bigint,
  customerShipping: bigint,
) {
  return (paymentMethod === "COD" ? subtotal : 0n) + customerShipping;
}

export function jsonInteger(value: bigint): number | string {
  if (
    value < BigInt(Number.MIN_SAFE_INTEGER) ||
    value > BigInt(Number.MAX_SAFE_INTEGER)
  ) {
    return value.toString();
  }
  return Number(value);
}
