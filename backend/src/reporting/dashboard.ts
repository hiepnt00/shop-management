import { Controller, Get, Injectable, Query } from "@nestjs/common";
import { Prisma } from "@prisma/client";
import { PrismaService } from "../common/prisma.service";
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
function jsonInteger(value: bigint): number | string {
  if (
    value < BigInt(Number.MIN_SAFE_INTEGER) ||
    value > BigInt(Number.MAX_SAFE_INTEGER)
  ) {
    return value.toString();
  }
  return Number(value);
}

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
    totalExpenses: t.purchaseSpend + t.generalExpenses + t.adSpend,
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
            select: { shippingFee: true, customerShippingFee: true },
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
      for (const item of order.items) {
        t.revenue += BigInt(item.quantity) * BigInt(item.unitSalePrice);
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
      const ship = order.shipping;
      if (ship) {
        t.moneyCollected += BigInt(ship.codAmount);
        t.customerShipping += BigInt(ship.customerShippingFee);
        if (ship.shippingPayer === "SHOP")
          t.shopShipping += BigInt(ship.shippingFee);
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
      (sum, fee) =>
        sum + BigInt(fee.shippingFee) - BigInt(fee.customerShippingFee),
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
