import { Fragment, useEffect, useId, useState, type ReactNode } from "react";
import {
  ArrowDown,
  ArrowRight,
  ArrowUp,
  Banknote,
  CalendarDays,
  Clock3,
  GripVertical,
  MapPin,
  NotebookPen,
  Package,
  Phone,
  Plus,
  RefreshCw,
  UserRound,
} from "lucide-react";
import { useList, usePagedList, useRead, useWrite } from "../lib/api";
import {
  canRestore,
  columns,
  isReturnCorrection,
  labels,
  localDay,
  money,
  nextStates,
  previewCod,
  recentOrderDays,
} from "../lib/domain";
import {
  DayRange,
  Empty,
  Field,
  Load,
  Panel,
  Save,
  Table,
} from "../components/common";
import { blankLine, LineEditor, type LineInput } from "../components/lines";
import { Button } from "../components/ui/button";
import {
  ListPagination,
  ListSearch,
  useListControls,
} from "../components/ListControls";
import type { Order, Shipping, Status } from "../types";
import { skuLabel } from "../lib/sku-label";
import { ProductThumbnail } from "../components/ProductThumbnail";
import { useOrderDrag } from "./useOrderDrag";
import "./order-status.css";

const orderDay = new Intl.DateTimeFormat("vi-VN", {
  timeZone: "Asia/Ho_Chi_Minh",
  day: "2-digit",
  month: "2-digit",
  year: "numeric",
});
const orderTime = new Intl.DateTimeFormat("vi-VN", {
  timeZone: "Asia/Ho_Chi_Minh",
  day: "2-digit",
  month: "2-digit",
  year: "numeric",
  hour: "2-digit",
  minute: "2-digit",
  hourCycle: "h23",
});
const shippingPayerLabels = { SHOP: "Cửa hàng", CUSTOMER: "Khách hàng" };
const maxShippingFee = 2_147_483_647;

function transitionOrder(
  write: ReturnType<typeof useWrite>,
  order: Order,
  status: Status,
  fee?: number,
) {
  const goodsBack = order.status === "IN_TRANSIT" && status === "NEW";
  const returnCorrection = isReturnCorrection(order.status, status);
  const deliveryCorrection =
    order.status === "DELIVERED" && status === "WAITING";
  write.mutate({
    path: "/orders/" + order.id + "/transition",
    body: {
      targetStatus: status,
      targetColumn: columns.find((c) => c.statuses.includes(status))?.key,
      expectedStatus: order.status,
      ...(goodsBack
        ? { goodsBackAtShop: true, expectedShippedAt: order.shipping.shippedAt }
        : {}),
      ...(returnCorrection
        ? { confirmReturnCorrection: true, expectedUpdatedAt: order.updatedAt }
        : {}),
      ...(deliveryCorrection
        ? {
            confirmDeliveryCorrection: true,
            expectedUpdatedAt: order.updatedAt,
          }
        : {}),
      ...(status === "RETURN_COMPLETED"
        ? { actualReturnShippingFee: fee }
        : {}),
    },
  });
}

function CardStatus({
  status,
  busy,
  change,
}: {
  status: Status;
  busy: boolean;
  change: () => void;
}) {
  const actions: Partial<Record<Status, string>> = {
    NEW: "Đổi trạng thái xác nhận",
    CONFIRMED: "Đổi trạng thái xác nhận",
    WAITING: "Bàn giao đơn cho vận chuyển",
    RETURNING: "Hoàn thành hoàn hàng",
  };
  const action = actions[status];
  return action ? (
    <button
      type="button"
      className="order-status-toggle"
      role="switch"
      aria-label={action}
      aria-checked={status === "CONFIRMED"}
      disabled={busy}
      onClick={change}
    >
      <span className="order-status-track" aria-hidden="true" />
      {labels[status]}
    </button>
  ) : (
    <span className="tag">{labels[status]}</span>
  );
}

function OrderForm({ order, close }: { order?: Order; close: () => void }) {
  const formId = useId();
  const [name, setName] = useState(order?.customerName || ""),
    [phone, setPhone] = useState(order?.phone || ""),
    [address, setAddress] = useState(order?.shippingAddress || "");
  const [note, setNote] = useState(order?.note || ""),
    [method, setMethod] = useState(order?.paymentMethod || "COD");
  const [channel, setChannel] = useState(order?.salesChannel || "");
  const [day, setDay] = useState(localDay(order?.orderDate)),
    [rows, setRows] = useState<LineInput[]>(order?.items || [blankLine(false)]);
  const write = useWrite(close);
  return (
    <Panel
      title={order ? "Sửa đơn · " + order.customerName : "Tạo đơn hàng"}
      onClose={close}
      footer={<Save form={formId} busy={write.isPending} />}
    >
      <form
        id={formId}
        onSubmit={(e) => {
          e.preventDefault();
          write.mutate({
            path: order ? "/orders/" + order.id : "/orders",
            method: order ? "PATCH" : "POST",
            body: {
              customerName: name,
              salesChannel: channel,
              phone,
              shippingAddress: address,
              note,
              paymentMethod: method,
              orderDate: day,
              items: rows.map(({ skuId, quantity, unitSalePrice }) => ({
                skuId,
                quantity,
                unitSalePrice,
              })),
            },
          });
        }}
      >
        <Field label="Người nhận" value={name} change={setName} required />
        <Field
          type="tel"
          label="Điện thoại"
          value={phone}
          change={setPhone}
          required
        />
        <Field
          label="Địa chỉ giao hàng"
          value={address}
          change={setAddress}
          required
        />
        <div className="fields">
          <Field
            type="date"
            label="Ngày đặt"
            value={day}
            change={setDay}
            required
          />
          <label>
            Thanh toán
            <select
              value={method}
              onChange={(e) =>
                setMethod(e.target.value as Order["paymentMethod"])
              }
            >
              <option value="COD">Thu hộ COD</option>
              <option value="PREPAID">Trả trước</option>
            </select>
          </label>
        </div>
        <Field label="Kênh bán hàng" value={channel} change={setChannel} />
        <Field label="Ghi chú" value={note} change={setNote} />
        <LineEditor rows={rows} setRows={setRows} />
        <Load loading={false} error={write.error} />
      </form>
    </Panel>
  );
}
function ShippingForm({ order, close }: { order: Order; close: () => void }) {
  const formId = useId();
  const codLabelId = useId();
  const [s, set] = useState(order.shipping);
  const [feeInput, setFeeInput] = useState(String(s.shippingFee ?? 0));
  const shippingFee = Number(feeInput);
  const shippingPayer = s.shippingPayer ?? "SHOP";
  const cod =
    Number.isInteger(shippingFee) &&
    shippingFee >= 0 &&
    shippingFee <= maxShippingFee
      ? money(previewCod(order, shippingFee, shippingPayer))
      : "—";
  const w = useWrite(close);
  return (
    <Panel
      title={"Vận chuyển · " + order.customerName}
      onClose={close}
      footer={<Save form={formId} busy={w.isPending} />}
    >
      <form
        id={formId}
        onSubmit={(e) => {
          e.preventDefault();
          w.mutate({
            path: "/orders/" + order.id + "/shipping",
            method: "PATCH",
            body: {
              carrierName: s.carrierName ?? undefined,
              trackingCode: s.trackingCode ?? undefined,
              shippingFee,
              shippingPayer,
              actualReturnShippingFee:
                order.status === "RETURN_COMPLETED"
                  ? (s.actualReturnShippingFee ?? undefined)
                  : undefined,
              note: s.note ?? undefined,
            },
          });
        }}
      >
        <Field
          label="Đơn vị vận chuyển"
          value={s.carrierName || ""}
          change={(v) => set({ ...s, carrierName: v })}
        />
        <Field
          label="Mã vận đơn"
          value={s.trackingCode || ""}
          change={(v) => set({ ...s, trackingCode: v })}
        />
        <Field
          type="number"
          label="Phí vận chuyển (₫)"
          min={0}
          max={maxShippingFee}
          value={feeInput}
          change={setFeeInput}
        />
        <label>
          Bên trả phí
          <select
            value={shippingPayer}
            onChange={(e) =>
              set({
                ...s,
                shippingPayer: e.target.value as Shipping["shippingPayer"],
              })
            }
          >
            <option value="SHOP">{shippingPayerLabels.SHOP}</option>
            <option value="CUSTOMER">{shippingPayerLabels.CUSTOMER}</option>
          </select>
        </label>
        <div className="order-cod-field">
          <span id={codLabelId}>Tiền thu hộ COD (tự tính)</span>
          <output aria-labelledby={codLabelId}>{cod}</output>
        </div>
        {order.status === "RETURN_COMPLETED" && (
          <Field
            type="number"
            label="Phí hoàn thực tế (₫)"
            min={0}
            max={maxShippingFee}
            value={s.actualReturnShippingFee ?? ""}
            change={(v) => set({ ...s, actualReturnShippingFee: Number(v) })}
          />
        )}
        <Field
          label="Ghi chú"
          value={s.note || ""}
          change={(v) => set({ ...s, note: v })}
        />
        <Load loading={false} error={w.error} />
      </form>
    </Panel>
  );
}
function Ready({ order }: { order: Order }) {
  if (order.cancelledAt || order.status === "RETURN_COMPLETED") return null;
  const shortage = order.items.reduce(
    (sum, i) => sum + (i.shortageQuantity ?? 0),
    0,
  );
  if (order.items.some((i) => i.shortageQuantity == null))
    return <span className="tag">Chưa có phân bổ</span>;
  return (
    <span className={"tag " + (shortage ? "amber" : "green")}>
      {shortage ? "Thiếu " + shortage + " SP" : "Đủ hàng"}
    </span>
  );
}
function OrderTimestamps({ order }: { order: Order }) {
  return (
    <div className="order-timestamps">
      <div>
        <Clock3 size={12} aria-hidden="true" />
        <span>Tạo lúc</span>
        <time dateTime={order.createdAt}>
          {orderTime.format(new Date(order.createdAt))}
        </time>
      </div>
      <div>
        <RefreshCw size={12} aria-hidden="true" />
        <span>Cập nhật</span>
        <time dateTime={order.updatedAt}>
          {orderTime.format(new Date(order.updatedAt))}
        </time>
      </div>
    </div>
  );
}
function Detail({
  id,
  close,
  reviewReturn = false,
}: {
  id: string;
  close: () => void;
  reviewReturn?: boolean;
}) {
  const query = useRead<Order>("/orders/" + id);
  const [mode, setMode] = useState(reviewReturn ? "return" : "view"),
    [fee, setFee] = useState("");
  const w = useWrite(() => setMode("view"), { toastDialogId: id }),
    cancel = useWrite(close, { toastDialogId: id });
  const o = query.data;
  if (o && mode === "edit")
    return <OrderForm order={o} close={() => setMode("view")} />;
  if (o && mode === "ship")
    return <ShippingForm order={o} close={() => setMode("view")} />;
  const transition = (status: Status) => {
    if (o) transitionOrder(w, o, status, Number(fee));
  };
  return (
    <Panel
      title={o ? "Chi tiết đơn · " + o.customerName : "Chi tiết đơn hàng"}
      onClose={close}
      wide
      toastDialogId={id}
    >
      <Load loading={query.isPending} error={query.error} />
      {o && (
        <>
          <div className="flex gap-2">
            <span className="tag">{labels[o.status]}</span>
            <Ready order={o} />
          </div>
          <dl className="order-contact">
            <dt>
              <CalendarDays size={15} aria-hidden="true" /> Ngày đặt
            </dt>
            <dd>
              <time dateTime={o.orderDate}>
                {orderDay.format(new Date(o.orderDate))}
              </time>
            </dd>
            <dt>
              <Phone size={15} aria-hidden="true" /> Điện thoại
            </dt>
            <dd>{o.phone}</dd>
            <dt>
              <MapPin size={15} aria-hidden="true" /> Địa chỉ giao hàng
            </dt>
            <dd>{o.shippingAddress}</dd>
            {o.note && (
              <>
                <dt>
                  <NotebookPen size={15} aria-hidden="true" /> Ghi chú
                </dt>
                <dd>{o.note}</dd>
              </>
            )}
          </dl>
          <OrderTimestamps order={o} />
          <h3>Chi tiết đơn</h3>
          <Table
            heads={[
              "Sản phẩm",
              "SL",
              "Giá bán",
              "Giá nhập FIFO",
              "Đã cấp",
              "Thiếu",
            ]}
          >
            {o.items.map((i, n) => (
              <tr key={i.id || n}>
                <td>
                  <div className="order-product">
                    <ProductThumbnail
                      src={i.sku?.images?.[0]?.publicUrl}
                      label={skuLabel(i.sku)}
                    />
                    <span>{skuLabel(i.sku)}</span>
                  </div>
                </td>
                <td>{i.quantity}</td>
                <td>{money(i.unitSalePrice)}</td>
                <td>
                  {i.unitPurchasePrice == null
                    ? "—"
                    : money(i.unitPurchasePrice)}
                  {i.unitPurchasePrice != null &&
                    (i.shortageQuantity ?? 0) > 0 && <small>Phần đã cấp</small>}
                </td>
                <td>{i.allocatedQuantity ?? "—"}</td>
                <td>{i.shortageQuantity ?? "—"}</td>
              </tr>
            ))}
          </Table>
          <div className="section-head">
            <h3>Vận chuyển COD</h3>
            <Button variant="outline" onClick={() => setMode("ship")}>
              Sửa vận chuyển
            </Button>
          </div>
          <dl>
            <dt>Đơn vị / mã vận đơn</dt>
            <dd>
              {o.shipping?.carrierName || "—"} /{" "}
              {o.shipping?.trackingCode || "—"}
            </dd>
            <dt>Phí giao hàng</dt>
            <dd>{money(o.shipping?.shippingFee ?? 0)}</dd>
            <dt>Bên trả phí</dt>
            <dd>
              {o.shipping?.shippingPayer
                ? shippingPayerLabels[o.shipping.shippingPayer]
                : "Cửa hàng (mặc định)"}
            </dd>
            <dt>Thu hộ COD</dt>
            <dd>{money(o.shipping?.codAmount ?? 0)}</dd>
          </dl>
          <div className="actions">
            <Button variant="outline" onClick={() => setMode("edit")}>
              Sửa đơn
            </Button>
            {!o.cancelledAt &&
              nextStates[o.status]?.map((s) => (
                <Button
                  key={s}
                  disabled={w.isPending || cancel.isPending}
                  onClick={() =>
                    s === "RETURN_COMPLETED" ? setMode("return") : transition(s)
                  }
                >
                  <ArrowRight size={14} />
                  {s === "NEW" && o.status !== "CONFIRMED"
                    ? "Chuyển về Đơn mới"
                    : labels[s]}
                </Button>
              ))}
            {!o.cancelledAt && (
              <Button
                variant="danger"
                disabled={w.isPending || cancel.isPending}
                onClick={() =>
                  cancel.mutate({ path: "/orders/" + id + "/cancel" })
                }
              >
                Hủy đơn
              </Button>
            )}
          </div>
          {mode === "return" && (
            <form
              onSubmit={(e) => {
                e.preventDefault();
                transition("RETURN_COMPLETED");
              }}
            >
              <Field
                type="number"
                min={0}
                label="Phí vận chuyển hoàn thực tế (₫)"
                required
                value={fee}
                change={setFee}
              />
              <Button type="submit" disabled={w.isPending}>
                Xác nhận hoàn hàng
              </Button>
            </form>
          )}
        </>
      )}
    </Panel>
  );
}
type OrderDates = { from: string; to: string };
const allOrderDates = (): OrderDates => ({ from: "", to: "" });

function orderListPath(
  path: string,
  keyword: string,
  dates?: OrderDates,
  returnDates?: OrderDates,
) {
  const params = new URLSearchParams();
  if (keyword) params.set("q", keyword);
  if (dates?.from) params.set("from", dates.from);
  if (dates?.to) params.set("to", dates.to);
  if (returnDates?.from) params.set("returnFrom", returnDates.from);
  if (returnDates?.to) params.set("returnTo", returnDates.to);
  return params.size ? `${path}?${params}` : path;
}

function invalidOrderDates({ from, to }: OrderDates) {
  return Boolean(from && to && from > to);
}

function useOrderDateFilter(defaultDates = recentOrderDays) {
  const [{ draft, applied }, setRange] = useState(() => {
    const dates = defaultDates();
    return { draft: dates, applied: dates };
  });
  function setDate(key: "from" | "to", value: string) {
    setRange((current) => {
      const draft = { ...current.draft, [key]: value };
      return {
        draft,
        applied: invalidOrderDates(draft) ? current.applied : draft,
      };
    });
  }
  return { draft, applied, setDate, invalid: invalidOrderDates(draft) };
}

function OrderDateFilter({
  title,
  label,
  dates,
  onChange,
}: {
  title: string;
  label: string;
  dates: ReturnType<typeof useOrderDateFilter>;
  onChange?: () => void;
}) {
  function change(key: keyof OrderDates, value: string) {
    dates.setDate(key, value);
    onChange?.();
  }
  return (
    <div className="order-date-filter" role="group" aria-label={label}>
      <span className="order-date-title">{title}</span>
      <DayRange
        {...dates.draft}
        setFrom={(from) => change("from", from)}
        setTo={(to) => change("to", to)}
        clearLabel="Tất cả"
      />
      {dates.invalid && (
        <p className="notice" role="alert">
          Từ ngày phải sớm hơn hoặc bằng Đến ngày.
        </p>
      )}
    </div>
  );
}

function OrderBoard({ title }: { title?: ReactNode }) {
  const [reviewReturn, setReviewReturn] = useState(false);
  const [selected, select] = useState(""),
    [create, setCreate] = useState(false);
  const deliveryDates = useOrderDateFilter();
  const returnDates = useOrderDateFilter(allOrderDates);
  const { search, setSearch, keyword } = useListControls();
  const orders = useList<Order>(
    orderListPath(
      "/orders",
      keyword,
      deliveryDates.applied,
      returnDates.applied,
    ),
  );
  const priority = useRead<string[]>("/orders/new-priority");
  const w = useWrite();
  const filtering = search.trim() !== keyword || orders.isPending;
  const all = orders.data || [];
  const newIds = priority.data ?? [];
  const newPositions = new Map(newIds.map((id, index) => [id, index]));
  const reorder = (ids: string[]) =>
    w.mutate({ path: "/orders/reorder-new", body: { orderIds: ids } });
  const drag = useOrderDrag(
    all,
    newIds,
    filtering || w.isPending || priority.isPending || priority.isError,
    (order, status) => transitionOrder(w, order, status),
    reorder,
  );
  return (
    <>
      <div className="page-title order-page-title">
        {title}
        <Button onClick={() => setCreate(true)}>
          <Plus size={16} />
          Tạo đơn hàng
        </Button>
      </div>
      <div className="order-filters">
        <div className="order-keyword">
          <ListSearch
            label="Tìm đơn hàng"
            placeholder="Tên người nhận hoặc điện thoại"
            value={search}
            onChange={setSearch}
          />
        </div>
        <OrderDateFilter
          title="Ngày giao thành công"
          label="Lọc theo ngày giao"
          dates={deliveryDates}
        />
        <OrderDateFilter
          title="Ngày hoàn hàng"
          label="Lọc theo ngày hoàn"
          dates={returnDates}
        />
      </div>
      <Load
        loading={orders.isPending || priority.isPending || w.isPending}
        error={orders.error ?? priority.error}
      />
      <div className="board" {...drag.boardProps}>
        {columns.map((c) => {
          const list = all.filter((o) => c.statuses.includes(o.status));
          const insertion = drag.insertion(
            c.key,
            list.map((o) => o.id),
          );
          const placeholder = insertion && (
            <div
              className="order-drop-placeholder"
              data-drop-before={insertion.before ?? ""}
              style={{ height: insertion.height }}
              aria-hidden="true"
            />
          );
          return (
            <section
              className={"lane" + drag.laneClass(c.key)}
              data-column={c.key}
              key={c.key}
            >
              <h3>
                <i />
                {c.name}
                <small>{list.length}</small>
              </h3>
              {!!orders.data && !list.length && !placeholder && (
                <p className="lane-empty">Chưa có đơn</p>
              )}
              {list.map((o) => (
                <Fragment key={o.id}>
                  {insertion?.before === o.id && placeholder}
                  <article
                    className={"order-card" + drag.cardClass(o.id, !!insertion)}
                    data-order-id={o.id}
                    data-status={o.status}
                    {...drag.cardProps(o)}
                  >
                    <div className="card-head">
                      <time
                        dateTime={o.orderDate}
                        className="order-meta-line"
                        title="Ngày đặt"
                      >
                        <CalendarDays size={13} aria-hidden="true" />
                        <span>
                          <span className="sr-only">Ngày đặt </span>
                          {orderDay.format(new Date(o.orderDate))}
                        </span>
                      </time>
                      <CardStatus
                        status={o.status}
                        busy={w.isPending}
                        change={() => {
                          if (o.status === "RETURNING") {
                            setReviewReturn(true);
                            select(o.id);
                          } else if (o.status === "WAITING") {
                            transitionOrder(w, o, "IN_TRANSIT");
                          } else {
                            transitionOrder(
                              w,
                              o,
                              o.status === "NEW" ? "CONFIRMED" : "NEW",
                            );
                          }
                        }}
                      />
                    </div>
                    <button className="card-main" onClick={() => select(o.id)}>
                      <strong className="order-meta-line">
                        <UserRound size={14} aria-hidden="true" />
                        <span>{o.customerName}</span>
                      </strong>
                      <span className="order-meta-line">
                        <Phone size={13} aria-hidden="true" />
                        <span>
                          <span className="sr-only">Điện thoại </span>
                          {o.phone}
                        </span>
                      </span>
                      <span className="order-meta-line address">
                        <MapPin size={13} aria-hidden="true" />
                        <span>{o.shippingAddress}</span>
                      </span>
                      <b className="order-meta-line">
                        <Banknote size={14} aria-hidden="true" />
                        <span>
                          {money(
                            o.items.reduce(
                              (sum, i) => sum + i.quantity * i.unitSalePrice,
                              0,
                            ),
                          )}
                        </span>
                      </b>
                      <span className="order-meta-line">
                        <Package size={13} aria-hidden="true" />
                        <span>
                          {o.items.reduce((sum, i) => sum + i.quantity, 0)} sản
                          phẩm
                        </span>
                      </span>
                    </button>
                    <OrderTimestamps order={o} />
                    <div className="card-foot">
                      <Ready order={o} />
                      {drag.canDrag(o) && (
                        <span
                          className="drag-grip"
                          title="Kéo để di chuyển đơn"
                          {...drag.gripProps(o)}
                        >
                          <GripVertical size={18} />
                        </span>
                      )}
                    </div>
                    {c.key === "NEW" &&
                      newIds.length > 1 &&
                      newPositions.has(o.id) && (
                        <div className="priority">
                          {[-1, 1].map((delta) => {
                            const pos = newPositions.get(o.id) ?? -1,
                              dest = pos + delta;
                            return (
                              <button
                                key={delta}
                                disabled={
                                  w.isPending ||
                                  dest < 0 ||
                                  dest >= newIds.length
                                }
                                aria-label={
                                  delta < 0 ? "Tăng ưu tiên" : "Giảm ưu tiên"
                                }
                                onClick={() => {
                                  const ids = [...newIds];
                                  [ids[pos], ids[dest]] = [ids[dest], ids[pos]];
                                  reorder(ids);
                                }}
                              >
                                {delta < 0 ? (
                                  <ArrowUp size={14} />
                                ) : (
                                  <ArrowDown size={14} />
                                )}
                              </button>
                            );
                          })}
                        </div>
                      )}
                  </article>
                </Fragment>
              ))}
              {!insertion?.before && placeholder}
            </section>
          );
        })}
      </div>
      {selected && (
        <Detail
          id={selected}
          reviewReturn={reviewReturn}
          close={() => {
            setReviewReturn(false);
            select("");
          }}
        />
      )}
      {create && <OrderForm close={() => setCreate(false)} />}
    </>
  );
}

function OrderList({ cancelled }: { cancelled: boolean }) {
  const [selected, select] = useState("");
  const { search, setSearch, keyword, page, setPage, pageSize, setPageSize } =
    useListControls();
  const dates = useOrderDateFilter();
  const [now, tick] = useState(Date.now());
  useEffect(() => {
    if (!cancelled) return;
    const timer = setInterval(() => tick(Date.now()), 1000);
    return () => clearInterval(timer);
  }, [cancelled]);
  const path = orderListPath(
    cancelled ? "/cancelled-orders" : "/orders",
    keyword,
    cancelled ? dates.applied : undefined,
  );
  const orders = usePagedList<Order>(path, { page, pageSize });
  const w = useWrite();
  const rows = orders.data?.items;
  return (
    <>
      <div className={cancelled ? "order-filters" : "toolbar"}>
        <div className={cancelled ? "order-keyword" : undefined}>
          <ListSearch
            label="Tìm đơn hàng"
            placeholder={
              cancelled
                ? "Tên người nhận hoặc điện thoại"
                : "Tên, điện thoại, đơn vị hoặc mã vận đơn"
            }
            value={search}
            onChange={setSearch}
          />
        </div>
        {cancelled && (
          <OrderDateFilter
            title="Ngày hủy"
            label="Lọc theo ngày hủy"
            dates={dates}
            onChange={() => setPage(1)}
          />
        )}
      </div>
      <Load loading={orders.isPending || w.isPending} error={orders.error} />
      {rows && (
        <>
          <Table
            heads={
              cancelled
                ? ["Người nhận", "Ngày đặt", "Ngày hủy", ""]
                : [
                    "Người nhận",
                    "Ngày đặt",
                    "Vận chuyển",
                    "Mã vận đơn",
                    "COD",
                    "",
                  ]
            }
          >
            {rows.map((o) => (
              <tr key={o.id}>
                <td>
                  <button className="link" onClick={() => select(o.id)}>
                    {o.customerName}
                  </button>
                  <small>{o.phone}</small>
                </td>
                <td>{orderDay.format(new Date(o.orderDate))}</td>
                {cancelled ? (
                  <>
                    <td>
                      {o.cancelledAt &&
                        new Date(o.cancelledAt).toLocaleString("vi-VN", {
                          timeZone: "Asia/Ho_Chi_Minh",
                        })}
                      {!canRestore(o.cancelledAt, now) && (
                        <small id={"restore-expired-" + o.id}>
                          Đã quá 24 giờ. Hãy tạo đơn mới.
                        </small>
                      )}
                    </td>
                    <td className="table-actions">
                      {canRestore(o.cancelledAt, now) ? (
                        <Button
                          variant="success"
                          disabled={w.isPending}
                          onClick={() =>
                            w.mutate({ path: "/orders/" + o.id + "/restore" })
                          }
                        >
                          Khôi phục
                        </Button>
                      ) : (
                        <Button
                          variant="outline"
                          disabled
                          aria-describedby={"restore-expired-" + o.id}
                        >
                          Khôi phục
                        </Button>
                      )}
                    </td>
                  </>
                ) : (
                  <>
                    <td>{o.shipping?.carrierName || "—"}</td>
                    <td>{o.shipping?.trackingCode || "—"}</td>
                    <td>{money(o.shipping?.codAmount ?? 0)}</td>
                    <td className="table-actions">
                      <Button variant="secondary" onClick={() => select(o.id)}>
                        Chi tiết
                      </Button>
                    </td>
                  </>
                )}
              </tr>
            ))}
          </Table>
          {!rows.length && <Empty>Không có đơn hàng</Empty>}
        </>
      )}
      <ListPagination
        page={page}
        pageSize={pageSize}
        total={orders.data?.total}
        pending={orders.isPending || orders.isPlaceholderData}
        onPageChange={setPage}
        onPageSizeChange={setPageSize}
      />
      {selected && <Detail id={selected} close={() => select("")} />}
    </>
  );
}

export function Orders({
  mode = "board",
  title,
}: {
  mode?: "board" | "cancelled" | "shipping";
  title?: ReactNode;
}) {
  return mode === "board" ? (
    <OrderBoard title={title} />
  ) : (
    <OrderList cancelled={mode === "cancelled"} />
  );
}
