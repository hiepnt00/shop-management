import { Fragment, useEffect, useId, useState } from "react";
import {
  ArrowDown,
  ArrowRight,
  ArrowUp,
  GripVertical,
  MapPin,
  Plus,
  Truck,
} from "lucide-react";
import { useList, useRead, useWrite } from "../lib/api";
import {
  canRestore,
  columns,
  labels,
  localDay,
  money,
  nextStates,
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
import type { Order, Shipping, Status } from "../types";
import { skuLabel } from "../lib/sku-label";
import { ProductThumbnail } from "../components/ProductThumbnail";
import { useOrderDrag } from "./useOrderDrag";

const orderDay = new Intl.DateTimeFormat("vi-VN", {
  timeZone: "Asia/Ho_Chi_Minh",
  day: "2-digit",
  month: "2-digit",
  year: "numeric",
});

function transitionOrder(
  write: ReturnType<typeof useWrite>,
  order: Order,
  status: Status,
  fee?: number,
) {
  const goodsBack = order.status === "IN_TRANSIT" && status === "NEW";
  if (
    goodsBack &&
    !window.confirm(
      "Xác nhận hàng đã về shop và chuyển đơn về cuối cột Đơn mới?",
    )
  )
    return;
  write.mutate({
    path: "/orders/" + order.id + "/transition",
    body: {
      targetStatus: status,
      targetColumn: columns.find((c) => c.statuses.includes(status))?.key,
      expectedStatus: order.status,
      ...(goodsBack
        ? { goodsBackAtShop: true, expectedShippedAt: order.shipping.shippedAt }
        : {}),
      ...(status === "RETURN_COMPLETED"
        ? { actualReturnShippingFee: fee }
        : {}),
    },
  });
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
  const [s, set] = useState<Shipping>(order.shipping || {});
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
          const {
            carrierName,
            trackingCode,
            shippingFee,
            customerShippingFee,
            shippingPayer,
            codAmount,
            actualReturnShippingFee,
            note,
          } = s;
          w.mutate({
            path: "/orders/" + order.id + "/shipping",
            method: "PATCH",
            body: {
              carrierName: carrierName ?? undefined,
              trackingCode: trackingCode ?? undefined,
              shippingFee: shippingFee ?? undefined,
              customerShippingFee: customerShippingFee ?? undefined,
              shippingPayer: shippingPayer ?? undefined,
              codAmount: codAmount ?? 0,
              actualReturnShippingFee: actualReturnShippingFee ?? undefined,
              note: note ?? undefined,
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
          value={s.shippingFee ?? ""}
          change={(v) => set({ ...s, shippingFee: Number(v) })}
        />
        <Field
          type="number"
          label="Phí giao hàng thu khách (₫)"
          min={0}
          value={s.customerShippingFee ?? 0}
          change={(v) => set({ ...s, customerShippingFee: Number(v) })}
        />
        <label>
          Bên trả phí
          <select
            value={s.shippingPayer || ""}
            onChange={(e) =>
              set({
                ...s,
                shippingPayer: e.target.value as Shipping["shippingPayer"],
              })
            }
          >
            <option value="" disabled>
              Chọn bên trả phí
            </option>
            <option value="SHOP">Cửa hàng</option>
            <option value="CUSTOMER">Khách hàng</option>
          </select>
        </label>
        {order.paymentMethod === "PREPAID" ? (
          <p className="muted">Đơn trả trước · Thu hộ 0 ₫</p>
        ) : (
          <Field
            type="number"
            label="Tiền thu hộ COD (₫)"
            min={0}
            value={s.codAmount ?? 0}
            change={(v) => set({ ...s, codAmount: Number(v) })}
          />
        )}
        <Field
          type="number"
          label="Phí hoàn thực tế (₫)"
          min={0}
          value={s.actualReturnShippingFee ?? ""}
          change={(v) => set({ ...s, actualReturnShippingFee: Number(v) })}
        />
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
  const w = useWrite(() => setMode("view")),
    cancel = useWrite(close);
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
    >
      <Load loading={query.isPending} error={query.error} />
      {o && (
        <>
          <div className="flex gap-2">
            <span className="tag">{labels[o.status]}</span>
            <Ready order={o} />
          </div>
          <p>Ngày đặt {orderDay.format(new Date(o.orderDate))}</p>
          <p>
            {o.phone}
            <br />
            {o.shippingAddress}
          </p>
          <p>{o.note}</p>
          <h3>Chi tiết đơn</h3>
          <Table heads={["Sản phẩm", "SL", "Đơn giá", "Đã cấp", "Thiếu"]}>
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
            <dd>{money(o.shipping?.shippingFee || 0)}</dd>
            <dt>Thu hộ COD</dt>
            <dd>{money(o.shipping?.codAmount || 0)}</dd>
          </dl>
          <div className="actions">
            <Button variant="outline" onClick={() => setMode("edit")}>
              Sửa đơn
            </Button>
            {!o.cancelledAt &&
              nextStates[o.status]?.map((s) => (
                <Button
                  key={s}
                  disabled={w.isPending}
                  onClick={() =>
                    s === "RETURN_COMPLETED" ? setMode("return") : transition(s)
                  }
                >
                  <ArrowRight size={14} />
                  {s === "NEW" && ["WAITING", "IN_TRANSIT"].includes(o.status)
                    ? "Chuyển về Đơn mới"
                    : labels[s]}
                </Button>
              ))}
            {!o.cancelledAt && (
              <Button
                variant="danger"
                disabled={w.isPending || cancel.isPending}
                onClick={() => {
                  if (
                    window.confirm(
                      `Hủy đơn của ${o.customerName} (${o.phone}) ngày ${orderDay.format(new Date(o.orderDate))}?`,
                    )
                  )
                    cancel.mutate({ path: "/orders/" + id + "/cancel" });
                }}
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
          <Load loading={false} error={w.error || cancel.error} />
        </>
      )}
    </Panel>
  );
}
export function Orders({
  mode = "board",
}: {
  mode?: "board" | "cancelled" | "shipping";
}) {
  const [reviewReturn, setReviewReturn] = useState(false);
  const [selected, select] = useState(""),
    [create, setCreate] = useState(false),
    [search, setSearch] = useState(""),
    [from, setFrom] = useState(""),
    [to, setTo] = useState("");
  const [now, tick] = useState(Date.now());
  useEffect(() => {
    if (mode !== "cancelled") return;
    const timer = setInterval(() => tick(Date.now()), 1000);
    return () => clearInterval(timer);
  }, [mode]);
  const params = new URLSearchParams();
  if (from) params.set("from", from);
  if (to) params.set("to", to);
  const orders = useList<Order>(
    mode === "cancelled" ? "/cancelled-orders?" + params : "/orders",
  );
  const w = useWrite();
  const all = orders.data || [];
  const newIds = all
    .filter((o) => ["NEW", "CONFIRMED"].includes(o.status))
    .sort((a, b) => (a.newColumnSortOrder ?? 0) - (b.newColumnSortOrder ?? 0))
    .map((o) => o.id);
  const reorder = (ids: string[]) =>
    w.mutate({ path: "/orders/reorder-new", body: { orderIds: ids } });
  const drag = useOrderDrag(
    all,
    newIds,
    w.isPending,
    (order, status) => transitionOrder(w, order, status),
    reorder,
  );
  const displayed = all.filter((o) =>
    [o.orderCode, o.customerName, o.phone, o.shipping?.trackingCode]
      .join(" ")
      .toLocaleLowerCase("vi")
      .includes(search.toLocaleLowerCase("vi")),
  );
  return (
    <>
      <div className="toolbar">
        <input
          className="search"
          aria-label="Tìm đơn hàng"
          placeholder="Tìm người nhận, điện thoại, mã vận đơn…"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
        />
        {mode === "board" && (
          <Button onClick={() => setCreate(true)}>
            <Plus size={16} />
            Tạo đơn hàng
          </Button>
        )}
        {mode === "cancelled" && <DayRange {...{ from, to, setFrom, setTo }} />}
      </div>
      <Load
        loading={orders.isPending || w.isPending}
        error={orders.error || w.error}
      />
      {orders.data &&
        (mode === "board" ? (
          <div className="board" {...drag.boardProps}>
            {columns.map((c, j) => {
              const list = displayed.filter((o) =>
                c.statuses.includes(o.status),
              );
              if (j === 0)
                list.sort(
                  (a, b) => newIds.indexOf(a.id) - newIds.indexOf(b.id),
                );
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
                  className={"lane lane-" + j + drag.laneClass(c.key)}
                  data-column={c.key}
                  key={c.key}
                >
                  <h3>
                    <i />
                    {c.name}
                    <small>{list.length}</small>
                  </h3>
                  {!list.length && !placeholder && (
                    <p className="lane-empty">Chưa có đơn</p>
                  )}
                  {list.map((o) => (
                    <Fragment key={o.id}>
                      {insertion?.before === o.id && placeholder}
                      <article
                        className={
                          "order-card" + drag.cardClass(o.id, !!insertion)
                        }
                        data-order-id={o.id}
                        data-status={o.status}
                        {...drag.cardProps(o)}
                      >
                        <div className="card-head">
                          <time dateTime={o.orderDate} title="Ngày đặt">
                            {orderDay.format(new Date(o.orderDate))}
                          </time>
                          {j === 0 ? (
                            <button
                              aria-label="Đổi trạng thái xác nhận"
                              className="switch"
                              role="switch"
                              aria-checked={o.status === "CONFIRMED"}
                              disabled={w.isPending}
                              onClick={() =>
                                transitionOrder(
                                  w,
                                  o,
                                  o.status === "NEW" ? "CONFIRMED" : "NEW",
                                )
                              }
                            >
                              {labels[o.status]}
                            </button>
                          ) : j === 1 || j === 2 ? (
                            <button
                              className="switch"
                              role="switch"
                              aria-label={
                                j === 1
                                  ? "Bàn giao đơn cho vận chuyển"
                                  : "Hoàn thành hoàn hàng"
                              }
                              aria-checked={
                                o.status === "IN_TRANSIT" ||
                                o.status === "RETURN_COMPLETED"
                              }
                              disabled={
                                w.isPending ||
                                o.status === "IN_TRANSIT" ||
                                o.status === "RETURN_COMPLETED"
                              }
                              onClick={() => {
                                if (j === 2) {
                                  setReviewReturn(true);
                                  select(o.id);
                                } else if (
                                  window.confirm(
                                    "Đã bàn giao đơn cho đơn vị vận chuyển?",
                                  )
                                )
                                  transitionOrder(w, o, "IN_TRANSIT");
                              }}
                            >
                              {labels[o.status]}
                            </button>
                          ) : (
                            <span className="tag">{labels[o.status]}</span>
                          )}
                        </div>
                        <button
                          className="card-main"
                          onClick={() => select(o.id)}
                        >
                          <strong>{o.customerName}</strong>
                          <span>{o.phone}</span>
                          <span className="address">
                            <MapPin size={13} />
                            {o.shippingAddress}
                          </span>
                          <b>
                            {money(
                              o.items.reduce(
                                (sum, i) => sum + i.quantity * i.unitSalePrice,
                                0,
                              ),
                            )}
                          </b>
                          <span>
                            {o.items.reduce((sum, i) => sum + i.quantity, 0)}{" "}
                            sản phẩm
                          </span>
                        </button>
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
                        {j === 0 && newIds.length > 1 && (
                          <div className="priority">
                            {[-1, 1].map((delta) => {
                              const pos = newIds.indexOf(o.id),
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
                                    [ids[pos], ids[dest]] = [
                                      ids[dest],
                                      ids[pos],
                                    ];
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
        ) : (
          <>
            <Table
              heads={
                mode === "cancelled"
                  ? ["Người nhận", "Ngày đặt", "Ngày hủy", "Khôi phục"]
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
              {displayed.map((o) => (
                <tr key={o.id}>
                  <td>
                    <button className="link" onClick={() => select(o.id)}>
                      {o.customerName}
                    </button>
                    <small>{o.phone}</small>
                  </td>
                  <td>{orderDay.format(new Date(o.orderDate))}</td>
                  {mode === "cancelled" ? (
                    <>
                      <td>
                        {o.cancelledAt &&
                          new Date(o.cancelledAt).toLocaleString("vi-VN", {
                            timeZone: "Asia/Ho_Chi_Minh",
                          })}
                      </td>
                      <td>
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
                          <>
                            <Button disabled>Khôi phục</Button>
                            <small>Đã qua 24 giờ. Hãy tạo đơn mới.</small>
                          </>
                        )}
                      </td>
                    </>
                  ) : (
                    <>
                      <td>{o.shipping?.carrierName || "—"}</td>
                      <td>{o.shipping?.trackingCode || "—"}</td>
                      <td>{money(o.shipping?.codAmount || 0)}</td>
                      <td>
                        <Button variant="outline" onClick={() => select(o.id)}>
                          <Truck size={15} />
                          Chi tiết
                        </Button>
                      </td>
                    </>
                  )}
                </tr>
              ))}
            </Table>
            {!displayed.length && <Empty>Không có đơn hàng</Empty>}
          </>
        ))}
      {selected && (
        <Detail
          id={selected}
          reviewReturn={reviewReturn}
          close={() => {
            setReviewReturn(false);
            select("");
          }}
        />
      )}{" "}
      {create && <OrderForm close={() => setCreate(false)} />}
    </>
  );
}
