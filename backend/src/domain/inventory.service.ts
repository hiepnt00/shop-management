import { Injectable } from "@nestjs/common";
import { newStates } from "./allocation";
import { paging, input, slice } from "./inputs";
import { InventoryReconciliationService, withSku } from "./store";

@Injectable()
export class InventoryService {
  constructor(private readonly store: InventoryReconciliationService) {}
  async summary(raw: unknown) {
    const page = slice(input(paging, raw));
    const skus = await this.store.db.sku.findMany({
      ...page,
      orderBy: [{ skuCode: "asc" }, { id: "asc" }],
      include: {
        ...withSku.include,
        lots: { select: { remainingQuantity: true } },
        lines: {
          where: { receipt: { status: "DRAFT" } },
          select: { orderedQuantity: true },
        },
        allocations: {
          include: {
            orderItem: { select: { order: { select: { status: true } } } },
          },
        },
      },
    });
    return skus.map(({ lots, lines, allocations, ...sku }) => {
      const available = lots.reduce((v, l) => v + l.remainingQuantity, 0);
      let reserved = 0;
      let shortage = 0;
      let inTransit = 0;
      for (const a of allocations) {
        if (a.allocationKind === "SHORTAGE") shortage += a.allocatedQuantity;
        else if ([...newStates, "WAITING"].includes(a.orderItem.order.status))
          reserved += a.allocatedQuantity;
        else if (["IN_TRANSIT", "RETURNING"].includes(a.orderItem.order.status))
          inTransit += a.allocatedQuantity;
      }
      return {
        skuId: sku.id,
        sku,
        physical: available + reserved,
        reserved,
        available,
        shortage,
        inTransit,
        incoming: lines.reduce((v, l) => v + l.orderedQuantity, 0),
      };
    });
  }
  lots(skuId: string, raw: unknown) {
    return this.store.db.stockLot.findMany({
      ...slice(input(paging, raw)),
      where: { skuId },
      orderBy: [{ receivedAt: "asc" }, { id: "asc" }],
      include: { receiptLine: { include: { receipt: true } } },
    });
  }
  allocations(skuId: string, raw: unknown) {
    return this.store.db.inventoryAllocation.findMany({
      ...slice(input(paging, raw)),
      where: { skuId },
      orderBy: { id: "asc" },
      include: {
        orderItem: {
          include: {
            order: {
              select: {
                orderCode: true,
                status: true,
                customerName: true,
                orderDate: true,
              },
            },
          },
        },
      },
    });
  }
  reconcile() {
    return this.store.write(async (tx) => {
      const skus = await tx.sku.findMany({ select: { id: true } });
      await this.store.reconcile(
        tx,
        skus.map((s) => s.id),
      );
      return { skus: skus.length };
    });
  }
}
