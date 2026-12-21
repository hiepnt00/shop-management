import {
  ConflictException,
  Injectable,
  NotFoundException,
} from "@nestjs/common";
import { Prisma } from "@prisma/client";
import { randomBytes } from "node:crypto";
import { PrismaService } from "../common/prisma.service";
import {
  listQuery,
  newProduct,
  productQuery,
  updateProduct,
  variant,
} from "./catalog-input";

const relations = {
  skus: { orderBy: { skuCode: "asc" } },
  images: {
    orderBy: { position: "asc" },
    select: { id: true, position: true, publicUrl: true },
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

export async function lockProduct(tx: Prisma.TransactionClient, id: string) {
  const [row] = await tx.$queryRaw<
    { isDeleted: boolean }[]
  >`SELECT "isDeleted" FROM "Product" WHERE id = ${id} FOR UPDATE`;
  if (!row) throw new NotFoundException("Product not found.");
  if (row.isDeleted)
    throw new ConflictException({
      code: "PRODUCT_DELETED",
      message: "This product has been deleted.",
    });
}

@Injectable()
export class CatalogService {
  constructor(private readonly db: PrismaService) {}

  async list(query: unknown) {
    const { q, page, pageSize, includeDeleted } = productQuery.parse(query);
    const match = { contains: q, mode: "insensitive" as const };
    const where: Prisma.ProductWhereInput = {
      ...(includeDeleted === "true" ? {} : { isDeleted: false }),
      OR: [
        { code: match },
        { name: match },
        { skus: { some: { skuCode: match } } },
      ],
    };
    const [items, total] = await this.db.$transaction([
      this.db.product.findMany({
        where,
        include: relations,
        orderBy: { code: "asc" },
        skip: (page - 1) * pageSize,
        take: pageSize,
      }),
      this.db.product.count({ where }),
    ]);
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
    return withGeneratedCodes((generate) =>
      this.db.product.create({
        data: {
          ...fields,
          code: fields.code ?? generate("code"),
          skus: {
            create: skus.map((sku) => ({
              ...sku,
              skuCode: sku.skuCode ?? generate("skuCode"),
            })),
          },
        },
        include: relations,
      }),
    );
  }

  update(id: string, input: unknown) {
    const { skus = [], ...fields } = updateProduct.parse(input);
    return withGeneratedCodes((generate) =>
      this.db.$transaction(async (tx) => {
        await lockProduct(tx, id);
        for (const { id: skuId, ...sku } of skus) {
          if (skuId)
            await tx.sku.update({
              where: { id: skuId, productId: id },
              data: sku,
            });
          else
            await tx.sku.create({
              data: {
                ...sku,
                productId: id,
                skuCode: sku.skuCode ?? generate("skuCode"),
              },
            });
        }
        return tx.product.update({
          where: { id },
          data: fields,
          include: relations,
        });
      }),
    );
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
    const match = { contains: q, mode: "insensitive" as const };
    const where = {
      product: { isDeleted: false },
      OR: [
        { skuCode: match },
        { product: { name: match } },
        { product: { code: match } },
      ],
    };
    const [items, total] = await this.db.$transaction([
      this.db.sku.findMany({
        where,
        include: { product: { select: { id: true, code: true, name: true } } },
        orderBy: { skuCode: "asc" },
        skip: (page - 1) * pageSize,
        take: pageSize,
      }),
      this.db.sku.count({ where }),
    ]);
    return { items, total, page, pageSize };
  }

  async updateSku(id: string, input: unknown) {
    const data = variant.partial().parse(input);
    return this.db.$transaction(async (tx) => {
      const { productId } = await tx.sku.findUniqueOrThrow({
        where: { id },
        select: { productId: true },
      });
      await lockProduct(tx, productId);
      return tx.sku.update({ where: { id }, data });
    });
  }
}
