import {
  ArgumentsHost,
  Catch,
  ExceptionFilter,
  HttpException,
  Logger,
} from "@nestjs/common";
import { Prisma } from "@prisma/client";
import { Response } from "express";
import { ZodError } from "zod";

const codes: Record<number, string> = {
  400: "VALIDATION_ERROR",
  401: "AUTH_REQUIRED",
  403: "FORBIDDEN",
  404: "RESOURCE_NOT_FOUND",
  409: "CONFLICT",
  413: "UPLOAD_TOO_LARGE",
  429: "RATE_LIMIT_EXCEEDED",
  503: "UNAVAILABLE",
};

@Catch()
export class ApiErrorFilter implements ExceptionFilter {
  catch(error: unknown, host: ArgumentsHost) {
    const res = host.switchToHttp().getResponse<Response>();
    let status = 500;
    let payload: Record<string, unknown> = { message: "Request failed." };
    if (error instanceof HttpException) {
      status = error.getStatus();
      const body = error.getResponse();
      payload = typeof body === "string" ? { message: body } : { ...body };
    } else if (error instanceof ZodError) {
      status = 400;
      payload = {
        message: "Invalid request.",
        details: error.issues.map(({ path, message }) => ({ path, message })),
      };
    } else if (error instanceof Prisma.PrismaClientKnownRequestError) {
      if (error.code === "P2025") {
        status = 404;
        payload = { message: "Record does not exist." };
      } else if (error.code === "P2002") {
        status = 409;
        payload = { message: "A record with these values already exists." };
      }
    }
    if (status >= 500)
      Logger.error(
        JSON.stringify({
          event: "request_error",
          status,
          requestId: res.locals.requestId,
        }),
      );
    res.status(status).json({
      statusCode: status,
      code: codes[status] ?? "INTERNAL_ERROR",
      ...payload,
      requestId: res.locals.requestId,
    });
  }
}
