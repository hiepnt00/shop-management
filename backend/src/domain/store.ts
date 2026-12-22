import { Injectable, NotFoundException } from "@nestjs/common";
import { Prisma } from "@prisma/client";
import { PrismaService } from "../common/prisma.service";
import { StockAllocationService } from "./allocation";
import { conflict } from "./inputs";

export type Tx = Prisma.TransactionClient;
export const withSku = {
  include: {
    product: true,
    images: { orderBy: { position: "asc" as const }, take: 1 },
  },
};
export const receiptInclude = {
  lines: { include: { sku: withSku }, orderBy: { id: "asc" as const } },
};
export const orderInclude = {
  items: {
    include: { sku: withSku, allocations: true },
    orderBy: { id: "asc" as const },
  },
  shipping: true,
};
export function missing(): never {
  throw new NotFoundException({
    code: "RESOURCE_NOT_FOUND",
    message: "Record does not exist.",
  });
}
function overflow(): never {
  return conflict(
    "AMOUNT_OUT_OF_RANGE",
    "Amount exceeds supported integer precision.",
  );
}
export function exactTotal<T>(
  lines: readonly T[],
  quantity: (line: T) => number,
  unitPrice: (line: T) => number,
) {
  const total = lines.reduce(
    (sum, line) => sum + BigInt(quantity(line)) * BigInt(unitPrice(line)),
    0n,
  );
  if (total > BigInt(Number.MAX_SAFE_INTEGER)) overflow();
  return Number(total);
}
@Injectable()
export class InventoryReconciliationService {
  private readonly allocator = new StockAllocationService();
  constructor(readonly db: PrismaService) {}
  write<T>(run: (tx: Tx) => Promise<T>) {
    // A single V1 allocation writer. Under READ COMMITTED the first data query after
    // waiting for the advisory lock sees the preceding writer's committed projection.
    return this.db.$transaction(
      async (tx) => {
        await tx.$executeRaw`SELECT pg_advisory_xact_lock(81214591)`;
        return run(tx);
      },
      { isolationLevel: "ReadCommitted", maxWait: 10000, timeout: 30000 },
    );
  }
  async activeSkus(tx: Tx, selected: string[], existing: string[] = []) {
    const prior = [...existing];
    const newIds = selected.filter((id) => {
      const idx = prior.indexOf(id);
      if (idx < 0) return true;
      prior.splice(idx, 1);
      return false;
    });
    const ids = [...new Set(newIds)];
    if (!ids.length) return;
    const active = await tx.$queryRaw<{ id: string }[]>(Prisma.sql`
      SELECT s.id FROM "Sku" s JOIN "Product" p ON p.id=s."productId"
      WHERE s.id IN (${Prisma.join(ids)}) AND NOT p."isDeleted" FOR SHARE OF s,p`);
    if (active.length !== ids.length)
      conflict("PRODUCT_DELETED", "A selected SKU is unavailable.");
  }
  async reconcile(tx: Tx, skuIds: string[], replayIds: string[] = []) {
    const changed = [...new Set(skuIds)].sort();
    if (!changed.length) return;
    for (const skuId of changed) {
      const items = await tx.salesOrderItem.findMany({
        where: { skuId },
        include: { order: true, allocations: true },
      });
      const lots = await tx.stockLot.findMany({ where: { skuId } });
      const { rows, balances } = this.allocator.project(
        items,
        lots,
        replayIds.includes(skuId),
      );
      await tx.inventoryAllocation.deleteMany({ where: { skuId } });
      if (rows.length) await tx.inventoryAllocation.createMany({ data: rows });
      for (const b of balances) {
        await tx.stockLot.update({
          where: { id: b.id },
          data: { remainingQuantity: b.available },
        });
      }
    }
    // One changed SKU can push a multi-SKU order over the JSON integer limit.
    // Validate whole orders against the final projection before the writer commits.
    const [result] = await tx.$queryRaw<{ overflow: boolean }[]>(Prisma.sql`
      SELECT EXISTS (
        SELECT 1 FROM "SalesOrderItem" i
        JOIN "InventoryAllocation" a ON a."orderItemId" = i.id
        WHERE i."orderId" IN (
          SELECT "orderId" FROM "SalesOrderItem" WHERE "skuId" IN (${Prisma.join(changed)})
        )
        GROUP BY i."orderId"
        HAVING SUM(a."unitCost"::numeric * a."allocatedQuantity") > 9007199254740991
      ) AS overflow`);
    if (result.overflow) overflow();
  }
}
