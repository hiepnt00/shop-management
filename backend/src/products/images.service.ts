import {
  BadRequestException,
  ConflictException,
  HttpException,
  Injectable,
  Logger,
  NotFoundException,
  OnApplicationBootstrap,
  OnModuleDestroy,
} from "@nestjs/common";
import { Prisma } from "@prisma/client";
import { PrismaService } from "../common/prisma.service";
import {
  type GalleryImage,
  type SavedImage,
  reorderSchema,
  slotSchema,
} from "./catalog-input";
import { lockSkuProduct } from "./catalog-locks";
import { decodeImage, LocalImages } from "./local-images";

const stagingPrefix = "stage:";
const stagingLifetime = 60 * 60 * 1000;
const stagingCapacity = 2500;
const stagingLock = 81214592;

function imageData(skuId: string, position: number, storageKey: string) {
  return {
    skuId,
    position,
    storageKey,
    publicUrl: "/api/v1/product-images/" + storageKey,
  };
}

function stagingUnavailable() {
  return new ConflictException({
    code: "IMAGE_UPLOAD_UNAVAILABLE",
    message: "An image upload is no longer available. Upload it again.",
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
          OR: [
            {
              storageKey: { startsWith: stagingPrefix },
              createdAt: { lte: new Date(Date.now() - stagingLifetime) },
            },
            {
              storageKey: { not: { startsWith: stagingPrefix } },
              createdAt: { lt: new Date(Date.now() - 300000) },
            },
          ],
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

  private async cleanup(jobKey: string) {
    try {
      await this.db.$transaction(async (tx) => {
        const jobs =
          await tx.$queryRaw`SELECT "storageKey" FROM "ImageCleanup" WHERE "storageKey" = ${jobKey} FOR UPDATE`;
        if (!Array.isArray(jobs) || !jobs.length) return;
        const storageKey = jobKey.startsWith(stagingPrefix)
          ? jobKey.slice(stagingPrefix.length)
          : jobKey;
        if (!(await tx.skuImage.count({ where: { storageKey } })))
          await this.files.remove(storageKey);
        await tx.imageCleanup.delete({ where: { storageKey: jobKey } });
      });
    } catch {
      Logger.warn("Image cleanup deferred for retry.");
    }
  }

  async stage(file?: Express.Multer.File) {
    const { key, buffer } = await decodeImage(file);
    const jobKey = stagingPrefix + key;
    await this.db.$transaction(async (tx) => {
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(${stagingLock}::bigint)`;
      const pending = await tx.imageCleanup.count({
        where: { storageKey: { startsWith: stagingPrefix } },
      });
      if (pending >= stagingCapacity)
        throw new HttpException(
          {
            code: "IMAGE_STAGING_LIMIT_EXCEEDED",
            message:
              "Too many image uploads are pending. Save an open product form or try again later.",
          },
          429,
        );
      await tx.imageCleanup.create({ data: { storageKey: jobKey } });
    });
    try {
      await this.db.$transaction(
        async (tx) => {
          // Serialize the free-space check and write across staging requests.
          await tx.$executeRaw`SELECT pg_advisory_xact_lock(${stagingLock}::bigint)`;
          const jobs = await tx.$queryRaw<{ storageKey: string }[]>`
            SELECT "storageKey" FROM "ImageCleanup"
            WHERE "storageKey" = ${jobKey} FOR UPDATE`;
          if (!jobs.length) throw stagingUnavailable();
          if (!(await this.files.canStage(buffer.length)))
            throw new HttpException(
              {
                code: "IMAGE_STORAGE_INSUFFICIENT",
                message:
                  "There is not enough storage for another image upload.",
              },
              507,
            );
          await this.files.write(key, buffer);
        },
        { timeout: 30000 },
      );
      return { uploadToken: key };
    } catch (error) {
      await this.cleanup(jobKey);
      throw error;
    }
  }

  async claimStaged(tx: Prisma.TransactionClient, tokens: string[]) {
    if (!tokens.length) return;
    const keys = new Set(tokens.map((token) => stagingPrefix + token));
    if (keys.size !== tokens.length)
      throw new BadRequestException("Use each upload token only once.");
    const jobs = await tx.$queryRaw<{ storageKey: string }[]>`
      SELECT "storageKey" FROM "ImageCleanup"
      WHERE "storageKey" IN (${Prisma.join([...keys])})
        AND "createdAt" > ${new Date(Date.now() - stagingLifetime)}
      ORDER BY "storageKey" FOR UPDATE`;
    if (jobs.length !== keys.size) throw stagingUnavailable();
    await tx.imageCleanup.deleteMany({
      where: { storageKey: { in: [...keys] } },
    });
  }

  async syncGallery(
    tx: Prisma.TransactionClient,
    skuId: string,
    desired: GalleryImage[],
    expected?: SavedImage[],
  ) {
    const current = await tx.skuImage.findMany({ where: { skuId } });
    if (
      expected &&
      (current.length !== expected.length ||
        current.some(
          (image) =>
            !expected.some(
              ({ id, position, publicUrl }) =>
                id === image.id &&
                position === image.position &&
                publicUrl === image.publicUrl,
            ),
        ))
    )
      throw new ConflictException({
        code: "IMAGE_GALLERY_CHANGED",
        message: "The saved gallery changed. Reload the product and try again.",
      });

    const retained = new Map<string, number>();
    const additions: Prisma.SkuImageCreateManyInput[] = [];
    for (const image of desired) {
      if ("imageId" in image) {
        if (!current.some(({ id }) => id === image.imageId))
          throw new BadRequestException(
            "An image does not belong to this SKU.",
          );
        retained.set(image.imageId, image.position);
      } else {
        additions.push(imageData(skuId, image.position, image.uploadToken));
      }
    }

    const changed = current.filter(
      ({ id, position }) => retained.get(id) !== position,
    );
    const displaced: string[] = [];
    for (const image of changed) {
      const position = retained.get(image.id);
      if (position === undefined) displaced.push(image.storageKey);
      else additions.push({ ...image, position });
    }
    // Clear changed positions together so retained images can swap slots.
    if (changed.length)
      await tx.skuImage.deleteMany({
        where: { id: { in: changed.map(({ id }) => id) } },
      });
    if (additions.length) await tx.skuImage.createMany({ data: additions });
    return displaced;
  }

  async enqueueCleanup(tx: Prisma.TransactionClient, storageKeys: string[]) {
    if (!storageKeys.length) return;
    // Lock existing jobs too, in key order, when several SKUs share a file.
    const keys = [...new Set(storageKeys)].sort();
    await tx.$executeRaw`
      INSERT INTO "ImageCleanup" ("storageKey") VALUES ${Prisma.join(keys.map((key) => Prisma.sql`(${key})`))}
      ON CONFLICT ("storageKey") DO UPDATE SET "storageKey" = EXCLUDED."storageKey"`;
  }

  async cleanupDisplaced(storageKeys: string[]) {
    for (const key of new Set(storageKeys)) await this.cleanup(key);
  }

  async upload(skuId: string, input: unknown, file?: Express.Multer.File) {
    const { position } = slotSchema.parse(input);
    const { key, buffer } = await decodeImage(file);
    // Stage a durable cleanup job before touching storage, including for process crashes.
    await this.db.imageCleanup.create({ data: { storageKey: key } });
    try {
      const result = await this.db.$transaction(
        async (tx) => {
          await lockSkuProduct(tx, skuId);
          const staged = await tx.$queryRaw<
            unknown[]
          >`SELECT "storageKey" FROM "ImageCleanup" WHERE "storageKey" = ${key} FOR UPDATE`;
          if (!staged.length)
            throw new ConflictException("Please retry the upload.");
          const images = await tx.skuImage.findMany({
            where: { skuId },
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
          const data = imageData(skuId, slot, key);
          const image = previous
            ? await tx.skuImage.update({ where: { id: previous.id }, data })
            : await tx.skuImage.create({ data });
          if (previous) await this.enqueueCleanup(tx, [previous.storageKey]);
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

  async remove(skuId: string, imageId: string) {
    const key = await this.db.$transaction(async (tx) => {
      await lockSkuProduct(tx, skuId);
      const image = await tx.skuImage.delete({
        where: { id: imageId, skuId },
      });
      await this.enqueueCleanup(tx, [image.storageKey]);
      return image.storageKey;
    });
    await this.cleanup(key);
  }

  async reorder(skuId: string, input: unknown) {
    const { imageIds } = reorderSchema.parse(input);
    return this.db.$transaction(async (tx) => {
      await lockSkuProduct(tx, skuId);
      const images = await tx.skuImage.findMany({ where: { skuId } });
      if (
        images.length !== imageIds.length ||
        images.some((img) => !imageIds.includes(img.id))
      )
        throw new BadRequestException("Include every image exactly once.");
      // Keep stable IDs while applying a permutation under the unique position constraint.
      await tx.skuImage.deleteMany({ where: { skuId } });
      if (images.length)
        await tx.skuImage.createMany({
          data: images.map((img) => ({
            ...img,
            position: imageIds.indexOf(img.id) + 1,
          })),
        });
      return tx.skuImage.findMany({
        where: { skuId },
        orderBy: { position: "asc" },
      });
    });
  }

  async path(key: string) {
    const path = this.files.path(key);
    if (
      !(await this.db.skuImage.findFirst({
        where: { storageKey: key },
        select: { id: true },
      }))
    )
      throw new NotFoundException();
    return path;
  }
}
