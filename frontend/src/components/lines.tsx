import { Plus, Trash2 } from "lucide-react";
import { useList } from "../lib/api";
import { skuLabel } from "../lib/sku-label";
import type { Sku } from "../types";
import { Button } from "./ui/button";
import { Field, Load } from "./common";
export type LineInput = {
  skuId: string;
  sku?: Sku;
  quantity?: number;
  unitSalePrice?: number;
  orderedQuantity?: number;
  receivedQuantity?: number;
  unitCost?: number;
};
export const blankLine = (receipt: boolean, received = false): LineInput =>
  receipt
    ? {
        skuId: "",
        orderedQuantity: 1,
        receivedQuantity: received ? 1 : 0,
        unitCost: 0,
      }
    : { skuId: "", quantity: 1, unitSalePrice: 0 };
export function LineEditor({
  rows,
  setRows,
  receipt = false,
  received = false,
}: {
  rows: LineInput[];
  setRows: (rows: LineInput[]) => void;
  receipt?: boolean;
  received?: boolean;
}) {
  const skus = useList<Sku>("/skus", true);
  const update = (i: number, values: Partial<LineInput>) =>
    setRows(rows.map((r, n) => (n === i ? { ...r, ...values } : r)));
  return (
    <section>
      <h3>Sản phẩm</h3>
      <Load loading={skus.isPending} error={skus.error} />
      {rows.map((r, i) => (
        <div className="line" key={i}>
          <label>
            Sản phẩm - màu sắc - kích thước
            <select
              required
              value={r.skuId}
              onChange={(e) =>
                update(i, {
                  skuId: e.target.value,
                  sku: undefined,
                  ...(receipt
                    ? {}
                    : {
                        unitSalePrice:
                          skus.data?.find((s) => s.id === e.target.value)
                            ?.defaultSalePrice ?? 0,
                      }),
                })
              }
            >
              <option value="">Chọn sản phẩm</option>
              {r.skuId && !skus.data?.some((s) => s.id === r.skuId) && (
                <option value={r.skuId}>{skuLabel(r.sku)}</option>
              )}
              {skus.data?.map((s) => (
                <option key={s.id} value={s.id}>
                  {skuLabel(s)}
                </option>
              ))}
            </select>
          </label>
          <div className="fields">
            {receipt ? (
              <>
                <Field
                  label="Số lượng"
                  type="number"
                  min={received ? 0 : 1}
                  required
                  value={
                    (received ? r.receivedQuantity : r.orderedQuantity) ?? ""
                  }
                  change={(v) => {
                    const quantity = Number(v);
                    update(
                      i,
                      received
                        ? {
                            orderedQuantity: quantity || r.orderedQuantity || 1,
                            receivedQuantity: quantity,
                          }
                        : { orderedQuantity: quantity },
                    );
                  }}
                />
                <Field
                  label="Giá nhập (₫)"
                  type="number"
                  min={0}
                  required
                  value={r.unitCost ?? ""}
                  change={(v) => update(i, { unitCost: Number(v) })}
                />
              </>
            ) : (
              <>
                <Field
                  label="Số lượng"
                  type="number"
                  min={1}
                  required
                  value={r.quantity ?? ""}
                  change={(v) => update(i, { quantity: Number(v) })}
                />
                <Field
                  label="Giá bán (₫)"
                  type="number"
                  min={0}
                  required
                  value={r.unitSalePrice ?? ""}
                  change={(v) => update(i, { unitSalePrice: Number(v) })}
                />
              </>
            )}
            <Button
              variant="ghost"
              aria-label="Xóa dòng"
              disabled={rows.length === 1}
              onClick={() => setRows(rows.filter((_, n) => n !== i))}
            >
              <Trash2 size={16} />
            </Button>
          </div>
        </div>
      ))}
      <Button
        variant="outline"
        onClick={() => setRows([...rows, blankLine(receipt, received)])}
      >
        <Plus size={15} />
        Thêm dòng
      </Button>
    </section>
  );
}
