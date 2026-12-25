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
import { Prisma } from "@prisma/client";
import { contains, listQuery, readList, slice } from "../common/list-query";
import { PrismaService } from "../common/prisma.service";
import { dateRange } from "../domain/inputs";
import {
  adInput,
  adMetrics,
  dayKey,
  dayStart,
  expenseInput,
  parse,
  rangeFilter,
} from "./finance";

function amountSearch(q: string) {
  const amount = /^\d{1,10}$/.test(q) ? Number(q) : null;
  return amount !== null && amount <= 2147483647 ? { amount } : undefined;
}

@Controller("expenses")
export class ExpenseController {
  constructor(private readonly db: PrismaService) {}

  @Get()
  list(@Query() raw: unknown) {
    const query = parse(listQuery, raw);
    const { from, to } = parse(dateRange, raw);
    const amount = amountSearch(query.q);
    const where: Prisma.ExpenseWhereInput = {
      expenseDate: rangeFilter(from, to),
      OR: query.q
        ? [{ description: contains(query.q) }, ...(amount ? [amount] : [])]
        : undefined,
    };
    return readList(
      this.db,
      query,
      this.db.expense.findMany({
        ...slice(query),
        where,
        orderBy: [{ expenseDate: "desc" }, { id: "asc" }],
      }),
      this.db.expense.count({ where }),
      (rows) =>
        rows.map((row) => ({ ...row, expenseDate: dayKey(row.expenseDate) })),
    );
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
  list(@Query() raw: unknown) {
    const query = parse(listQuery, raw);
    const { from, to } = parse(dateRange, raw);
    const match = contains(query.q);
    const amount = amountSearch(query.q);
    const where: Prisma.AdvertisingExpenseWhereInput = {
      expenseDate: rangeFilter(from, to),
      OR: query.q
        ? [
            { campaignName: match },
            { adName: match },
            ...(amount ? [amount] : []),
          ]
        : undefined,
    };
    return readList(
      this.db,
      query,
      this.db.advertisingExpense.findMany({
        ...slice(query),
        where,
        orderBy: [{ expenseDate: "desc" }, { id: "asc" }],
      }),
      this.db.advertisingExpense.count({ where }),
      (rows) =>
        rows.map((row) => ({
          ...row,
          expenseDate: dayKey(row.expenseDate),
          ...adMetrics(row),
        })),
    );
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
