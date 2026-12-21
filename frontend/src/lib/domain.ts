import type { ReportInteger, Status } from "../types";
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
  key: string;
  name: string;
  statuses: Status[];
}
export const columns: BoardColumn[] = [
  { key: "NEW", name: "Đơn mới", statuses: ["NEW", "CONFIRMED"] },
  { key: "SHIPPING", name: "Vận chuyển", statuses: ["WAITING", "IN_TRANSIT"] },
  {
    key: "RETURN",
    name: "Hoàn hàng",
    statuses: ["RETURNING", "RETURN_COMPLETED"],
  },
  { key: "DELIVERED", name: "Giao thành công", statuses: ["DELIVERED"] },
];
export const nextStates: Record<Status, Status[]> = {
  NEW: ["CONFIRMED", "WAITING"],
  CONFIRMED: ["NEW", "WAITING"],
  WAITING: ["IN_TRANSIT", "NEW"],
  IN_TRANSIT: ["DELIVERED", "RETURNING", "NEW"],
  DELIVERED: ["RETURNING"],
  RETURNING: ["RETURN_COMPLETED"],
  RETURN_COMPLETED: [],
  CANCELLED: [],
};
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
