import { Prisma } from "@prisma/client";
import { z } from "zod";
import { PrismaService } from "./prisma.service";

export const keyword = z.string().trim().max(200).default("");
const pageNumber = z.coerce.number().int().min(1).max(1000000).default(1);
const pageSize = z.coerce.number().int().min(1).max(500);

export const listQuery = z
  .object({
    q: keyword,
    page: pageNumber,
    limit: pageSize.optional(),
    pageSize: pageSize.optional(),
    withTotal: z.enum(["true", "false"]).default("false"),
  })
  .transform(({ pageSize, limit, ...query }) => ({
    ...query,
    limit: pageSize ?? limit ?? 100,
  }));

export function slice({ page, limit }: { page: number; limit: number }) {
  return { skip: (page - 1) * limit, take: limit };
}

export function contains(q: string) {
  return {
    contains: q.replace(/[\\%_]/g, "\\$&"),
    mode: "insensitive" as const,
  };
}

export function skuKeyword(q: string): Prisma.SkuWhereInput {
  const match = contains(q);
  return {
    OR: [
      { skuCode: match },
      { color: match },
      { size: match },
      { product: { name: match } },
      { product: { code: match } },
      { product: { category: match } },
    ],
  };
}

export async function readList<Row, Item>(
  db: PrismaService,
  query: z.output<typeof listQuery>,
  rows: Prisma.PrismaPromise<Row[]>,
  count: Prisma.PrismaPromise<number>,
  present: (rows: Row[]) => Item[],
) {
  if (query.withTotal === "false") return present(await rows);
  const [data, total] = await db.$transaction([rows, count], {
    isolationLevel: Prisma.TransactionIsolationLevel.RepeatableRead,
  });
  return {
    items: present(data),
    total,
    page: query.page,
    pageSize: query.limit,
  };
}
