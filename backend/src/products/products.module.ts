import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  Module,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  Query,
  Res,
  UploadedFile,
  UseInterceptors,
  NotFoundException,
} from "@nestjs/common";
import { FileInterceptor } from "@nestjs/platform-express";
import { Response } from "express";
import { CatalogService } from "./catalog.service";
import { ImagesService } from "./images.service";
import { LocalImages, maxUploadBytes } from "./local-images";

const uploadLimits = {
  files: 1,
  parts: 3,
  fields: 1,
  fieldSize: 16,
  fileSize: maxUploadBytes(),
};

@Controller()
class CatalogController {
  constructor(
    private readonly products: CatalogService,
    private readonly images: ImagesService,
  ) {}

  @Get("products")
  list(@Query() query: unknown) {
    return this.products.list(query);
  }

  @Get("products/:id")
  get(@Param("id", ParseUUIDPipe) id: string) {
    return this.products.get(id);
  }

  @Post("products")
  create(@Body() body: unknown) {
    return this.products.create(body);
  }

  @Patch("products/:id")
  edit(@Param("id", ParseUUIDPipe) id: string, @Body() body: unknown) {
    return this.products.update(id, body);
  }

  @Delete("products/:id")
  remove(@Param("id", ParseUUIDPipe) id: string) {
    return this.products.remove(id);
  }

  @Get("skus")
  skus(@Query() query: unknown) {
    return this.products.skus(query);
  }

  @Patch("skus/:id")
  editSku(@Param("id", ParseUUIDPipe) id: string, @Body() body: unknown) {
    return this.products.updateSku(id, body);
  }

  @Post("product-image-staging")
  @UseInterceptors(
    FileInterceptor("file", { limits: { ...uploadLimits, fields: 0 } }),
  )
  stage(@UploadedFile() file?: Express.Multer.File) {
    return this.images.stage(file);
  }

  @Post("skus/:id/images")
  @UseInterceptors(FileInterceptor("file", { limits: uploadLimits }))
  upload(
    @Param("id", ParseUUIDPipe) id: string,
    @Body() fields: unknown,
    @UploadedFile() file?: Express.Multer.File,
  ) {
    return this.images.upload(id, fields, file);
  }

  @Patch("skus/:id/images/reorder")
  reorder(@Param("id", ParseUUIDPipe) id: string, @Body() body: unknown) {
    return this.images.reorder(id, body);
  }

  @Delete("skus/:id/images/:imageId")
  @HttpCode(204)
  removeImage(
    @Param("id", ParseUUIDPipe) id: string,
    @Param("imageId", ParseUUIDPipe) imageId: string,
  ) {
    return this.images.remove(id, imageId);
  }

  @Get("product-images/:key")
  async image(@Param("key") key: string, @Res() res: Response) {
    const path = await this.images.path(key);
    await new Promise<void>((resolve, reject) =>
      res.sendFile(path, { cacheControl: false }, (err) =>
        err ? reject(new NotFoundException("Image unavailable.")) : resolve(),
      ),
    );
  }
}

@Module({
  controllers: [CatalogController],
  providers: [CatalogService, ImagesService, LocalImages],
})
export class ProductsModule {}
