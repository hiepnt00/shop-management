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
const imagePosition = z.number().int().min(1).max(5);
const savedImage = z
  .object({
    id: z.string().uuid(),
    publicUrl: z.string().min(1).max(2048),
    position: imagePosition,
  })
  .strict();
const galleryImage = z.union([
  z.object({ position: imagePosition, imageId: z.string().uuid() }).strict(),
  z
    .object({
      position: imagePosition,
      uploadToken: z
        .string()
        .regex(/^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}\.(jpg|png|webp)$/),
    })
    .strict(),
]);
const gallery = z
  .array(galleryImage)
  .max(5)
  .refine(
    (images) =>
      new Set(images.map(({ position }) => position)).size === images.length,
    "Include each position at most once.",
  )
  .refine(
    (images) =>
      new Set(
        images.map((image) =>
          "imageId" in image ? image.imageId : image.uploadToken,
        ),
      ).size === images.length,
    "Include each image at most once.",
  );
const productVariant = variant.extend({ images: gallery.optional() });
const updateVariant = productVariant
  .extend({
    id: z.string().uuid().optional(),
    expectedImages: z.array(savedImage).max(5).optional(),
  })
  .refine(
    ({ id, images, expectedImages }) =>
      expectedImages === undefined ||
      (id !== undefined && images !== undefined),
    "An expected gallery requires an existing SKU and a gallery update.",
  );
export type GalleryImage = z.infer<typeof galleryImage>;
export type SavedImage = z.infer<typeof savedImage>;

export const newProduct = fields.extend({
  skus: z.array(productVariant).min(1).max(500),
});
export const updateProduct = fields.partial().extend({
  skus: z.array(updateVariant).max(500).optional(),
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
