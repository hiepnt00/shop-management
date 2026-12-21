import { useId, useState } from "react";
import { Plus } from "lucide-react";
import { useRead, useList, useWrite } from "../lib/api";
import { localDay, money } from "../lib/domain";
import { skuLabel } from "../lib/sku-label";
import { Empty, Field, Load, Panel, Save, Table } from "../components/common";
import { Button } from "../components/ui/button";
import { LineEditor, blankLine, type LineInput } from "../components/lines";
import type { Receipt, Stock } from "../types";
function ReceiptForm({ r, close }: { r?: Receipt; close: () => void }) {
  const formId = useId();
  const [supplier, setSupplier] = useState(r?.supplierName || ""),
    [day, setDay] = useState(localDay(r?.orderedAt)),
    [note, setNote] = useState(r?.note || ""),
    [paid, setPaid] = useState(r?.isPaid || false);
  const [rows, setRows] = useState<LineInput[]>(r?.lines || [blankLine(true)]);
  const w = useWrite(close);
  return (
    <Panel
      title={r ? r.receiptCode : "Tạo phiếu nhập"}
      onClose={close}
      footer={<Save form={formId} busy={w.isPending} />}
    >
      <form
        id={formId}
        onSubmit={(e) => {
          e.preventDefault();
          w.mutate({
            path: r ? "/purchase-receipts/" + r.id : "/purchase-receipts",
            method: r ? "PATCH" : "POST",
            body: {
              supplierName: supplier,
              orderedAt: day,
              isPaid: paid,
              note,
              lines: rows.map(
                ({ skuId, orderedQuantity, receivedQuantity, unitCost }) => ({
                  skuId,
                  orderedQuantity,
                  receivedQuantity,
                  unitCost,
                }),
              ),
            },
          });
        }}
      >
        {r?.status === "RECEIVED" && (
          <p className="notice">
            Sửa phiếu đã nhận sẽ tính lại giá vốn FIFO và lợi nhuận của các đơn
            liên quan.
          </p>
        )}
        <Field
          label="Nhà cung cấp"
          required
          value={supplier}
          change={setSupplier}
        />
        <Field
          label="Ngày đặt"
          type="date"
          required
          value={day}
          change={setDay}
        />
        <Field label="Ghi chú" value={note} change={setNote} />
        <label className="check">
          <input
            type="checkbox"
            checked={paid}
            onChange={(e) => setPaid(e.target.checked)}
          />
          Đã thanh toán
        </label>
        <LineEditor receipt rows={rows} setRows={setRows} />
        <Load loading={false} error={w.error} />
      </form>
    </Panel>
  );
}
function ReceiptEdit({ id, close }: { id: string; close: () => void }) {
  const q = useRead<Receipt>("/purchase-receipts/" + id);
  return q.data ? (
    <ReceiptForm r={q.data} close={close} />
  ) : (
    <Panel title="Phiếu nhập" onClose={close}>
      <Load loading={q.isPending} error={q.error} />
    </Panel>
  );
}
export function Receipts() {
  const q = useList<Receipt>("/purchase-receipts"),
    [id, edit] = useState(""),
    w = useWrite();
  return (
    <>
      <div className="toolbar">
        <span className="muted">Phiếu nhập hàng</span>
        <Button onClick={() => edit("new")}>
          <Plus size={16} />
          Tạo phiếu nhập
        </Button>
      </div>
      <Load loading={q.isPending || w.isPending} error={q.error || w.error} />
      {q.data && (
        <Table
          heads={["Mã phiếu", "Nhà cung cấp", "Ngày đặt", "Trạng thái", ""]}
        >
          {q.data.map((r) => (
            <tr key={r.id}>
              <td>
                <button className="link" onClick={() => edit(r.id)}>
                  {r.receiptCode}
                </button>
              </td>
              <td>{r.supplierName}</td>
              <td>{localDay(r.orderedAt)}</td>
              <td>
                <span className="tag">
                  {r.status === "RECEIVED" ? "Đã nhận" : "Bản nháp"}
                </span>
              </td>
              <td>
                {r.status === "DRAFT" && (
                  <Button
                    variant="outline"
                    disabled={w.isPending}
                    onClick={() => {
                      if (
                        window.confirm(
                          "Xác nhận nhập kho theo số lượng thực nhận đã lưu?",
                        )
                      )
                        w.mutate({
                          path: "/purchase-receipts/" + r.id + "/confirm",
                          body: {},
                        });
                    }}
                  >
                    Xác nhận nhận hàng
                  </Button>
                )}
              </td>
            </tr>
          ))}
        </Table>
      )}
      {q.data?.length === 0 && <Empty>Chưa có phiếu nhập</Empty>}
      {id === "new" ? (
        <ReceiptForm close={() => edit("")} />
      ) : (
        id && <ReceiptEdit id={id} close={() => edit("")} />
      )}
    </>
  );
}
interface Lot {
  id: string;
  receivedAt: string;
  receivedQuantity: number;
  remainingQuantity: number;
  unitCost: number;
}
interface Allocation {
  id: string;
  allocationKind: string;
  allocatedQuantity: number;
  unitCost: number;
  orderItem: { order: { customerName: string; orderDate: string } };
}
function StockDetail({ s, close }: { s: Stock; close: () => void }) {
  const path = "/inventory/skus/" + s.skuId;
  const lots = useList<Lot>(path + "/lots"),
    alloc = useList<Allocation>(path + "/allocations");
  return (
    <Panel title={skuLabel(s.sku)} onClose={close}>
      <h3>Lô nhập FIFO</h3>
      <Load loading={lots.isPending} error={lots.error} />
      {lots.data && (
        <Table heads={["Ngày nhập", "Thực nhận", "Còn lại", "Giá nhập"]}>
          {lots.data.map((l) => (
            <tr key={l.id}>
              <td>{localDay(l.receivedAt)}</td>
              <td>{l.receivedQuantity}</td>
              <td>{l.remainingQuantity}</td>
              <td>{money(l.unitCost)}</td>
            </tr>
          ))}
        </Table>
      )}
      <h3>Phân bổ theo đơn</h3>
      <Load loading={alloc.isPending} error={alloc.error} />
      {alloc.data && (
        <Table heads={["Người nhận", "Tình trạng", "SL", "Giá vốn / SP"]}>
          {alloc.data.map((a) => (
            <tr key={a.id}>
              <td>
                {a.orderItem.order.customerName}
                <small>{localDay(a.orderItem.order.orderDate)}</small>
              </td>
              <td>
                {a.allocationKind === "SHORTAGE" ? "Thiếu hàng" : "Đã phân bổ"}
              </td>
              <td>{a.allocatedQuantity}</td>
              <td>{money(a.unitCost)}</td>
            </tr>
          ))}
        </Table>
      )}
    </Panel>
  );
}
export function Inventory() {
  const q = useList<Stock>("/inventory/summary"),
    [selected, set] = useState<Stock | null>(null),
    [search, setSearch] = useState("");
  const list = q.data?.filter((s) =>
    (s.sku.skuCode + " " + skuLabel(s.sku))
      .toLowerCase()
      .includes(search.toLowerCase()),
  );
  return (
    <>
      <div className="toolbar">
        <input
          placeholder="Tìm SKU, sản phẩm…"
          aria-label="Tìm tồn kho"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
        />
      </div>
      <Load loading={q.isPending} error={q.error} />
      {list && (
        <Table
          heads={[
            "Sản phẩm",
            "Thực tế",
            "Giữ chỗ",
            "Khả dụng",
            "Thiếu",
            "Đang nhập",
          ]}
        >
          {list.map((s) => (
            <tr key={s.skuId}>
              <td>
                <button className="link" onClick={() => set(s)}>
                  {skuLabel(s.sku)}
                </button>
              </td>
              <td>{s.physical}</td>
              <td>{s.reserved}</td>
              <td>{s.available}</td>
              <td>
                <span className={"tag " + (s.shortage ? "amber" : "")}>
                  {s.shortage}
                </span>
              </td>
              <td>{s.incoming}</td>
            </tr>
          ))}
        </Table>
      )}
      {list?.length === 0 && <Empty>Chưa có SKU</Empty>}
      {selected && <StockDetail s={selected} close={() => set(null)} />}
    </>
  );
}
