import {
  BadRequestException,
  ConflictException,
  Injectable,
  Logger,
  NotFoundException,
  OnApplicationBootstrap,
  OnModuleDestroy,
} from "@nestjs/common";
import { Prisma } from "@prisma/client";
import { PrismaService } from "../common/prisma.service";
import { reorderSchema, slotSchema } from "./catalog-input";
import { lockProduct } from "./catalog.service";
import { decodeImage, LocalImages } from "./local-images";

function enqueue(tx: Prisma.TransactionClient, storageKey: string) {
  return tx.imageCleanup.upsert({
    where: { storageKey },
    create: { storageKey },
    update: {},
  });
}

@Injectable()
export class ImagesService implements OnApplicationBootstrap, OnModuleDestroy {
  private timer?: NodeJS.Timeout;
  private sweeping = false;
  private cursor = "";
  constructor(
    private readonly db: PrismaService,
    private readonly files: LocalImages,
  ) {}

  onApplicationBootstrap() {
    this.timer = setInterval(() => void this.sweep(), 60000);
    this.timer.unref();
  }
  onModuleDestroy() {
    clearInterval(this.timer);
  }

  private async sweep() {
    if (this.sweeping) return;
    this.sweeping = true;
    try {
      const jobs = await this.db.imageCleanup.findMany({
        where: {
          storageKey: { gt: this.cursor },
          createdAt: { lt: new Date(Date.now() - 300000) },
        },
        orderBy: { storageKey: "asc" },
        take: 50,
      });
      for (const job of jobs) await this.cleanup(job.storageKey);
      this.cursor = jobs.length === 50 ? jobs[49].storageKey : "";
    } catch {
      Logger.warn("Image cleanup scan will be retried.");
    } finally {
      this.sweeping = false;
    }
  }

  private async cleanup(storageKey: string) {
    try {
      await this.db.$transaction(async (tx) => {
        const jobs =
          await tx.$queryRaw`SELECT "storageKey" FROM "ImageCleanup" WHERE "storageKey" = ${storageKey} FOR UPDATE`;
        if (!Array.isArray(jobs) || !jobs.length) return;
        if (!(await tx.productImage.count({ where: { storageKey } })))
          await this.files.remove(storageKey);
        await tx.imageCleanup.delete({ where: { storageKey } });
      });
    } catch {
      Logger.warn("Image cleanup deferred for retry.");
    }
  }

  async upload(id: string, input: unknown, file?: Express.Multer.File) {
    const { position } = slotSchema.parse(input);
    const { key, buffer } = await decodeImage(file);
    // Stage a durable cleanup job before touching storage, including for process crashes.
    await this.db.imageCleanup.create({ data: { storageKey: key } });
    try {
      const result = await this.db.$transaction(
        async (tx) => {
          await lockProduct(tx, id);
          const staged = await tx.$queryRaw<
            unknown[]
          >`SELECT "storageKey" FROM "ImageCleanup" WHERE "storageKey" = ${key} FOR UPDATE`;
          if (!staged.length)
            throw new ConflictException("Please retry the upload.");
          const images = await tx.productImage.findMany({
            where: { productId: id },
          });
          const slot =
            position ??
            [1, 2, 3, 4, 5].find((s) =>
              images.every((img) => img.position !== s),
            );
          if (!slot)
            throw new ConflictException({
              code: "IMAGE_LIMIT_EXCEEDED",
              message: "All five image slots are occupied.",
            });
          const previous = images.find((img) => img.position === slot);
          await this.files.write(key, buffer);
          const data = {
            productId: id,
            position: slot,
            storageKey: key,
            publicUrl: "/api/v1/product-images/" + key,
          };
          const image = previous
            ? await tx.productImage.update({ where: { id: previous.id }, data })
            : await tx.productImage.create({ data });
          if (previous) await enqueue(tx, previous.storageKey);
          await tx.imageCleanup.delete({ where: { storageKey: key } });
          return { image, oldKey: previous?.storageKey };
        },
        { timeout: 30000 },
      );
      if (result.oldKey) await this.cleanup(result.oldKey);
      return result.image;
    } catch (error) {
      await this.cleanup(key);
      throw error;
    }
  }

  async remove(productId: string, imageId: string) {
    const key = await this.db.$transaction(async (tx) => {
      await lockProduct(tx, productId);
      const image = await tx.productImage.delete({
        where: { id: imageId, productId },
      });
      await enqueue(tx, image.storageKey);
      return image.storageKey;
    });
    await this.cleanup(key);
  }

  async reorder(productId: string, input: unknown) {
    const { imageIds } = reorderSchema.parse(input);
    return this.db.$transaction(async (tx) => {
      await lockProduct(tx, productId);
      const images = await tx.productImage.findMany({ where: { productId } });
      if (
        images.length !== imageIds.length ||
        images.some((img) => !imageIds.includes(img.id))
      )
        throw new BadRequestException("Include every image exactly once.");
      // Keep stable IDs while applying a permutation under the unique position constraint.
      await tx.productImage.deleteMany({ where: { productId } });
      if (images.length)
        await tx.productImage.createMany({
          data: images.map((img) => ({
            ...img,
            position: imageIds.indexOf(img.id) + 1,
          })),
        });
      return tx.productImage.findMany({
        where: { productId },
        orderBy: { position: "asc" },
      });
    });
  }

  async path(key: string) {
    const path = this.files.path(key);
    if (
      !(await this.db.productImage.findFirst({
        where: { storageKey: key },
        select: { id: true },
      }))
    )
      throw new NotFoundException();
    return path;
  }
}
