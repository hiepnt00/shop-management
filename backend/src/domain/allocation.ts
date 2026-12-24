export const newStates = ["NEW", "CONFIRMED"];
const handedOff = ["IN_TRANSIT", "RETURNING", "DELIVERED"];
export const inactive = ["RETURN_COMPLETED", "CANCELLED"];
export const orderColumns: Record<string, string> = {
  NEW: "NEW",
  CONFIRMED: "NEW",
  WAITING: "SHIPPING",
  IN_TRANSIT: "SHIPPING",
  DELIVERED: "DELIVERED",
  RETURNING: "RETURN",
  RETURN_COMPLETED: "RETURN",
  CANCELLED: "CANCELLED",
};
const transitions: Record<string, string[]> = {
  NEW: ["CONFIRMED", "WAITING"],
  CONFIRMED: ["NEW", "WAITING"],
  WAITING: ["IN_TRANSIT", "NEW"],
  IN_TRANSIT: ["DELIVERED", "RETURNING", "NEW"],
  DELIVERED: ["WAITING", "RETURNING"],
  RETURNING: ["RETURN_COMPLETED", "NEW", "WAITING", "IN_TRANSIT", "DELIVERED"],
  RETURN_COMPLETED: ["NEW", "WAITING", "IN_TRANSIT", "DELIVERED"],
};
export function validTransition(current: string, column: string, next: string) {
  return (
    orderColumns[next] === column && !!transitions[current]?.includes(next)
  );
}
export function canRestore(cancelled: Date | null, now: Date) {
  return cancelled !== null && now.getTime() <= cancelled.getTime() + 86400000;
}
export interface Demand {
  id: string;
  skuId: string;
  quantity: number;
  order: {
    status: string;
    newColumnSortOrder: number;
    shippingPriority: number;
  };
  allocations: { stockLotId: string | null; allocatedQuantity: number }[];
}
export interface Lot {
  id: string;
  skuId: string;
  receivedAt: Date;
  receivedQuantity: number;
  unitCost: number;
}
interface Balance extends Lot {
  available: number;
}
export interface Allocation {
  orderItemId: string;
  skuId: string;
  stockLotId: string | null;
  allocatedQuantity: number;
  unitCost: number;
  allocationKind: string;
}
export class OrderPriorityService {
  sort(items: Demand[]) {
    function rank(item: Demand) {
      return handedOff.includes(item.order.status)
        ? 0
        : item.order.status === "WAITING"
          ? 1
          : 2;
    }
    function position(item: Demand) {
      return newStates.includes(item.order.status)
        ? item.order.newColumnSortOrder
        : item.order.shippingPriority;
    }
    return items
      .filter((i) => !inactive.includes(i.order.status))
      .sort(
        (a, b) =>
          rank(a) - rank(b) ||
          position(a) - position(b) ||
          a.id.localeCompare(b.id),
      );
  }
}
export class FifoCostingService {
  balances(lots: Lot[]): Balance[] {
    return [...lots]
      .sort(
        (a, b) =>
          a.receivedAt.getTime() - b.receivedAt.getTime() ||
          a.id.localeCompare(b.id),
      )
      .map((lot) => ({ ...lot, available: lot.receivedQuantity }));
  }
}
export class StockAllocationService {
  constructor(
    private readonly priority = new OrderPriorityService(),
    private readonly fifo = new FifoCostingService(),
  ) {}
  // Input is one SKU. A handoff pins the lot actually taken by the carrier.
  project(items: Demand[], lots: Lot[], replay: boolean) {
    const ordered = this.priority.sort(items);
    const balances = this.fifo.balances(lots);
    const held = ordered.filter((i) => handedOff.includes(i.order.status));
    const rows: Allocation[] = [];
    const remaining = new Map(ordered.map((i) => [i.id, i.quantity]));
    function allocate(item: Demand, lot: Balance, requested: number) {
      const outstanding = remaining.get(item.id)!;
      const used = Math.min(requested, lot.available, outstanding);
      if (!used) return;
      rows.push({
        orderItemId: item.id,
        skuId: item.skuId,
        stockLotId: lot.id,
        allocatedQuantity: used,
        unitCost: lot.unitCost,
        allocationKind: "STOCK",
      });
      remaining.set(item.id, outstanding - used);
      lot.available -= used;
    }
    if (!replay) {
      for (const item of held) {
        const pinned = new Map<string, number>();
        for (const old of item.allocations) {
          if (old.stockLotId)
            pinned.set(
              old.stockLotId,
              (pinned.get(old.stockLotId) ?? 0) + old.allocatedQuantity,
            );
        }
        for (const lot of balances) {
          const quantity = pinned.get(lot.id);
          if (quantity) allocate(item, lot, quantity);
        }
      }
    }
    for (const item of ordered) {
      for (const lot of balances) {
        if (!remaining.get(item.id)) break;
        allocate(item, lot, lot.available);
      }
      const missing = remaining.get(item.id)!;
      if (missing)
        rows.push({
          orderItemId: item.id,
          skuId: item.skuId,
          stockLotId: null,
          allocatedQuantity: missing,
          unitCost: 0,
          allocationKind: "SHORTAGE",
        });
    }
    return { rows, balances };
  }
}
