import { Injectable } from "@nestjs/common";
import { Prisma } from "@prisma/client";
import {
  contains,
  listQuery,
  readList,
  skuKeyword,
  slice,
} from "../common/list-query";
import { newStates } from "./allocation";
import { input } from "./inputs";
import { InventoryReconciliationService, withSku } from "./store";

@Injectable()
export class InventoryService {
  constructor(private readonly store: InventoryReconciliationService) {}
  async summary(raw: unknown) {
    const query = input(listQuery, raw);
    const where = query.q ? skuKeyword(query.q) : undefined;
    const db = this.store.db;
    return readList(
      db,
      query,
      db.sku.findMany({
        ...slice(query),
        where,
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
      }),
      db.sku.count({ where }),
      (skus) =>
        skus.map(({ lots, lines, allocations, ...sku }) => {
          const available = lots.reduce((v, l) => v + l.remainingQuantity, 0);
          let reserved = 0;
          let shortage = 0;
          let inTransit = 0;
          for (const a of allocations) {
            if (a.allocationKind === "SHORTAGE")
              shortage += a.allocatedQuantity;
            else if (
              [...newStates, "WAITING"].includes(a.orderItem.order.status)
            )
              reserved += a.allocatedQuantity;
            else if (
              ["IN_TRANSIT", "RETURNING"].includes(a.orderItem.order.status)
            )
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
        }),
    );
  }
  lots(skuId: string, raw: unknown) {
    const query = input(listQuery, raw);
    const match = contains(query.q);
    const where: Prisma.StockLotWhereInput = {
      skuId,
      receiptLine: query.q
        ? { receipt: { OR: [{ supplierName: match }, { receiptCode: match }] } }
        : undefined,
    };
    const db = this.store.db;
    return readList(
      db,
      query,
      db.stockLot.findMany({
        ...slice(query),
        where,
        orderBy: [{ receivedAt: "asc" }, { id: "asc" }],
        include: { receiptLine: { include: { receipt: true } } },
      }),
      db.stockLot.count({ where }),
      (rows) => rows,
    );
  }
  allocations(skuId: string, raw: unknown) {
    const query = input(listQuery, raw);
    const match = contains(query.q);
    const where: Prisma.InventoryAllocationWhereInput = {
      skuId,
      orderItem: query.q
        ? {
            order: {
              OR: [
                { orderCode: match },
                { customerName: match },
                { phone: match },
              ],
            },
          }
        : undefined,
    };
    const db = this.store.db;
    return readList(
      db,
      query,
      db.inventoryAllocation.findMany({
        ...slice(query),
        where,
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
      }),
      db.inventoryAllocation.count({ where }),
      (rows) => rows,
    );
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
