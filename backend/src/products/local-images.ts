import { BadRequestException, Injectable } from "@nestjs/common";
import { randomUUID } from "node:crypto";
import { mkdir, rm, statfs, writeFile } from "node:fs/promises";
import { extname, join, resolve } from "node:path";
import sharp from "sharp";

const stagingDiskReserve = 256n * 1024n * 1024n;

export function maxUploadBytes() {
  const mb = Number(process.env.MAX_PRODUCT_IMAGE_SIZE_MB || 8);
  if (!Number.isInteger(mb) || mb < 1 || mb > 32)
    throw new Error("Image size limit must be 1–32 MB.");
  return mb * 1024 * 1024;
}

const formats = {
  jpeg: { mime: "image/jpeg", ext: [".jpg", ".jpeg"] },
  png: { mime: "image/png", ext: [".png"] },
  webp: { mime: "image/webp", ext: [".webp"] },
};

export async function decodeImage(file: Express.Multer.File | undefined) {
  if (!file?.buffer?.length || file.buffer.length > maxUploadBytes())
    throw new BadRequestException("Invalid image size.");
  try {
    const image = sharp(file.buffer, {
      limitInputPixels: 20_000_000,
      failOn: "warning",
    });
    const { format, pages } = await image.metadata();
    if (
      !(format === "jpeg" || format === "png" || format === "webp") ||
      (pages && pages > 1)
    )
      throw Error();
    const expected = formats[format];
    if (
      file.mimetype !== expected.mime ||
      !expected.ext.includes(extname(file.originalname).toLowerCase())
    )
      throw Error();
    const oriented = image.rotate();
    const encoder =
      format === "jpeg"
        ? oriented.jpeg({ quality: 97 })
        : format === "webp"
          ? oriented.webp({ lossless: true })
          : oriented.png();
    const buffer = await encoder.toBuffer();
    return { key: randomUUID() + expected.ext[0], buffer };
  } catch {
    throw new BadRequestException(
      "Provide a valid single-frame JPEG, PNG or WebP image of at most 20 megapixels.",
    );
  }
}

@Injectable()
export class LocalImages {
  readonly directory = resolve(
    process.env.UPLOAD_STORAGE_PATH || "./storage/uploads",
  );

  path(key: string) {
    if (!/^[a-f0-9-]{36}\.(jpg|png|webp)$/.test(key))
      throw new BadRequestException("Invalid image key.");
    return join(this.directory, key);
  }

  async canStage(bytes: number) {
    await mkdir(this.directory, { recursive: true });
    const { bavail, bsize } = await statfs(this.directory, { bigint: true });
    const neededBlocks = (BigInt(bytes) + bsize - 1n) / bsize;
    return (bavail - neededBlocks) * bsize >= stagingDiskReserve;
  }

  async write(key: string, data: Buffer) {
    await mkdir(this.directory, { recursive: true });
    await writeFile(this.path(key), data, { flag: "wx" });
  }

  remove(key: string) {
    return rm(this.path(key), { force: true });
  }
}
