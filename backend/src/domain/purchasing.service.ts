import { Injectable } from "@nestjs/common";
import { randomUUID } from "node:crypto";
import { z } from "zod";
import {
  confirmation,
  conflict,
  input,
  paging,
  receipt,
  slice,
} from "./inputs";
import {
  exactTotal,
  InventoryReconciliationService,
  missing,
  receiptInclude,
  Tx,
} from "./store";

@Injectable()
export class PurchasingService {
  constructor(private readonly store: InventoryReconciliationService) {}
  list(query: unknown) {
    return this.store.db.purchaseReceipt.findMany({
      ...slice(input(paging, query)),
      include: receiptInclude,
      orderBy: [{ createdAt: "desc" }, { id: "asc" }],
    });
  }
  async get(id: string, tx: Tx = this.store.db) {
    return (
      (await tx.purchaseReceipt.findUnique({
        where: { id },
        include: receiptInclude,
      })) ?? missing()
    );
  }
  create(raw: unknown) {
    const { lines, ...data } = input(receipt, raw);
    return this.store.write(async (tx) => {
      exactTotal(
        lines,
        (l) => l.orderedQuantity,
        (l) => l.unitCost,
      );
      await this.store.activeSkus(
        tx,
        lines.map((l) => l.skuId),
      );
      return tx.purchaseReceipt.create({
        data: {
          ...data,
          receiptCode: "PN-" + randomUUID(),
          lines: { create: lines },
        },
        include: receiptInclude,
      });
    });
  }
  edit(id: string, raw: unknown) {
    const { lines, ...data } = input(receipt.partial(), raw);
    return this.store.write(async (tx) => {
      const old = await this.get(id, tx);
      await tx.purchaseReceipt.update({ where: { id }, data });
      if (!lines) return this.get(id, tx);
      exactTotal(
        lines,
        (l) => l.orderedQuantity,
        (l) => l.unitCost,
      );
      await this.store.activeSkus(
        tx,
        lines.map((l) => l.skuId),
        old.lines.map((l) => l.skuId),
      );
      const unused = [...old.lines];
      const changed = new Set<string>();
      const replay = new Set<string>();
      for (const line of lines) {
        const index = unused.findIndex((l) => l.skuId === line.skuId);
        const prior = index < 0 ? undefined : unused.splice(index, 1)[0];
        const saved = prior
          ? await tx.purchaseReceiptLine.update({
              where: { id: prior.id },
              data: line,
            })
          : await tx.purchaseReceiptLine.create({
              data: { ...line, receiptId: id },
            });
        if (
          old.receivedAt &&
          (prior?.receivedQuantity !== line.receivedQuantity ||
            prior?.unitCost !== line.unitCost)
        ) {
          changed.add(line.skuId);
          if (prior?.receivedQuantity !== line.receivedQuantity)
            replay.add(line.skuId);
          await this.syncLot(tx, saved, old.receivedAt);
        }
      }
      for (const line of unused) {
        await tx.purchaseReceiptLine.delete({ where: { id: line.id } });
        if (old.receivedAt && line.receivedQuantity) {
          changed.add(line.skuId);
          replay.add(line.skuId);
        }
      }
      await this.store.reconcile(tx, [...changed], [...replay]);
      return this.get(id, tx);
    });
  }
  confirm(id: string, raw: unknown) {
    const data = input(confirmation, raw ?? {});
    return this.store.write(async (tx) => {
      const r = await this.get(id, tx);
      if (r.status !== "DRAFT")
        conflict(
          "RECEIPT_ALREADY_CONFIRMED",
          "Receipt has already been confirmed.",
        );
      exactTotal(
        r.lines,
        (l) => l.orderedQuantity,
        (l) => l.unitCost,
      );
      const receivedAt = new Date();
      const actuals = new Map(
        data.lines?.map((l) => [l.id, l.receivedQuantity]),
      );
      if (
        data.lines &&
        (data.lines.length !== r.lines.length ||
          r.lines.some((l) => !actuals.has(l.id)))
      ) {
        conflict(
          "VALIDATION_ERROR",
          "Specify the actual quantity once for every line.",
        );
      }
      for (const line of r.lines) {
        const receivedQuantity = actuals.get(line.id) ?? line.receivedQuantity;
        if (receivedQuantity > line.orderedQuantity)
          conflict("VALIDATION_ERROR", "Received quantity exceeds ordered.");
        await tx.purchaseReceiptLine.update({
          where: { id: line.id },
          data: { receivedQuantity },
        });
        await this.syncLot(tx, { ...line, receivedQuantity }, receivedAt);
      }
      await tx.purchaseReceipt.update({
        where: { id },
        data: { status: "RECEIVED", receivedAt },
      });
      await this.store.reconcile(
        tx,
        r.lines.map((l) => l.skuId),
      );
      return this.get(id, tx);
    });
  }
  private async syncLot(
    tx: Tx,
    line: z.infer<typeof receipt>["lines"][number] & { id: string },
    receivedAt: Date,
  ) {
    const where = { receiptLineId: line.id };
    if (!line.receivedQuantity) {
      await tx.stockLot.deleteMany({ where });
      return;
    }
    const data = {
      skuId: line.skuId,
      receivedQuantity: line.receivedQuantity,
      remainingQuantity: line.receivedQuantity,
      unitCost: line.unitCost,
      receivedAt,
    };
    await tx.stockLot.upsert({
      where,
      create: { ...where, ...data },
      update: data,
    });
  }
}
