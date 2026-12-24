import { Controller, Get, Injectable, Query } from "@nestjs/common";
import { Prisma } from "@prisma/client";
import { PrismaService } from "../common/prisma.service";
import {
  cashOnDelivery,
  jsonInteger,
  orderSubtotal,
  shippingAmounts,
} from "../domain/shipping";
import { dayKey, rangeFilter } from "./finance";

export function emptyTotals() {
  return {
    revenue: 0n,
    cogs: 0n,
    shopShipping: 0n,
    customerShipping: 0n,
    generalExpenses: 0n,
    adSpend: 0n,
    purchaseSpend: 0n,
    paidPurchaseSpend: 0n,
    moneyCollected: 0n,
  };
}
type Totals = ReturnType<typeof emptyTotals>;
export function summarize(t: Totals) {
  const values = {
    ...t,
    profit:
      t.revenue -
      t.cogs -
      t.shopShipping +
      t.customerShipping -
      t.generalExpenses -
      t.adSpend,
    totalExpenses:
      t.purchaseSpend + t.generalExpenses + t.adSpend + t.shopShipping,
  };
  return Object.fromEntries(
    Object.entries(values).map(([key, value]) => [key, jsonInteger(value)]),
  ) as Record<keyof typeof values, number | string>;
}

@Injectable()
export class ReportService {
  constructor(private readonly db: PrismaService) {}
  async read(from?: string, to?: string) {
    const range = rangeFilter(from, to);
    // A single snapshot prevents a concurrent receipt correction from mixing old and new costs.
    const [orders, receipts, expenses, ads, freight] =
      await this.db.$transaction(
        [
          this.db.salesOrder.findMany({
            where: {
              status: "DELIVERED",
              deliveredAt: { not: null, ...range },
            },
            include: {
              items: {
                include: {
                  allocations: true,
                  sku: { include: { product: true } },
                },
              },
              shipping: true,
            },
          }),
          this.db.purchaseReceipt.findMany({
            where: { status: "RECEIVED", receivedAt: { not: null, ...range } },
            include: { lines: true },
          }),
          this.db.expense.findMany({ where: { expenseDate: range } }),
          this.db.advertisingExpense.findMany({
            where: { expenseDate: range },
          }),
          this.db.shippingRecord.findMany({
            where:
              from || to
                ? { order: { deliveredAt: { not: null, ...range } } }
                : {},
            select: { shippingFee: true, shippingPayer: true },
          }),
        ],
        { isolationLevel: Prisma.TransactionIsolationLevel.RepeatableRead },
      );
    const days = new Map<string, Totals>();
    const top = new Map<
      string,
      { id: string; name: string; quantity: bigint }
    >();
    function bucket(date: Date) {
      const day = dayKey(date);
      let totals = days.get(day);
      if (!totals) {
        totals = emptyTotals();
        days.set(day, totals);
      }
      return totals;
    }
    for (const order of orders) {
      const t = bucket(order.deliveredAt!);
      const subtotal = orderSubtotal(order.items);
      const { customerShipping, shopShipping } = shippingAmounts(
        order.shipping,
      );
      t.revenue += subtotal;
      t.moneyCollected += cashOnDelivery(
        order.paymentMethod,
        subtotal,
        customerShipping,
      );
      t.customerShipping += customerShipping;
      t.shopShipping += shopShipping;
      for (const item of order.items) {
        for (const a of item.allocations)
          t.cogs += BigInt(a.allocatedQuantity) * BigInt(a.unitCost);
        const product = item.sku.product;
        const previous = top.get(product.id);
        top.set(product.id, {
          id: product.id,
          name: product.name,
          quantity: (previous?.quantity ?? 0n) + BigInt(item.quantity),
        });
      }
    }
    for (const receipt of receipts) {
      const t = bucket(receipt.receivedAt!);
      const cost = receipt.lines.reduce(
        (sum, line) =>
          sum + BigInt(line.receivedQuantity) * BigInt(line.unitCost),
        0n,
      );
      t.purchaseSpend += cost;
      if (receipt.isPaid) t.paidPurchaseSpend += cost;
    }
    for (const e of expenses)
      bucket(e.expenseDate).generalExpenses += BigInt(e.amount);
    for (const a of ads) bucket(a.expenseDate).adSpend += BigInt(a.amount);
    const totals = emptyTotals();
    for (const day of days.values())
      for (const k of Object.keys(totals) as (keyof Totals)[])
        totals[k] += day[k];
    const netFreight = freight.reduce(
      (sum, fee) => sum + shippingAmounts(fee).shopShipping,
      0n,
    );
    const capitalSpent = jsonInteger(
      totals.paidPurchaseSpend +
        totals.adSpend +
        totals.generalExpenses +
        netFreight,
    );
    return {
      summary: { ...summarize(totals), capitalSpent },
      series: Array.from(days)
        .sort(([a], [b]) => a.localeCompare(b))
        .map(([date, t]) => ({ date, ...summarize(t) })),
      top: Array.from(top.values())
        .sort((a, b) =>
          a.quantity === b.quantity
            ? a.id.localeCompare(b.id)
            : a.quantity > b.quantity
              ? -1
              : 1,
        )
        .slice(0, 10)
        .map((product) => ({
          ...product,
          quantity: jsonInteger(product.quantity),
        })),
    };
  }
  async statuses(from?: string, to?: string) {
    const rows = await this.db.salesOrder.groupBy({
      by: ["status"],
      where: { orderDate: rangeFilter(from, to) },
      _count: { _all: true },
    });
    return rows.map((row) => ({ status: row.status, count: row._count._all }));
  }
}
@Controller("dashboard")
export class DashboardController {
  constructor(private readonly reports: ReportService) {}
  @Get("summary") async summary(
    @Query("from") from?: string,
    @Query("to") to?: string,
  ) {
    return (await this.reports.read(from, to)).summary;
  }
  @Get("time-series") async series(
    @Query("from") from?: string,
    @Query("to") to?: string,
  ) {
    return (await this.reports.read(from, to)).series;
  }
  @Get("top-products") async top(
    @Query("from") from?: string,
    @Query("to") to?: string,
  ) {
    return (await this.reports.read(from, to)).top;
  }
  @Get("orders-by-status") statuses(
    @Query("from") from?: string,
    @Query("to") to?: string,
  ) {
    return this.reports.statuses(from, to);
  }
}
