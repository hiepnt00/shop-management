import { BadRequestException } from "@nestjs/common";
import { z } from "zod";

export const dateInput = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/)
  .refine((s) => {
    const day = new Date(s + "T00:00:00Z");
    return Number.isFinite(day.getTime()) && day.toISOString().startsWith(s);
  }, "Invalid calendar date");

export const money = z.number().int().min(0).max(2147483647);
export const dayStart = (day: string) => new Date(day + "T00:00:00+07:00");
export const dayKey = (instant: Date) =>
  new Date(instant.getTime() + 7 * 3600000).toISOString().slice(0, 10);
export const expenseInput = z
  .object({
    expenseDate: dateInput,
    amount: money,
    description: z.string().trim().min(1).max(1000),
  })
  .strict();
export const adInput = z
  .object({
    expenseDate: dateInput,
    amount: money,
    campaignName: z.string().trim().max(250).default(""),
    adName: z.string().trim().max(250).default(""),
    messageCount: money.default(0),
    potentialMessages: money.default(0),
    closedOrders: money.default(0),
    unitsSold: money.default(0),
    revenue: money.default(0),
    unitCost: money.default(0),
    packagingPerOrder: money.default(0),
    otherCost: money.default(0),
  })
  .strict();

export function parse<S extends z.ZodTypeAny>(
  schema: S,
  input: unknown,
): z.output<S> {
  const parsed = schema.safeParse(input);
  if (!parsed.success)
    throw new BadRequestException({
      code: "VALIDATION_ERROR",
      message: parsed.error.issues
        .map((i) => i.path.join(".") + " " + i.message)
        .join(", "),
    });
  return parsed.data;
}

export function rangeFilter(from?: string, to?: string) {
  const gte = from ? dayStart(parse(dateInput, from)) : undefined;
  const lt = to
    ? new Date(dayStart(parse(dateInput, to)).getTime() + 86400000)
    : undefined;
  if (gte && lt && gte >= lt)
    throw new BadRequestException({
      code: "VALIDATION_ERROR",
      message: "from must be on or before to",
    });
  return { gte, lt };
}

export function exact(value: bigint | number) {
  const n = Number(value);
  if (!Number.isSafeInteger(n))
    throw new BadRequestException({
      code: "AMOUNT_OUT_OF_RANGE",
      message: "Amount exceeds the supported integer range.",
    });
  return n;
}

export function adMetrics(row: Omit<z.infer<typeof adInput>, "expenseDate">) {
  const ratio = (a: number, b: number) => (b ? a / b : 0);
  return {
    costPerMessage: Math.round(ratio(row.amount, row.messageCount)),
    costPerOrder: Math.round(ratio(row.amount, row.closedOrders)),
    conversionRate: ratio(row.closedOrders, row.messageCount),
    roas: ratio(row.revenue, row.amount),
    netAfterAds: exact(
      BigInt(row.revenue) -
        BigInt(row.unitsSold) * BigInt(row.unitCost) -
        BigInt(row.closedOrders) * BigInt(row.packagingPerOrder) -
        BigInt(row.amount) -
        BigInt(row.otherCost),
    ),
  };
}
