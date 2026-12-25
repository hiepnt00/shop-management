import { BadRequestException, ConflictException } from "@nestjs/common";
import { z } from "zod";

export function conflict(
  code: string,
  message: string,
  details?: unknown,
): never {
  throw new ConflictException({ code, message, details });
}

export function input<T extends z.ZodTypeAny>(
  schema: T,
  raw: unknown,
): z.output<T> {
  const result = schema.safeParse(raw);
  if (!result.success)
    throw new BadRequestException({
      code: "VALIDATION_ERROR",
      message: "Invalid request.",
      details: result.error.flatten(),
    });
  return result.data;
}

const day = z.string().date();
const instant = z.string().datetime({ offset: true });
export const date = z
  .union([day, instant])
  .transform(
    (value) =>
      new Date(value.length === 10 ? value + "T00:00:00+07:00" : value),
  );
export const text = z.string().trim().min(1).max(1000);
const note = z.string().trim().max(4000);
export const id = z.string().uuid();
const money = z.number().int().nonnegative().max(2147483647);
const quantity = money.positive();
export const dateRange = z.object({ from: day.optional(), to: day.optional() });
export function range(q: z.infer<typeof dateRange>) {
  if (q.from && q.to && q.from > q.to) {
    throw new BadRequestException({
      code: "VALIDATION_ERROR",
      message: "from must precede to.",
    });
  }
  return {
    gte: q.from ? date.parse(q.from) : undefined,
    lt: q.to ? new Date(date.parse(q.to).getTime() + 86400000) : undefined,
  };
}
export const shipping = z
  .object({
    carrierName: note.optional(),
    trackingCode: note.optional(),
    note: note.optional(),
    shippingFee: money.optional(),
    customerShippingFee: z.unknown().optional(),
    codAmount: z.unknown().optional(),
    actualReturnShippingFee: money.optional(),
    shippingPayer: z.enum(["SHOP", "CUSTOMER"]).optional(),
  })
  .strict()
  .transform(
    ({
      customerShippingFee: _legacyCustomerFee,
      codAmount: _legacyCod,
      ...fields
    }) => fields,
  );
export const orderItem = z
  .object({ skuId: id, quantity, unitSalePrice: money })
  .strict();
export const order = z
  .object({
    customerName: text,
    phone: text,
    shippingAddress: text,
    orderDate: date.optional(),
    salesChannel: note.optional(),
    note: note.optional(),
    paymentMethod: z.enum(["COD", "PREPAID"]).default("COD"),
    items: z.array(orderItem).min(1).max(200),
    shipping: shipping.optional(),
  })
  .strict();
export const receiptLine = z
  .object({
    skuId: id,
    orderedQuantity: quantity,
    receivedQuantity: money.default(0),
    unitCost: money,
  })
  .strict()
  .refine(
    (l) => l.receivedQuantity <= l.orderedQuantity,
    "Received quantity exceeds ordered quantity.",
  );
export const receipt = z
  .object({
    supplierName: text,
    orderedAt: date.optional(),
    note: note.optional(),
    isPaid: z.boolean().optional(),
    lines: z.array(receiptLine).min(1).max(200),
  })
  .strict();
export const receiptUpdate = receipt.partial().extend({
  expectedStatus: z.enum(["DRAFT", "RECEIVED"]).optional(),
  expectedReceivedAt: instant.nullable().optional(),
});
export const confirmation = z
  .object({
    lines: z
      .array(z.object({ id, receivedQuantity: money }).strict())
      .min(1)
      .max(200)
      .optional(),
  })
  .strict();
export const receiptUnconfirmation = z
  .object({ expectedReceivedAt: instant.optional() })
  .strict();
export const statuses = [
  "NEW",
  "CONFIRMED",
  "WAITING",
  "IN_TRANSIT",
  "DELIVERED",
  "RETURNING",
  "RETURN_COMPLETED",
  "CANCELLED",
] as const;
export const transition = z
  .object({
    targetColumn: z.enum(["NEW", "SHIPPING", "RETURN", "DELIVERED"]),
    targetStatus: z.enum(statuses),
    expectedStatus: z.enum(statuses).optional(),
    expectedUpdatedAt: instant.optional(),
    expectedShippedAt: instant.optional(),
    goodsBackAtShop: z.boolean().optional(),
    confirmDeliveryCorrection: z.boolean().optional(),
    confirmReturnCorrection: z.boolean().optional(),
    actualReturnShippingFee: money.optional(),
  })
  .strict();
export const cost = z.object({ expenseDate: date, amount: money }).strict();
export const expense = cost.extend({ description: text });
