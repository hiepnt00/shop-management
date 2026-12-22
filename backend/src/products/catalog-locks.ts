import { ConflictException, NotFoundException } from "@nestjs/common";
import { Prisma } from "@prisma/client";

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

export async function lockSkuProduct(tx: Prisma.TransactionClient, id: string) {
  const { productId } = await tx.sku.findUniqueOrThrow({
    where: { id },
    select: { productId: true },
  });
  await lockProduct(tx, productId);
}
