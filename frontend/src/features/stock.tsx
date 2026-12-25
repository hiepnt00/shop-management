import { useEffect, useId, useState } from "react";
import { Plus } from "lucide-react";
import { z } from "zod";
import { useRead, usePagedList, useWrite } from "../lib/api";
import { localDay, money } from "../lib/domain";
import {
  optionalCalendarDate,
  optionalText,
  requiredText,
  useFormValidation,
  wholeNumber,
} from "../lib/form-validation";
import { skuLabel } from "../lib/sku-label";
import { Empty, Field, Load, Panel, Save, Table } from "../components/common";
import {
  ListPagination,
  ListSearch,
  useListControls,
  usePagination,
} from "../components/ListControls";
import { Button } from "../components/ui/button";
import { useConfirm } from "../components/ConfirmDialog";
import { LineEditor, blankLine, type LineInput } from "../components/lines";
import type { Receipt, Stock } from "../types";

const receiptLine = z.object({
  skuId: z.string().uuid("Chọn sản phẩm."),
  orderedQuantity: wholeNumber("Số lượng", { min: 1 }),
  unitCost: wholeNumber("Giá nhập"),
});
const receivedLine = receiptLine
  .extend({ receivedQuantity: wholeNumber("Số lượng") })
  .refine((line) => line.receivedQuantity <= line.orderedQuantity, {
    path: ["receivedQuantity"],
    message: "Số lượng thực nhận không được vượt quá số lượng đặt.",
  });

function receiptFields(received: boolean) {
  return z.object({
    supplierName: requiredText("Nhà cung cấp", 1000),
    orderedAt: optionalCalendarDate("Ngày đặt"),
    note: optionalText("Ghi chú", 4000),
    isPaid: z.boolean(),
    lines: z
      .array(received ? receivedLine : receiptLine)
      .min(1, "Thêm ít nhất một sản phẩm.")
      .max(200, "Chỉ được thêm tối đa 200 dòng sản phẩm."),
  });
}

function ReceiptForm({ r, close }: { r?: Receipt; close: () => void }) {
  const formId = useId();
  const { errors, validate } = useFormValidation();
  const received = r?.status === "RECEIVED";
  const [supplier, setSupplier] = useState(r?.supplierName || ""),
    [day, setDay] = useState(localDay(r?.orderedAt)),
    [note, setNote] = useState(r?.note || ""),
    [paid, setPaid] = useState(r?.isPaid || false);
  const [rows, setRows] = useState<LineInput[]>(r?.lines || [blankLine(true)]);
  const w = useWrite(close);
  return (
    <Panel
      title={r ? "Phiếu nhập · " + r.supplierName : "Tạo phiếu nhập"}
      onClose={close}
      footer={<Save form={formId} busy={w.isPending} />}
    >
      <form
        id={formId}
        noValidate
        onSubmit={(e) => {
          e.preventDefault();
          const values = validate(
            receiptFields(received),
            {
              supplierName: supplier,
              orderedAt: day,
              note,
              isPaid: paid,
              lines: rows,
            },
            e.currentTarget,
          );
          if (!values) return;
          w.mutate({
            path: r ? "/purchase-receipts/" + r.id : "/purchase-receipts",
            method: r ? "PATCH" : "POST",
            body: {
              ...values,
              ...(r
                ? {
                    expectedStatus: r.status,
                    expectedReceivedAt: r.receivedAt ?? null,
                  }
                : {}),
            },
          });
        }}
      >
        {received && (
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
          error={errors.supplierName}
        />
        <Field
          label="Ngày đặt"
          type="date"
          value={day}
          change={setDay}
          error={errors.orderedAt}
        />
        <Field
          label="Ghi chú"
          value={note}
          change={setNote}
          error={errors.note}
        />
        <label className="check">
          <input
            type="checkbox"
            checked={paid}
            onChange={(e) => setPaid(e.target.checked)}
          />
          Đã thanh toán
        </label>
        <LineEditor
          receipt
          received={received}
          rows={rows}
          setRows={setRows}
          errors={errors}
          errorPath="lines"
        />
        <Load loading={false} error={w.error} />
      </form>
    </Panel>
  );
}
function ReceiptEdit({ id, close }: { id: string; close: () => void }) {
  const q = useRead<Receipt>("/purchase-receipts/" + id, true);
  const [snapshot, setSnapshot] = useState<Receipt>();
  useEffect(() => {
    if (q.isFetchedAfterMount && q.isSuccess)
      setSnapshot((current) => current ?? q.data);
  }, [q.data, q.isFetchedAfterMount, q.isSuccess]);
  return snapshot ? (
    <ReceiptForm r={snapshot} close={close} />
  ) : (
    <Panel title="Phiếu nhập" onClose={close}>
      <Load loading={!q.error} error={q.error} />
    </Panel>
  );
}
export function Receipts() {
  const confirm = useConfirm();
  const { page, setPage, pageSize, setPageSize, search, setSearch, keyword } =
    useListControls();
  const q = usePagedList<Receipt>(
    "/purchase-receipts?q=" + encodeURIComponent(keyword),
    { page, pageSize },
  );
  const [id, edit] = useState(""),
    w = useWrite();
  async function changeReceiptStatus(r: Receipt) {
    const received = r.status === "RECEIVED";
    if (
      !(await confirm(
        received
          ? {
              title: "Chuyển phiếu về Chưa nhận",
              description:
                "Xác nhận phiếu này đã được đánh dấu nhận nhầm. Hệ thống sẽ bỏ số hàng từ phiếu khỏi tồn kho và tính lại phân bổ, giá vốn FIFO.",
              confirmLabel: "Đưa về Chưa nhận",
              danger: true,
            }
          : {
              title: "Xác nhận nhận hàng",
              description:
                "Xác nhận đã nhận đủ số lượng trên phiếu. Hệ thống sẽ nhập toàn bộ số hàng này vào kho.",
              confirmLabel: "Xác nhận nhận đủ hàng",
            },
      ))
    )
      return;
    w.mutate({
      path:
        "/purchase-receipts/" + r.id + (received ? "/unconfirm" : "/confirm"),
      body: received ? { expectedReceivedAt: r.receivedAt } : {},
    });
  }
  return (
    <>
      <div className="toolbar">
        <ListSearch
          label="Tìm phiếu nhập"
          placeholder="Tìm nhà cung cấp, sản phẩm, ghi chú…"
          value={search}
          onChange={setSearch}
        />
        <Button onClick={() => edit("new")}>
          <Plus size={16} />
          Tạo phiếu nhập
        </Button>
      </div>
      <Load loading={q.isPending || w.isPending} error={q.error} />
      {!!q.data?.items.length && (
        <Table
          heads={[
            "Nhà cung cấp",
            "Ngày đặt",
            "Tổng số lượng",
            "Tổng tiền nhập",
            "Trạng thái",
            "",
          ]}
        >
          {q.data.items.map((r) => {
            const received = r.status === "RECEIVED";
            let quantity = 0;
            let cost = 0n;
            for (const line of r.lines) {
              const count = received
                ? line.receivedQuantity
                : line.orderedQuantity;
              quantity += count;
              cost += BigInt(count) * BigInt(line.unitCost);
            }
            return (
              <tr key={r.id}>
                <td>
                  <button className="link" onClick={() => edit(r.id)}>
                    {r.supplierName}
                  </button>
                </td>
                <td>{localDay(r.orderedAt)}</td>
                <td>{quantity.toLocaleString("vi-VN")}</td>
                <td>{money(cost.toString())}</td>
                <td>
                  <span className="tag">
                    {received ? "Đã nhận" : "Chưa nhận"}
                  </span>
                </td>
                <td className="table-actions">
                  <Button
                    variant={received ? "warning" : "success"}
                    aria-label={
                      received ? "Hoàn tác nhận hàng" : "Xác nhận nhận hàng"
                    }
                    disabled={w.isPending}
                    onClick={() => void changeReceiptStatus(r)}
                  >
                    {received ? "Hoàn tác" : "Nhận hàng"}
                  </Button>
                </td>
              </tr>
            );
          })}
        </Table>
      )}
      {q.data?.total === 0 && (
        <Empty>
          {keyword ? "Không tìm thấy phiếu nhập" : "Chưa có phiếu nhập"}
        </Empty>
      )}
      <ListPagination
        page={page}
        pageSize={pageSize}
        total={q.data?.total}
        onPageChange={setPage}
        onPageSizeChange={setPageSize}
        pending={q.isPending || q.isPlaceholderData}
      />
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
  const lotsPagination = usePagination();
  const allocationPagination = usePagination();
  const lots = usePagedList<Lot>(path + "/lots", lotsPagination);
  const alloc = usePagedList<Allocation>(
    path + "/allocations",
    allocationPagination,
  );
  return (
    <Panel title={skuLabel(s.sku)} onClose={close}>
      <h3>Lô nhập FIFO</h3>
      <Load loading={lots.isPending} error={lots.error} />
      {lots.data && (
        <Table heads={["Ngày nhập", "Thực nhận", "Còn lại", "Giá nhập"]}>
          {lots.data.items.map((l) => (
            <tr key={l.id}>
              <td>{localDay(l.receivedAt)}</td>
              <td>{l.receivedQuantity}</td>
              <td>{l.remainingQuantity}</td>
              <td>{money(l.unitCost)}</td>
            </tr>
          ))}
        </Table>
      )}
      <ListPagination
        label="Phân trang lô nhập"
        page={lotsPagination.page}
        pageSize={lotsPagination.pageSize}
        total={lots.data?.total}
        onPageChange={lotsPagination.setPage}
        onPageSizeChange={lotsPagination.setPageSize}
        pending={lots.isPending || lots.isPlaceholderData}
      />
      <h3>Phân bổ theo đơn</h3>
      <Load loading={alloc.isPending} error={alloc.error} />
      {alloc.data && (
        <Table heads={["Người nhận", "Tình trạng", "SL", "Giá vốn / SP"]}>
          {alloc.data.items.map((a) => (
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
      <ListPagination
        label="Phân trang phân bổ"
        page={allocationPagination.page}
        pageSize={allocationPagination.pageSize}
        total={alloc.data?.total}
        onPageChange={allocationPagination.setPage}
        onPageSizeChange={allocationPagination.setPageSize}
        pending={alloc.isPending || alloc.isPlaceholderData}
      />
    </Panel>
  );
}
export function Inventory() {
  const { page, setPage, pageSize, setPageSize, search, setSearch, keyword } =
    useListControls();
  const [selected, set] = useState<Stock | null>(null);
  const q = usePagedList<Stock>(
    "/inventory/summary?q=" + encodeURIComponent(keyword),
    { page, pageSize },
  );
  const list = q.data?.items;
  return (
    <>
      <div className="toolbar">
        <ListSearch
          label="Tìm tồn kho"
          placeholder="Tìm sản phẩm, màu, kích cỡ, SKU…"
          value={search}
          onChange={setSearch}
        />
      </div>
      <Load loading={q.isPending} error={q.error} />
      {!!list?.length && (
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
      {q.data?.total === 0 && (
        <Empty>{keyword ? "Không tìm thấy biến thể" : "Chưa có SKU"}</Empty>
      )}
      <ListPagination
        page={page}
        pageSize={pageSize}
        total={q.data?.total}
        onPageChange={setPage}
        onPageSizeChange={setPageSize}
        pending={q.isPending || q.isPlaceholderData}
      />
      {selected && <StockDetail s={selected} close={() => set(null)} />}
    </>
  );
}
