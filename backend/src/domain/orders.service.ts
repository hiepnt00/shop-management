import { Injectable } from "@nestjs/common";
import { randomUUID } from "node:crypto";
import { Prisma } from "@prisma/client";
import { z } from "zod";
import {
  canRestore,
  newStates,
  orderColumns,
  validTransition,
} from "./allocation";
import {
  conflict,
  dateRange,
  id as uuid,
  input,
  order,
  paging,
  range,
  shipping,
  slice,
  statuses,
  transition,
} from "./inputs";
import {
  exactTotal,
  InventoryReconciliationService,
  missing,
  orderInclude,
  Tx,
} from "./store";

type Row = Prisma.SalesOrderGetPayload<{ include: typeof orderInclude }>;
function present(row: Row) {
  return {
    ...row,
    column: orderColumns[row.status],
    canRestore: canRestore(row.cancelledAt, new Date()),
    items: row.items.map((item) => {
      const allocatedQuantity = item.allocations
        .filter((a) => a.allocationKind === "STOCK")
        .reduce((v, a) => v + a.allocatedQuantity, 0);
      const shortageQuantity = item.allocations
        .filter((a) => a.allocationKind === "SHORTAGE")
        .reduce((v, a) => v + a.allocatedQuantity, 0);
      const cogs = exactTotal(
        item.allocations,
        (a) => a.allocatedQuantity,
        (a) => a.unitCost,
      );
      return { ...item, allocatedQuantity, shortageQuantity, cogs };
    }),
  };
}
const filters = paging.merge(dateRange).extend({
  q: z.string().max(200).optional(),
  status: z.enum(statuses).optional(),
  column: z.enum(["NEW", "SHIPPING", "DELIVERED", "RETURN"]).optional(),
});
@Injectable()
export class OrdersService {
  constructor(private readonly store: InventoryReconciliationService) {}
  async list(raw: unknown, cancelled = false) {
    const q = input(filters, raw);
    const period = range(q);
    let allowed = statuses.filter((s) => cancelled === (s === "CANCELLED"));
    if (q.status) allowed = allowed.filter((s) => s === q.status);
    if (q.column) allowed = allowed.filter((s) => orderColumns[s] === q.column);
    const contains = { contains: q.q, mode: "insensitive" as const };
    const rows = await this.store.db.salesOrder.findMany({
      ...slice(q),
      include: orderInclude,
      where: {
        status: { in: allowed },
        cancelledAt: cancelled ? period : undefined,
        OR: q.q
          ? [
              { orderCode: contains },
              { customerName: contains },
              { phone: contains },
            ]
          : undefined,
      },
      orderBy: cancelled
        ? [{ cancelledAt: "desc" }, { id: "asc" }]
        : [{ newColumnSortOrder: "asc" }, { createdAt: "asc" }, { id: "asc" }],
    });
    return rows.map(present);
  }
  async get(id: string, tx: Tx = this.store.db) {
    const row = await tx.salesOrder.findUnique({
      where: { id },
      include: orderInclude,
    });
    return present(row ?? missing());
  }
  private async bottom(tx: Tx, key: "newColumnSortOrder" | "shippingPriority") {
    const max = await tx.salesOrder.aggregate({ _max: { [key]: true } });
    return (max._max?.[key] ?? 0) + 1;
  }
  create(raw: unknown) {
    const { items, shipping: record, ...data } = input(order, raw);
    return this.store.write(async (tx) => {
      exactTotal(
        items,
        (i) => i.quantity,
        (i) => i.unitSalePrice,
      );
      await this.store.activeSkus(
        tx,
        items.map((i) => i.skuId),
      );
      const saved = await tx.salesOrder.create({
        data: {
          ...data,
          orderCode: "DH-" + randomUUID(),
          newColumnSortOrder: await this.bottom(tx, "newColumnSortOrder"),
          items: { create: items },
          shipping: {
            create: {
              ...record,
              codAmount:
                data.paymentMethod === "PREPAID" ? 0 : record?.codAmount,
            },
          },
        },
      });
      await this.store.reconcile(
        tx,
        items.map((i) => i.skuId),
      );
      return this.get(saved.id, tx);
    });
  }
  edit(id: string, raw: unknown) {
    const { items, shipping: record, ...data } = input(order.partial(), raw);
    return this.store.write(async (tx) => {
      const old = await this.get(id, tx);
      const changed = new Set<string>();
      if (items) {
        exactTotal(
          items,
          (i) => i.quantity,
          (i) => i.unitSalePrice,
        );
        await this.store.activeSkus(
          tx,
          items.map((i) => i.skuId),
          old.items.map((i) => i.skuId),
        );
        const unused = [...old.items];
        for (const item of items) {
          const index = unused.findIndex((i) => i.skuId === item.skuId);
          if (index < 0) {
            await tx.salesOrderItem.create({ data: { ...item, orderId: id } });
            changed.add(item.skuId);
          } else {
            const prior = unused.splice(index, 1)[0];
            await tx.salesOrderItem.update({
              where: { id: prior.id },
              data: item,
            });
            if (prior.quantity !== item.quantity) changed.add(item.skuId);
          }
        }
        for (const i of unused) {
          await tx.salesOrderItem.delete({ where: { id: i.id } });
          changed.add(i.skuId);
        }
      }
      await tx.salesOrder.update({ where: { id }, data });
      if (record || data.paymentMethod) {
        await this.saveShipping(
          tx,
          id,
          old.returnCompletedAt,
          (data.paymentMethod ?? old.paymentMethod) === "PREPAID",
          record ?? {},
        );
      }
      // Existing handoffs retain their lots when a detail edit changes quantities.
      await this.store.reconcile(tx, [...changed]);
      return this.get(id, tx);
    });
  }
  private async saveShipping(
    tx: Tx,
    id: string,
    completed: Date | null,
    prepaid: boolean,
    record: z.infer<typeof shipping>,
  ) {
    const saved = await tx.shippingRecord.update({
      where: { orderId: id },
      data: { ...record, codAmount: prepaid ? 0 : record.codAmount },
    });
    if (completed && record.actualReturnShippingFee !== undefined) {
      await tx.expense.update({
        where: { sourceId: this.returnKey(id, completed) },
        data: { amount: record.actualReturnShippingFee },
      });
    }
    return saved;
  }
  updateShipping(id: string, raw: unknown) {
    const record = input(shipping, raw);
    return this.store.write(async (tx) => {
      const current = await this.get(id, tx);
      return this.saveShipping(
        tx,
        id,
        current.returnCompletedAt,
        current.paymentMethod === "PREPAID",
        record,
      );
    });
  }
  private returnKey(id: string, completed: Date) {
    return id + "/" + completed.toISOString();
  }
  move(id: string, raw: unknown) {
    const {
      targetStatus: next,
      expectedStatus,
      expectedShippedAt,
      goodsBackAtShop,
      targetColumn,
      actualReturnShippingFee: fee,
    } = input(transition, raw);
    return this.store.write(async (tx) => {
      const current = await this.get(id, tx);
      if (
        current.status === "RETURN_COMPLETED" &&
        next === "RETURN_COMPLETED" &&
        targetColumn === "RETURN"
      )
        return current;
      if (expectedStatus !== undefined && expectedStatus !== current.status)
        conflict(
          "ORDER_TRANSITION_INVALID",
          "Trạng thái đơn đã thay đổi. Hãy tải lại bảng đơn hàng.",
        );
      if (!validTransition(current.status, targetColumn, next))
        conflict("ORDER_TRANSITION_INVALID", "Transition is unavailable.");
      const backToNew = next === "NEW" && current.column === "SHIPPING";
      if (
        backToNew &&
        current.status === "IN_TRANSIT" &&
        goodsBackAtShop !== true
      )
        conflict(
          "GOODS_RETURN_CONFIRMATION_REQUIRED",
          "Cần xác nhận hàng đã về shop trước khi chuyển về Đơn mới.",
        );
      if (
        backToNew &&
        current.status === "IN_TRANSIT" &&
        (!expectedShippedAt ||
          Date.parse(expectedShippedAt) !==
            current.shipping?.shippedAt?.getTime())
      )
        conflict(
          "ORDER_TRANSITION_INVALID",
          "Lần bàn giao đã thay đổi. Hãy tải lại đơn và xác nhận hàng đã về shop.",
        );
      if (["IN_TRANSIT", "DELIVERED"].includes(next)) {
        const short = current.items.find(
          (i) => i.quantity !== i.allocatedQuantity,
        );
        if (short)
          conflict(
            "ORDER_STOCK_INSUFFICIENT",
            "Order contains uncovered demand.",
            {
              skuId: short.skuId,
              required: short.quantity,
              allocated: short.allocatedQuantity,
            },
          );
      }
      const now = new Date();
      await tx.salesOrder.update({
        where: { id },
        data: {
          status: next,
          newColumnSortOrder: backToNew
            ? await this.bottom(tx, "newColumnSortOrder")
            : undefined,
          shippingPriority:
            next === "WAITING"
              ? await this.bottom(tx, "shippingPriority")
              : backToNew
                ? 0
                : undefined,
          deliveredAt: next === "DELIVERED" ? now : undefined,
          returnCompletedAt: next === "RETURN_COMPLETED" ? now : undefined,
        },
      });
      if (
        backToNew ||
        next === "IN_TRANSIT" ||
        next === "DELIVERED" ||
        next === "RETURN_COMPLETED"
      ) {
        await tx.shippingRecord.update({
          where: { orderId: id },
          data: {
            shippedAt:
              next === "IN_TRANSIT" ? now : backToNew ? null : undefined,
            deliveredAt: next === "DELIVERED" ? now : undefined,
            actualReturnShippingFee:
              next === "RETURN_COMPLETED" ? fee : undefined,
          },
        });
      }
      if (next === "RETURN_COMPLETED") {
        await tx.expense.create({
          data: {
            expenseDate: now,
            sourceType: "RETURN_SHIPPING",
            sourceId: this.returnKey(id, now),
            amount: fee ?? current.shipping!.actualReturnShippingFee,
            description: "Phí vận chuyển hoàn hàng",
          },
        });
      }
      await this.store.reconcile(
        tx,
        current.items.map((i) => i.skuId),
      );
      return this.get(id, tx);
    });
  }
  cancel(id: string) {
    return this.store.write(async (tx) => {
      const current = await this.get(id, tx);
      if (current.status === "CANCELLED") return current;
      await tx.salesOrder.update({
        where: { id },
        data: { status: "CANCELLED", cancelledAt: new Date() },
      });
      await this.store.reconcile(
        tx,
        current.items.map((i) => i.skuId),
      );
      return this.get(id, tx);
    });
  }
  restore(id: string) {
    return this.store.write(async (tx) => {
      const current = await this.get(id, tx);
      if (current.status !== "CANCELLED")
        conflict("ORDER_TRANSITION_INVALID", "Order is not cancelled.");
      if (!canRestore(current.cancelledAt, new Date()))
        conflict("RESTORE_WINDOW_EXPIRED", "Restore window has expired.");
      await tx.salesOrder.update({
        where: { id },
        data: {
          status: "NEW",
          cancelledAt: null,
          deliveredAt: null,
          returnCompletedAt: null,
          newColumnSortOrder: await this.bottom(tx, "newColumnSortOrder"),
        },
      });
      await tx.shippingRecord.update({
        where: { orderId: id },
        data: {
          deliveredAt: null,
          shippedAt: null,
          actualReturnShippingFee: 0,
        },
      });
      await this.store.reconcile(
        tx,
        current.items.map((i) => i.skuId),
      );
      return this.get(id, tx);
    });
  }
  reorder(raw: unknown) {
    const { orderIds } = input(
      z.object({ orderIds: z.array(uuid) }).strict(),
      raw,
    );
    return this.store.write(async (tx) => {
      const current = await tx.salesOrder.findMany({
        where: { status: { in: newStates } },
        select: { id: true, items: { select: { skuId: true } } },
      });
      const ids = new Set(orderIds);
      if (
        ids.size !== orderIds.length ||
        current.length !== ids.size ||
        current.some((i) => !ids.has(i.id))
      ) {
        conflict(
          "CONCURRENT_INVENTORY_UPDATE",
          "Refresh the board before reordering.",
        );
      }
      for (const [index, id] of orderIds.entries()) {
        await tx.salesOrder.update({
          where: { id },
          data: { newColumnSortOrder: index + 1 },
        });
      }
      await this.store.reconcile(
        tx,
        current.flatMap((i) => i.items.map((item) => item.skuId)),
      );
      return { orderIds };
    });
  }
}
