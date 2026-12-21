import { z } from "zod";

const label = z.string().trim().min(1).max(200);
const optionalText = z.string().trim().max(200).nullable().optional();
const url = z
  .string()
  .trim()
  .max(2048)
  .url()
  .refine((s) => /^https?:\/\//i.test(s))
  .nullable()
  .optional();
export const variant = z
  .object({
    skuCode: label.optional(),
    color: z.string().trim().max(120).default(""),
    size: z.string().trim().max(120).default(""),
    defaultSalePrice: z.number().int().min(0).max(2147483647).optional(),
  })
  .strict();
const fields = z
  .object({
    code: label.optional(),
    name: label,
    category: optionalText,
    productUrl: url,
  })
  .strict();
export const newProduct = fields.extend({
  skus: z.array(variant).min(1).max(500),
});
export const updateProduct = fields.partial().extend({
  skus: z
    .array(variant.extend({ id: z.string().uuid().optional() }))
    .max(500)
    .optional(),
});
export const listQuery = z
  .object({
    q: z.string().trim().max(200).default(""),
    page: z.coerce.number().int().min(1).max(100000).default(1),
    pageSize: z.coerce.number().int().min(1).max(100).default(30),
  })
  .strict();
export const productQuery = listQuery.extend({
  includeDeleted: z.enum(["true", "false"]).default("false"),
});
export const slotSchema = z
  .object({ position: z.coerce.number().int().min(1).max(5).optional() })
  .strict();
export const reorderSchema = z
  .object({
    imageIds: z
      .array(z.string().uuid())
      .max(5)
      .refine((ids) => new Set(ids).size === ids.length),
  })
  .strict();
