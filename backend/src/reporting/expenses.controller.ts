import {
  Body,
  Controller,
  Delete,
  Get,
  NotFoundException,
  Param,
  Patch,
  Post,
  Query,
} from "@nestjs/common";
import { z } from "zod";
import { PrismaService } from "../common/prisma.service";
import {
  adInput,
  adMetrics,
  dayKey,
  dayStart,
  expenseInput,
  parse,
  rangeFilter,
} from "./finance";

function pagination(page?: string, limit?: string) {
  const p = parse(z.coerce.number().int().min(1).max(1000000), page ?? 1);
  const take = parse(z.coerce.number().int().min(1).max(500), limit ?? 100);
  return { skip: (p - 1) * take, take };
}

@Controller("expenses")
export class ExpenseController {
  constructor(private readonly db: PrismaService) {}

  @Get()
  async list(
    @Query("from") from?: string,
    @Query("to") to?: string,
    @Query("page") page?: string,
    @Query("limit") limit?: string,
  ) {
    const rows = await this.db.expense.findMany({
      ...pagination(page, limit),
      where: { expenseDate: rangeFilter(from, to) },
      orderBy: [{ expenseDate: "desc" }, { id: "asc" }],
    });
    return rows.map((row) => ({
      ...row,
      expenseDate: dayKey(row.expenseDate),
    }));
  }
  @Post()
  create(@Body() body: unknown) {
    const data = parse(expenseInput, body);
    return this.db.expense.create({
      data: { ...data, expenseDate: dayStart(data.expenseDate) },
    });
  }
  @Patch(":id")
  edit(@Param("id") id: string, @Body() body: unknown) {
    const data = parse(expenseInput.partial(), body);
    return this.db.expense.update({
      where: { id, sourceType: "MANUAL" },
      data: {
        ...data,
        expenseDate: data.expenseDate ? dayStart(data.expenseDate) : undefined,
      },
    });
  }
  @Delete(":id")
  async remove(@Param("id") id: string) {
    const { count } = await this.db.expense.deleteMany({
      where: { id, sourceType: "MANUAL" },
    });
    if (!count) throw new NotFoundException("Manual expense not found");
    return { id };
  }
}

@Controller("advertising-expenses")
export class AdvertisingController {
  constructor(private readonly db: PrismaService) {}

  @Get()
  async list(
    @Query("from") from?: string,
    @Query("to") to?: string,
    @Query("page") page?: string,
    @Query("limit") limit?: string,
  ) {
    const rows = await this.db.advertisingExpense.findMany({
      ...pagination(page, limit),
      where: { expenseDate: rangeFilter(from, to) },
      orderBy: [{ expenseDate: "desc" }, { id: "asc" }],
    });
    return rows.map((row) => ({
      ...row,
      expenseDate: dayKey(row.expenseDate),
      ...adMetrics(row),
    }));
  }
  @Post()
  create(@Body() body: unknown) {
    const data = parse(adInput, body);
    adMetrics(data);
    return this.db.advertisingExpense.create({
      data: { ...data, expenseDate: dayStart(data.expenseDate) },
    });
  }
  @Patch(":id")
  edit(@Param("id") id: string, @Body() body: unknown) {
    const data = parse(adInput.partial(), body);
    return this.db.$transaction(async (tx) => {
      const updated = await tx.advertisingExpense.update({
        where: { id },
        data: {
          ...data,
          expenseDate: data.expenseDate
            ? dayStart(data.expenseDate)
            : undefined,
        },
      });
      adMetrics(updated);
      return updated;
    });
  }
  @Delete(":id")
  remove(@Param("id") id: string) {
    return this.db.advertisingExpense.delete({
      where: { id },
      select: { id: true },
    });
  }
}
