import { Injectable } from "@nestjs/common";
import { randomUUID } from "node:crypto";
import { Prisma } from "@prisma/client";
import { z } from "zod";
import { contains, listQuery, readList, slice } from "../common/list-query";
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
  range,
  shipping,
  statuses,
  transition,
} from "./inputs";
import {
  cashOnDelivery,
  jsonInteger,
  orderSubtotal,
  shippingAmounts,
} from "./shipping";
import {
  exactTotal,
  InventoryReconciliationService,
  missing,
  orderInclude,
  Tx,
} from "./store";

type Row = Prisma.SalesOrderGetPayload<{ include: typeof orderInclude }>;
function presentShipping(row: Row) {
  if (!row.shipping) return null;
  const { shippingPayer, customerShipping } = shippingAmounts(row.shipping);
  return {
    ...row.shipping,
    shippingPayer,
    customerShippingFee: Number(customerShipping),
    codAmount: jsonInteger(
      cashOnDelivery(
        row.paymentMethod,
        orderSubtotal(row.items),
        customerShipping,
      ),
    ),
  };
}
function present(row: Row) {
  return {
    ...row,
    column: orderColumns[row.status],
    canRestore: canRestore(row.cancelledAt, new Date()),
    shipping: presentShipping(row),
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
      const unitPurchasePrice = allocatedQuantity
        ? Number(
            (BigInt(cogs) + BigInt(allocatedQuantity) / 2n) /
              BigInt(allocatedQuantity),
          )
        : null;
      return {
        ...item,
        allocatedQuantity,
        shortageQuantity,
        cogs,
        unitPurchasePrice,
      };
    }),
  };
}
function requireFullAllocation(items: ReturnType<typeof present>["items"]) {
  const bySku = new Map<
    string,
    {
      productName: string;
      color: string | null;
      size: string | null;
      required: number;
      allocated: number;
    }
  >();
  for (const item of items) {
    const total = bySku.get(item.skuId) ?? {
      productName: item.sku.product.name,
      color: item.sku.color,
      size: item.sku.size,
      required: 0,
      allocated: 0,
    };
    total.required += item.quantity;
    total.allocated += item.allocatedQuantity;
    bySku.set(item.skuId, total);
  }
  const shortages = [...bySku.values()]
    .filter((total) => total.allocated < total.required)
    .map((total) => ({ ...total, missing: total.required - total.allocated }));
  if (shortages.length)
    conflict(
      "ORDER_STOCK_INSUFFICIENT",
      "Đơn hàng chưa được phân bổ đủ hàng.",
      { shortages },
    );
}
const filters = z
  .object({
    status: z.enum(statuses).optional(),
    column: z.enum(["NEW", "SHIPPING", "DELIVERED", "RETURN"]).optional(),
    returnFrom: dateRange.shape.from,
    returnTo: dateRange.shape.to,
  })
  .merge(dateRange);
const boardOrder: Prisma.SalesOrderOrderByWithRelationInput[] = [
  { newColumnSortOrder: "asc" },
  { createdAt: "asc" },
  { id: "asc" },
];
@Injectable()
export class OrdersService {
  constructor(private readonly store: InventoryReconciliationService) {}
  async list(raw: unknown, cancelled = false) {
    const paging = input(listQuery, raw);
    const q = input(filters, raw);
    const period = q.from || q.to ? range(q) : undefined;
    const returnPeriod =
      !cancelled && (q.returnFrom || q.returnTo)
        ? range({ from: q.returnFrom, to: q.returnTo })
        : undefined;
    const dateScopes: Prisma.SalesOrderWhereInput[] = [];
    if (!cancelled && period)
      dateScopes.push({
        OR: [{ status: { not: "DELIVERED" } }, { deliveredAt: period }],
      });
    if (returnPeriod)
      dateScopes.push({
        OR: [
          { status: { notIn: ["RETURNING", "RETURN_COMPLETED"] } },
          { status: "RETURNING", updatedAt: returnPeriod },
          { status: "RETURN_COMPLETED", returnCompletedAt: returnPeriod },
        ],
      });
    let allowed = statuses.filter((s) => cancelled === (s === "CANCELLED"));
    if (q.status) allowed = allowed.filter((s) => s === q.status);
    if (q.column) allowed = allowed.filter((s) => orderColumns[s] === q.column);
    const match = contains(paging.q);
    const where: Prisma.SalesOrderWhereInput = {
      status: { in: allowed },
      cancelledAt: cancelled ? period : undefined,
      AND: dateScopes,
      OR: paging.q
        ? [
            { orderCode: match },
            { customerName: match },
            { phone: match },
            { shipping: { trackingCode: match } },
            { shipping: { carrierName: match } },
          ]
        : undefined,
    };
    const db = this.store.db;
    return readList(
      db,
      paging,
      db.salesOrder.findMany({
        ...slice(paging),
        include: orderInclude,
        where,
        orderBy: cancelled
          ? [{ cancelledAt: "desc" }, { id: "asc" }]
          : boardOrder,
      }),
      db.salesOrder.count({ where }),
      (rows) => rows.map(present),
    );
  }
  async newPriority() {
    const orders = await this.store.db.salesOrder.findMany({
      where: { status: { in: newStates } },
      select: { id: true },
      orderBy: boardOrder,
    });
    return orders.map(({ id }) => id);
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
          shipping: { create: record ?? {} },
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
      await tx.salesOrder.update({
        where: { id },
        data: { ...data, updatedAt: this.changedAt(old.updatedAt) },
      });
      if (record)
        await this.saveShipping(tx, id, old.returnCompletedAt, record);
      // Existing handoffs retain their lots when a detail edit changes quantities.
      await this.store.reconcile(tx, [...changed]);
      return this.get(id, tx);
    });
  }
  private async saveShipping(
    tx: Tx,
    id: string,
    completed: Date | null,
    record: z.infer<typeof shipping>,
  ) {
    if (Object.keys(record).length) {
      await tx.shippingRecord.update({ where: { orderId: id }, data: record });
    }
    if (completed && record.actualReturnShippingFee !== undefined) {
      await tx.expense.update({
        where: { sourceId: this.returnKey(id, completed) },
        data: { amount: record.actualReturnShippingFee },
      });
    }
  }
  updateShipping(id: string, raw: unknown) {
    const record = input(shipping, raw);
    return this.store.write(async (tx) => {
      const current = await this.get(id, tx);
      await tx.salesOrder.update({
        where: { id },
        data: { updatedAt: this.changedAt(current.updatedAt) },
      });
      await this.saveShipping(tx, id, current.returnCompletedAt, record);
      return (await this.get(id, tx)).shipping;
    });
  }
  private changedAt(previous: Date) {
    return new Date(Math.max(Date.now(), previous.getTime() + 1));
  }
  private returnKey(id: string, completed: Date) {
    return id + "/" + completed.toISOString();
  }
  move(id: string, raw: unknown) {
    const {
      targetStatus: next,
      expectedStatus,
      expectedUpdatedAt,
      expectedShippedAt,
      goodsBackAtShop,
      confirmDeliveryCorrection,
      confirmReturnCorrection,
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
      const correctReturn =
        current.column === "RETURN" && targetColumn !== "RETURN";
      const correctDelivery =
        current.status === "DELIVERED" && next === "WAITING";
      const backToNew =
        next === "NEW" && (current.column === "SHIPPING" || correctReturn);
      if (correctDelivery && confirmDeliveryCorrection !== true)
        conflict(
          "DELIVERY_CORRECTION_CONFIRMATION_REQUIRED",
          "Cần xác nhận đơn đã được đánh dấu giao nhầm và hàng vẫn ở shop.",
        );
      if (
        correctDelivery &&
        (!expectedUpdatedAt ||
          Date.parse(expectedUpdatedAt) !== current.updatedAt.getTime())
      )
        conflict(
          "ORDER_DELIVERY_CORRECTION_CHANGED",
          "Đơn đã thay đổi. Hãy tải lại đơn trước khi xác nhận điều chỉnh.",
        );
      if (correctReturn && confirmReturnCorrection !== true)
        conflict(
          "RETURN_CORRECTION_CONFIRMATION_REQUIRED",
          "Cần xác nhận trước khi chuyển đơn ra khỏi cột Hoàn hàng.",
        );
      if (
        correctReturn &&
        expectedUpdatedAt &&
        Date.parse(expectedUpdatedAt) !== current.updatedAt.getTime()
      )
        conflict(
          "ORDER_RETURN_CORRECTION_CHANGED",
          "Đơn đã thay đổi. Hãy tải lại đơn trước khi xác nhận điều chỉnh.",
        );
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
      const skus = current.items.map((i) => i.skuId);
      const requiresStock = next === "IN_TRANSIT" || next === "DELIVERED";
      const reacquireStock =
        current.status === "RETURN_COMPLETED" && requiresStock;
      if (requiresStock && !reacquireStock)
        requireFullAllocation(current.items);
      const shippingPriority =
        next === "WAITING" || reacquireStock
          ? await this.bottom(tx, "shippingPriority")
          : backToNew
            ? 0
            : undefined;
      if (reacquireStock) {
        // Rejoin the shipping queue before pinning any stock as a handoff.
        await tx.salesOrder.update({
          where: { id },
          data: { status: "WAITING", shippingPriority },
        });
        await this.store.reconcile(tx, skus);
        requireFullAllocation((await this.get(id, tx)).items);
      }
      const now = new Date();
      const deliveredAt =
        next === "DELIVERED"
          ? ((correctReturn
              ? (current.deliveredAt ?? current.shipping?.deliveredAt)
              : null) ?? now)
          : correctReturn || correctDelivery
            ? null
            : undefined;
      const shippedAt =
        correctReturn && requiresStock
          ? (current.shipping?.shippedAt ?? now)
          : next === "IN_TRANSIT"
            ? now
            : backToNew ||
                correctDelivery ||
                (correctReturn && next === "WAITING")
              ? null
              : undefined;
      await tx.salesOrder.update({
        where: { id },
        data: {
          status: next,
          updatedAt: this.changedAt(current.updatedAt),
          newColumnSortOrder: backToNew
            ? await this.bottom(tx, "newColumnSortOrder")
            : undefined,
          shippingPriority,
          deliveredAt,
          returnCompletedAt:
            next === "RETURN_COMPLETED"
              ? now
              : correctReturn
                ? null
                : undefined,
        },
      });
      if (
        correctReturn ||
        correctDelivery ||
        backToNew ||
        next === "IN_TRANSIT" ||
        next === "DELIVERED" ||
        next === "RETURN_COMPLETED"
      ) {
        await tx.shippingRecord.update({
          where: { orderId: id },
          data: {
            shippedAt,
            deliveredAt,
            actualReturnShippingFee:
              next === "RETURN_COMPLETED" ? fee : correctReturn ? 0 : undefined,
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
      if (correctReturn && current.returnCompletedAt) {
        await tx.expense.deleteMany({
          where: {
            sourceType: "RETURN_SHIPPING",
            sourceId: this.returnKey(id, current.returnCompletedAt),
          },
        });
      }
      await this.store.reconcile(tx, skus);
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
        select: {
          id: true,
          newColumnSortOrder: true,
          items: { select: { skuId: true } },
        },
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
      const ranks = new Map(
        current.map((order) => [order.id, order.newColumnSortOrder]),
      );
      for (const [index, id] of orderIds.entries()) {
        if (ranks.get(id) === index + 1) continue;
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
