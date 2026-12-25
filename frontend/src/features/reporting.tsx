import { useId, useState } from "react";
import { Banknote, Landmark, Plus, TrendingUp, Wallet } from "lucide-react";
import {
  DayRange,
  Empty,
  Field,
  Load,
  Panel,
  Save,
  Table,
} from "../components/common";
import {
  ListPagination,
  ListSearch,
  useListControls,
} from "../components/ListControls";
import { Button } from "../components/ui/button";
import { useConfirm } from "../components/ConfirmDialog";
import { useRead, usePagedList, useWrite } from "../lib/api";
import { labels, localDay, money } from "../lib/domain";
import type { Expense, ReportInteger, Series, Status, Summary } from "../types";
function Trend({
  series,
  field,
  title,
}: {
  series: Series[];
  field: "profit" | "revenue" | "totalExpenses";
  title: string;
}) {
  if (!series.length)
    return (
      <section className="report-panel">
        <h3>{title}</h3>
        <Empty>Chưa có dữ liệu</Empty>
      </section>
    );
  const values = series.map((r) => Number(r[field])),
    min = Math.min(0, ...values),
    max = Math.max(0, ...values);
  const points = values.map((v, i) => ({
    x: series.length === 1 ? 175 : 18 + (i * 314) / (series.length - 1),
    y: 108 - ((v - min) * 88) / (max - min || 1),
  }));
  const line = points.map((p) => p.x + "," + p.y).join(" ");
  const color = `var(--chart-${field === "totalExpenses" ? "expenses" : field})`;
  return (
    <section className="report-panel">
      <h3>{title}</h3>
      <svg
        viewBox="0 0 350 130"
        className="trend"
        role="img"
        aria-label={title + " theo ngày"}
      >
        {[20, 64, 108].map((y) => (
          <line
            key={y}
            x1="18"
            x2="332"
            y1={y}
            y2={y}
            stroke="var(--chart-grid)"
            strokeDasharray="4 4"
          />
        ))}
        <polygon
          points={
            points[0].x +
            ",108 " +
            line +
            " " +
            points[points.length - 1].x +
            ",108"
          }
          fill={color}
          fillOpacity=".08"
        />
        <polyline fill="none" stroke={color} strokeWidth="3" points={line} />
        {points.map((p, i) => (
          <circle
            key={series[i].date}
            cx={p.x}
            cy={p.y}
            r={points.length < 30 ? 3 : 1}
            fill={color}
          >
            <title>{series[i].date + " · " + money(series[i][field])}</title>
          </circle>
        ))}
      </svg>
      <div className="axis">
        <span>{series[0].date}</span>
        <span>{series[series.length - 1].date}</span>
      </div>
      <details>
        <summary>Xem số liệu</summary>
        <Table heads={["Ngày", title]}>
          {series.map((r) => (
            <tr key={r.date}>
              <td>{r.date}</td>
              <td>{money(r[field])}</td>
            </tr>
          ))}
        </Table>
      </details>
    </section>
  );
}
export function Dashboard() {
  const [from, setFrom] = useState(""),
    [to, setTo] = useState("");
  const params = new URLSearchParams();
  if (from) params.set("from", from);
  if (to) params.set("to", to);
  const path = (s: string) => "/dashboard/" + s + "?" + params;
  const summary = useRead<Summary>(path("summary")),
    series = useRead<Series[]>(path("time-series")),
    top = useRead<{ id: string; name: string; quantity: ReportInteger }[]>(
      path("top-products"),
    ),
    by = useRead<{ status: Status; count: number }[]>(path("orders-by-status"));
  const k = summary.data;
  const metrics = [
    { title: "Lợi nhuận thực tế", value: k?.profit, Icon: TrendingUp },
    { title: "Vốn đã bỏ ra", value: k?.capitalSpent, Icon: Landmark },
    { title: "Thu lại", value: k?.moneyCollected, Icon: Banknote },
    { title: "Tổng chi phí", value: k?.totalExpenses, Icon: Wallet },
  ];
  return (
    <>
      <div className="toolbar">
        <h2>Hiệu quả kinh doanh</h2>
        <DayRange {...{ from, to, setFrom, setTo }} />
      </div>
      <Load loading={summary.isPending} error={summary.error} />
      <div className="metrics">
        {metrics.map(({ title, value, Icon }) => (
          <section key={title}>
            <div>
              <Icon size={18} />
              <span>{title}</span>
            </div>
            <strong>{value == null ? "—" : money(value)}</strong>
          </section>
        ))}
      </div>
      <h2 className="group-title">Diễn biến theo thời gian</h2>
      <Load loading={series.isPending} error={series.error} />
      {series.data && (
        <div className="trends">
          <Trend series={series.data} field="revenue" title="Doanh thu" />
          <Trend series={series.data} field="profit" title="Lợi nhuận" />
          <Trend
            series={series.data}
            field="totalExpenses"
            title="Tổng chi phí"
          />
        </div>
      )}
      <div className="summary-grid">
        <section className="report-panel">
          <h3>Top 10 sản phẩm bán chạy</h3>
          <Load loading={top.isPending} error={top.error} />
          {top.data?.length ? (
            <Table heads={["Sản phẩm", "Số lượng"]}>
              {top.data.map((p) => (
                <tr key={p.id}>
                  <td>{p.name}</td>
                  <td>{p.quantity}</td>
                </tr>
              ))}
            </Table>
          ) : (
            top.data && <Empty>Chưa có sản phẩm đã bán</Empty>
          )}
        </section>
        <section className="report-panel">
          <h3>Đơn hàng theo trạng thái</h3>
          <Load loading={by.isPending} error={by.error} />
          {by.data?.length
            ? by.data.map((r) => (
                <div className="status-row" key={r.status}>
                  <span>{labels[r.status] || r.status}</span>
                  <strong>{r.count}</strong>
                </div>
              ))
            : by.data && <Empty>Chưa có đơn hàng</Empty>}
        </section>
      </div>
    </>
  );
}
const adFields = {
  messageCount: "Tin nhắn",
  potentialMessages: "Tin nhắn tiềm năng",
  closedOrders: "Đơn chốt",
  unitsSold: "Sản phẩm đã bán",
  revenue: "Doanh thu (₫)",
  unitCost: "Giá vốn / SP (₫)",
  packagingPerOrder: "Đóng gói / đơn (₫)",
  otherCost: "Chi phí khác (₫)",
};
type AdNumbers = keyof typeof adFields;
type Entry = Expense &
  Partial<Record<AdNumbers, number>> & {
    campaignName?: string;
    adName?: string;
    costPerMessage?: number | null;
    costPerOrder?: number | null;
    conversionRate?: number | null;
    roas?: number | null;
    netAfterAds?: number | null;
  };
function EntryForm({
  row,
  ads,
  close,
}: {
  row?: Entry;
  ads: boolean;
  close: () => void;
}) {
  const formId = useId();
  const [day, setDay] = useState(localDay(row?.expenseDate)),
    [amount, setAmount] = useState(row?.amount?.toString() || ""),
    [desc, setDesc] = useState(row?.description || "");
  const [campaign, setCampaign] = useState(row?.campaignName || ""),
    [name, setName] = useState(row?.adName || ""),
    [nums, setNums] = useState<Partial<Record<AdNumbers, number>>>(
      Object.fromEntries(
        Object.keys(adFields).map((k) => [k, row?.[k as AdNumbers] ?? 0]),
      ),
    );
  const base = ads ? "/advertising-expenses" : "/expenses",
    w = useWrite(close);
  return (
    <Panel
      title={
        (row ? "Sửa " : "Thêm ") +
        (ads ? "chi phí quảng cáo" : "chi phí phát sinh")
      }
      onClose={close}
      footer={<Save form={formId} busy={w.isPending} />}
    >
      <form
        id={formId}
        onSubmit={(e) => {
          e.preventDefault();
          w.mutate({
            path: row ? base + "/" + row.id : base,
            method: row ? "PATCH" : "POST",
            body: {
              expenseDate: day,
              amount: Number(amount),
              ...(ads
                ? { campaignName: campaign, adName: name, ...nums }
                : { description: desc }),
            },
          });
        }}
      >
        <Field type="date" label="Ngày" required value={day} change={setDay} />
        <Field
          type="number"
          label={ads ? "Chi tiêu quảng cáo (₫)" : "Số tiền (₫)"}
          min={0}
          required
          value={amount}
          change={setAmount}
        />
        {ads ? (
          <>
            <Field
              label="Tên chiến dịch"
              value={campaign}
              change={setCampaign}
            />
            <Field label="Tên quảng cáo" value={name} change={setName} />
            <div className="fields wrap">
              {(Object.keys(adFields) as AdNumbers[]).map((k) => (
                <Field
                  key={k}
                  type="number"
                  label={adFields[k]}
                  min={0}
                  value={nums[k] ?? 0}
                  change={(v) => setNums({ ...nums, [k]: Number(v) })}
                />
              ))}
            </div>
          </>
        ) : (
          <Field label="Diễn giải" value={desc} change={setDesc} required />
        )}
        <Load loading={false} error={w.error} />
      </form>
    </Panel>
  );
}
export function Expenses({ ads = false }: { ads?: boolean }) {
  const confirm = useConfirm();
  const { page, setPage, pageSize, setPageSize, search, setSearch, keyword } =
    useListControls();
  const [from, setFrom] = useState(""),
    [to, setTo] = useState(""),
    [editing, setEditing] = useState<Entry | "new" | null>(null);
  const path = ads ? "/advertising-expenses" : "/expenses";
  const params = new URLSearchParams({ q: keyword });
  if (from) params.set("from", from);
  if (to) params.set("to", to);
  const query = usePagedList<Entry>(path + "?" + params, { page, pageSize }),
    w = useWrite();
  const list = query.data?.items;
  const heads = ads
    ? [
        "Ngày",
        "Chiến dịch / Quảng cáo",
        "Chi tiêu",
        "Chi phí / tin",
        "Chi phí / đơn",
        "Tỷ lệ chốt",
        "ROAS",
        "Lãi sau ADS",
        "",
      ]
    : ["Ngày", "Diễn giải", "Số tiền", ""];
  return (
    <>
      <div className="toolbar">
        <ListSearch
          label={ads ? "Tìm chi phí quảng cáo" : "Tìm chi phí phát sinh"}
          placeholder={
            ads ? "Tìm chiến dịch, quảng cáo…" : "Tìm theo diễn giải, số tiền…"
          }
          value={search}
          onChange={setSearch}
        />
        <DayRange
          from={from}
          to={to}
          setFrom={(value) => {
            setFrom(value);
            setPage(1);
          }}
          setTo={(value) => {
            setTo(value);
            setPage(1);
          }}
        />
        <Button onClick={() => setEditing("new")}>
          <Plus size={15} />
          Thêm chi phí
        </Button>
      </div>
      <Load
        loading={query.isPending || w.isPending}
        error={query.error || w.error}
      />
      {!!list?.length && (
        <Table heads={heads}>
          {list.map((r) => (
            <tr key={r.id}>
              <td>{localDay(r.expenseDate)}</td>
              <td>
                {ads ? (
                  <>
                    {r.campaignName}
                    <small>{r.adName}</small>
                  </>
                ) : (
                  r.description
                )}
              </td>
              <td>{money(r.amount)}</td>
              {ads && (
                <>
                  <td>
                    {r.costPerMessage == null ? "—" : money(r.costPerMessage)}
                  </td>
                  <td>
                    {r.costPerOrder == null ? "—" : money(r.costPerOrder)}
                  </td>
                  <td>
                    {r.conversionRate == null
                      ? "—"
                      : r.conversionRate.toLocaleString("vi-VN", {
                          style: "percent",
                          maximumFractionDigits: 2,
                        })}
                  </td>
                  <td>
                    {r.roas == null
                      ? "—"
                      : r.roas.toLocaleString("vi-VN", {
                          maximumFractionDigits: 2,
                        })}
                  </td>
                  <td>{r.netAfterAds == null ? "—" : money(r.netAfterAds)}</td>
                </>
              )}
              <td className="table-actions">
                {r.sourceType === "RETURN_SHIPPING" ? (
                  <span className="tag">Phí hoàn tự động</span>
                ) : (
                  <div className="table-action-group">
                    <Button variant="secondary" onClick={() => setEditing(r)}>
                      Sửa
                    </Button>
                    <Button
                      variant="danger"
                      disabled={w.isPending}
                      onClick={async () => {
                        if (
                          await confirm({
                            title: "Xóa khoản chi",
                            description:
                              "Khoản chi sẽ được xóa khỏi danh sách và số liệu báo cáo sẽ được cập nhật.",
                            confirmLabel: "Xóa khoản chi",
                            danger: true,
                          })
                        )
                          w.mutate({
                            path: path + "/" + r.id,
                            method: "DELETE",
                          });
                      }}
                    >
                      Xóa
                    </Button>
                  </div>
                )}
              </td>
            </tr>
          ))}
        </Table>
      )}
      {query.data?.total === 0 && (
        <Empty>
          {keyword || from || to
            ? "Không tìm thấy khoản chi"
            : "Chưa có khoản chi"}
        </Empty>
      )}
      <ListPagination
        page={page}
        pageSize={pageSize}
        total={query.data?.total}
        onPageChange={setPage}
        onPageSizeChange={setPageSize}
        pending={query.isPending || query.isPlaceholderData}
      />
      {editing && (
        <EntryForm
          ads={ads}
          row={editing === "new" ? undefined : editing}
          close={() => setEditing(null)}
        />
      )}
    </>
  );
}
