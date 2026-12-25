import { Injectable } from "@nestjs/common";
import { Prisma } from "@prisma/client";
import { randomBytes, randomUUID } from "node:crypto";
import { contains, skuKeyword } from "../common/list-query";
import { PrismaService } from "../common/prisma.service";
import {
  type GalleryImage,
  listQuery,
  newProduct,
  productQuery,
  updateProduct,
  variant,
} from "./catalog-input";
import { lockProduct, lockSkuProduct } from "./catalog-locks";
import { ImagesService } from "./images.service";

const relations = {
  skus: {
    orderBy: { skuCode: "asc" },
    include: {
      images: {
        orderBy: { position: "asc" },
        select: { id: true, position: true, publicUrl: true },
      },
    },
  },
} satisfies Prisma.ProductInclude;

type CodeField = "code" | "skuCode";

async function withGeneratedCodes<T>(
  write: (generate: (field: CodeField) => string) => Promise<T>,
): Promise<T> {
  for (let attempt = 1; ; attempt++) {
    const generated = new Set<CodeField>();
    try {
      return await write((field) => {
        generated.add(field);
        const prefix = field === "code" ? "SP" : "SKU";
        return prefix + "-" + randomBytes(6).toString("hex").toUpperCase();
      });
    } catch (error) {
      if (
        attempt >= 3 ||
        !(error instanceof Prisma.PrismaClientKnownRequestError) ||
        error.code !== "P2002"
      )
        throw error;
      const target = error.meta?.target;
      if (
        !Array.isArray(target) ||
        target.length !== 1 ||
        !generated.has(target[0])
      )
        throw error;
    }
  }
}

function uploadTokens(skus: { images?: GalleryImage[] }[]) {
  return skus.flatMap(({ images = [] }) =>
    images.flatMap((image) =>
      "uploadToken" in image ? [image.uploadToken] : [],
    ),
  );
}

@Injectable()
export class CatalogService {
  constructor(
    private readonly db: PrismaService,
    private readonly images: ImagesService,
  ) {}

  async list(query: unknown) {
    const { q, page, pageSize, includeDeleted } = productQuery.parse(query);
    const match = contains(q);
    const where: Prisma.ProductWhereInput = {
      ...(includeDeleted === "true" ? {} : { isDeleted: false }),
      OR: q
        ? [
            { code: match },
            { name: match },
            { category: match },
            {
              skus: {
                some: {
                  OR: [{ skuCode: match }, { color: match }, { size: match }],
                },
              },
            },
          ]
        : undefined,
    };
    const [items, total] = await this.db.$transaction(
      [
        this.db.product.findMany({
          where,
          include: relations,
          orderBy: { code: "asc" },
          skip: (page - 1) * pageSize,
          take: pageSize,
        }),
        this.db.product.count({ where }),
      ],
      { isolationLevel: Prisma.TransactionIsolationLevel.RepeatableRead },
    );
    return { items, total, page, pageSize };
  }

  get(id: string) {
    return this.db.product.findUniqueOrThrow({
      where: { id },
      include: relations,
    });
  }

  create(input: unknown) {
    const { skus, ...fields } = newProduct.parse(input);
    const tokens = uploadTokens(skus);
    return withGeneratedCodes((generate) =>
      this.db.$transaction(
        async (tx) => {
          await this.images.claimStaged(tx, tokens);
          const variants = skus.map(({ images, ...sku }) => ({
            images,
            data: {
              ...sku,
              id: randomUUID(),
              skuCode: sku.skuCode ?? generate("skuCode"),
            },
          }));
          const product = await tx.product.create({
            data: {
              ...fields,
              code: fields.code ?? generate("code"),
              skus: { create: variants.map(({ data }) => data) },
            },
            select: { id: true },
          });
          for (const { data, images } of variants)
            if (images?.length)
              await this.images.syncGallery(tx, data.id, images);
          return tx.product.findUniqueOrThrow({
            where: { id: product.id },
            include: relations,
          });
        },
        { timeout: 30000 },
      ),
    );
  }

  async update(id: string, input: unknown) {
    const { skus = [], ...fields } = updateProduct.parse(input);
    const tokens = uploadTokens(skus);
    const { product, displaced } = await withGeneratedCodes((generate) =>
      this.db.$transaction(
        async (tx) => {
          await lockProduct(tx, id);
          await this.images.claimStaged(tx, tokens);
          const displaced: string[] = [];
          for (const { id: skuId, images, expectedImages, ...sku } of skus) {
            const saved = skuId
              ? await tx.sku.update({
                  where: { id: skuId, productId: id },
                  data: sku,
                  select: { id: true },
                })
              : await tx.sku.create({
                  data: {
                    ...sku,
                    productId: id,
                    skuCode: sku.skuCode ?? generate("skuCode"),
                  },
                  select: { id: true },
                });
            if (images !== undefined)
              displaced.push(
                ...(await this.images.syncGallery(
                  tx,
                  saved.id,
                  images,
                  expectedImages,
                )),
              );
          }
          await this.images.enqueueCleanup(tx, displaced);
          const product = await tx.product.update({
            where: { id },
            data: fields,
            include: relations,
          });
          return { product, displaced };
        },
        { timeout: 30000 },
      ),
    );
    await this.images.cleanupDisplaced(displaced);
    return product;
  }

  async remove(id: string) {
    await this.db.product.updateMany({
      where: { id, isDeleted: false },
      data: { isDeleted: true, deletedAt: new Date() },
    });
    return this.get(id);
  }

  async skus(query: unknown) {
    const { q, page, pageSize } = listQuery.parse(query);
    const where: Prisma.SkuWhereInput = {
      product: { isDeleted: false },
      AND: q ? skuKeyword(q) : undefined,
    };
    const [items, total] = await this.db.$transaction(
      [
        this.db.sku.findMany({
          where,
          include: {
            product: { select: { id: true, code: true, name: true } },
          },
          orderBy: { skuCode: "asc" },
          skip: (page - 1) * pageSize,
          take: pageSize,
        }),
        this.db.sku.count({ where }),
      ],
      { isolationLevel: Prisma.TransactionIsolationLevel.RepeatableRead },
    );
    return { items, total, page, pageSize };
  }

  async updateSku(id: string, input: unknown) {
    const data = variant.partial().parse(input);
    return this.db.$transaction(async (tx) => {
      await lockSkuProduct(tx, id);
      return tx.sku.update({ where: { id }, data });
    });
  }
}
