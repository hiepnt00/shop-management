import "reflect-metadata";
import {
  Controller,
  Get,
  Module,
  ServiceUnavailableException,
} from "@nestjs/common";
import { NestFactory } from "@nestjs/core";
import { NestExpressApplication } from "@nestjs/platform-express";
import { randomUUID } from "node:crypto";
import type { NextFunction, Request, Response } from "express";
import { AuthModule, Public } from "./auth/auth.module";
import { DatabaseModule, PrismaService } from "./common/prisma.service";
import { ApiErrorFilter } from "./common/api-error.filter";
import { DomainModule } from "./domain/domain.module";
import { ProductsModule } from "./products/products.module";
import { ReportingModule } from "./reporting/reporting.module";

@Controller("health")
class HealthController {
  constructor(private readonly db: PrismaService) {}
  @Public()
  @Get()
  async health() {
    try {
      await this.db.$queryRaw`SELECT 1`;
    } catch {
      throw new ServiceUnavailableException("Database unavailable.");
    }
    return { status: "ok" };
  }
}

@Module({
  imports: [
    DatabaseModule,
    AuthModule,
    ProductsModule,
    DomainModule,
    ReportingModule,
  ],
  controllers: [HealthController],
})
class AppModule {}

async function main() {
  const app = await NestFactory.create<NestExpressApplication>(AppModule);
  app.setGlobalPrefix("api/v1");
  app.disable("x-powered-by");
  if (process.env.TRUST_PROXY === "true") app.set("trust proxy", 1);
  app.use((_req: Request, res: Response, next: NextFunction) => {
    res.locals.requestId = randomUUID();
    res.set({
      "X-Request-Id": res.locals.requestId,
      "X-Content-Type-Options": "nosniff",
      "Cache-Control": "no-store",
    });
    next();
  });
  const origin =
    process.env.CORS_ORIGIN ||
    process.env.FRONTEND_URL ||
    "http://localhost:5173";
  if (origin !== new URL(origin).origin)
    throw new Error("CORS_ORIGIN must be a single exact origin.");
  app.enableCors({
    origin,
    credentials: true,
    allowedHeaders: ["Content-Type", "X-Requested-With"],
  });
  app.useGlobalFilters(new ApiErrorFilter());
  app.enableShutdownHooks();
  await app.listen(Number(process.env.APP_PORT || 3000), "0.0.0.0");
}
void main().catch(() => {
  console.error(
    "API startup failed. Check database connectivity, migrations and environment configuration.",
  );
  process.exitCode = 1;
  process.exit(1);
});
