import type { Order, ReportInteger, Shipping, Status } from "../types";
export const money = (value: ReportInteger) =>
  new Intl.NumberFormat("vi-VN", { style: "currency", currency: "VND" }).format(
    typeof value === "string" ? BigInt(value) : value,
  );
export const localDay = (value: string | number = Date.now()) =>
  new Intl.DateTimeFormat("sv-SE", {
    timeZone: "Asia/Ho_Chi_Minh",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(new Date(value));
export function recentOrderDays(now = Date.now()) {
  return { from: localDay(now - 13 * 86400000), to: localDay(now) };
}
export function previewCod(
  order: Pick<Order, "items" | "paymentMethod">,
  shippingFee: number,
  payer: NonNullable<Shipping["shippingPayer"]>,
): ReportInteger {
  const goods =
    order.paymentMethod === "COD"
      ? order.items.reduce(
          (sum, item) =>
            sum + BigInt(item.quantity) * BigInt(item.unitSalePrice),
          0n,
        )
      : 0n;
  return (goods + (payer === "CUSTOMER" ? BigInt(shippingFee) : 0n)).toString();
}
export const labels: Record<Status, string> = {
  NEW: "Mới",
  CONFIRMED: "Đã xác nhận",
  WAITING: "Chờ vận chuyển",
  IN_TRANSIT: "Đang vận chuyển",
  RETURNING: "Đang hoàn",
  RETURN_COMPLETED: "Hoàn thành công",
  DELIVERED: "Giao thành công",
  CANCELLED: "Đã hủy",
};
export interface BoardColumn {
  key: "NEW" | "SHIPPING" | "DELIVERED" | "RETURN";
  name: string;
  statuses: Status[];
}
export const columns: BoardColumn[] = [
  { key: "NEW", name: "Đơn mới", statuses: ["NEW", "CONFIRMED"] },
  { key: "SHIPPING", name: "Vận chuyển", statuses: ["WAITING", "IN_TRANSIT"] },
  { key: "DELIVERED", name: "Giao thành công", statuses: ["DELIVERED"] },
  {
    key: "RETURN",
    name: "Hoàn hàng",
    statuses: ["RETURNING", "RETURN_COMPLETED"],
  },
];
const returnCorrectionTargets = [
  "NEW",
  "WAITING",
  "IN_TRANSIT",
  "DELIVERED",
] as const;
export const nextStates: Record<Status, Status[]> = {
  NEW: ["CONFIRMED", "WAITING"],
  CONFIRMED: ["NEW", "WAITING"],
  WAITING: ["IN_TRANSIT", "NEW"],
  IN_TRANSIT: ["DELIVERED", "RETURNING", "NEW"],
  DELIVERED: ["WAITING", "RETURNING"],
  RETURNING: ["RETURN_COMPLETED", ...returnCorrectionTargets],
  RETURN_COMPLETED: [...returnCorrectionTargets],
  CANCELLED: [],
};
export function isReturnCorrection(status: Status, target: Status): boolean {
  return (
    (status === "RETURNING" || status === "RETURN_COMPLETED") &&
    returnCorrectionTargets.some((allowed) => allowed === target)
  );
}
export function columnTarget(status: Status, column: BoardColumn) {
  const target = column.statuses[0];
  if (!column.statuses.includes(status) && nextStates[status].includes(target))
    return target;
}
export function moveBefore(
  ids: string[],
  source: string,
  target: string | null,
) {
  if (
    source === target ||
    !ids.includes(source) ||
    (target !== null && !ids.includes(target))
  )
    return ids;
  const result = ids.filter((id) => id !== source);
  result.splice(
    target === null ? result.length : result.indexOf(target),
    0,
    source,
  );
  return result.every((id, i) => id === ids[i]) ? ids : result;
}
export const canRestore = (stamp?: string, now = Date.now()) =>
  !!stamp && now <= Date.parse(stamp) + 86400000;
