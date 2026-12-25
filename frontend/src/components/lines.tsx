import { useId } from "react";
import { Plus, Trash2 } from "lucide-react";
import { useList } from "../lib/api";
import type { FormErrors } from "../lib/form-validation";
import { skuLabel } from "../lib/sku-label";
import type { Sku } from "../types";
import { Button } from "./ui/button";
import { Field, FieldError, Load } from "./common";
export type LineInput = {
  skuId: string;
  sku?: Sku;
  quantity?: number | string;
  unitSalePrice?: number | string;
  orderedQuantity?: number | string;
  receivedQuantity?: number | string;
  unitCost?: number | string;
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
  errors = {},
  errorPath = "items",
}: {
  rows: LineInput[];
  setRows: (rows: LineInput[]) => void;
  receipt?: boolean;
  received?: boolean;
  errors?: FormErrors;
  errorPath?: string;
}) {
  const id = useId();
  const skus = useList<Sku>("/skus", true);
  const update = (i: number, values: Partial<LineInput>) =>
    setRows(rows.map((r, n) => (n === i ? { ...r, ...values } : r)));
  return (
    <section>
      <h3>Sản phẩm</h3>
      <Load loading={skus.isPending} error={skus.error} />
      {errors[errorPath] && <FieldError message={errors[errorPath]} />}
      {rows.map((r, i) => (
        <div className="line" key={i}>
          <label>
            <span id={`${id}-${i}-label`}>Sản phẩm - màu sắc - kích thước</span>
            <select
              aria-labelledby={`${id}-${i}-label`}
              aria-required="true"
              aria-invalid={!!errors[`${errorPath}.${i}.skuId`] || undefined}
              aria-describedby={
                errors[`${errorPath}.${i}.skuId`]
                  ? `${id}-${i}-error`
                  : undefined
              }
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
            {errors[`${errorPath}.${i}.skuId`] && (
              <FieldError
                id={`${id}-${i}-error`}
                message={errors[`${errorPath}.${i}.skuId`]}
              />
            )}
          </label>
          <div className="fields">
            {receipt ? (
              <>
                <Field
                  label="Số lượng"
                  type="number"
                  min={received ? 0 : 1}
                  required
                  error={
                    errors[
                      `${errorPath}.${i}.${received ? "receivedQuantity" : "orderedQuantity"}`
                    ]
                  }
                  value={
                    (received ? r.receivedQuantity : r.orderedQuantity) ?? ""
                  }
                  change={(v) => {
                    const quantity = Number(v);
                    update(
                      i,
                      received
                        ? {
                            orderedQuantity:
                              Number.isInteger(quantity) &&
                              quantity > 0 &&
                              quantity <= 2_147_483_647
                                ? v
                                : (r.orderedQuantity ?? 1),
                            receivedQuantity: v,
                          }
                        : { orderedQuantity: v },
                    );
                  }}
                />
                <Field
                  label="Giá nhập (₫)"
                  type="number"
                  min={0}
                  required
                  error={errors[`${errorPath}.${i}.unitCost`]}
                  value={r.unitCost ?? ""}
                  change={(v) => update(i, { unitCost: v })}
                />
              </>
            ) : (
              <>
                <Field
                  label="Số lượng"
                  type="number"
                  min={1}
                  required
                  error={errors[`${errorPath}.${i}.quantity`]}
                  value={r.quantity ?? ""}
                  change={(v) => update(i, { quantity: v })}
                />
                <Field
                  label="Giá bán (₫)"
                  type="number"
                  min={0}
                  required
                  error={errors[`${errorPath}.${i}.unitSalePrice`]}
                  value={r.unitSalePrice ?? ""}
                  change={(v) => update(i, { unitSalePrice: v })}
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
