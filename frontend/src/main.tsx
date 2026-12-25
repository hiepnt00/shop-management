import { useEffect, useState } from "react";
import { createRoot } from "react-dom/client";
import { Provider, useDispatch, useSelector } from "react-redux";
import {
  QueryClient,
  QueryClientProvider,
  useMutation,
  useQueryClient,
} from "@tanstack/react-query";
import {
  ArrowRight,
  BarChart3,
  Boxes,
  CalendarDays,
  Check,
  ChevronRight,
  CircleAlert,
  ClipboardList,
  Eye,
  EyeOff,
  LayoutDashboard,
  LogOut,
  Menu,
  Megaphone,
  MessageSquare,
  Package,
  PackageX,
  PanelLeftClose,
  Receipt,
  Store,
  Truck,
  Wallet,
  X,
} from "lucide-react";
import { store, views, navigate, notify, type State } from "./store";
import { api, ApiError, useRead } from "./lib/api";
import { Button } from "./components/ui/button";
import { Load } from "./components/common";
import { ThemePicker, type ThemePickerProps } from "./components/ThemePicker";
import { Catalog } from "./features/catalog";
import { Inventory, Receipts } from "./features/stock";
import { Orders } from "./features/orders";
import { Expenses, Dashboard } from "./features/reporting";
import type { User } from "./types";
import { applyTheme, readTheme, saveTheme, type Theme } from "./lib/theme";
import "./styles.css";

const initialTheme = readTheme();
applyTheme(initialTheme);
const icons = [
  LayoutDashboard,
  ClipboardList,
  PackageX,
  Package,
  Receipt,
  Boxes,
  Truck,
  Wallet,
  Megaphone,
  MessageSquare,
];
const client = new QueryClient({
  defaultOptions: {
    queries: { retry: false, refetchOnWindowFocus: true },
    mutations: { retry: false },
  },
});
function Brand() {
  return (
    <div className="brand">
      <span>
        <Store size={22} />
      </span>
      Luna Closet
    </div>
  );
}
function Login(themePicker: ThemePickerProps) {
  const [username, user] = useState(""),
    [password, pass] = useState(""),
    [reveal, setReveal] = useState(false);
  const query = useQueryClient();
  const login = useMutation({
    mutationFn: () => api<User>("/auth/login", "POST", { username, password }),
    onSuccess: async () => {
      pass("");
      await query.invalidateQueries({ queryKey: ["/auth/me"] });
    },
  });
  return (
    <main className="login">
      <div className="login-controls">
        <ThemePicker {...themePicker} />
      </div>
      <section className="login-art" aria-hidden="true">
        <div className="warehouse">
          <span />
          <span />
          <span />
          <span />
          <span />
          <span />
        </div>
      </section>
      <section className="login-content">
        <Brand />
        <div>
          <h1>Đăng nhập</h1>
          <p className="muted">Truy cập tài khoản quản lý cửa hàng.</p>
        </div>
        <form
          onSubmit={(e) => {
            e.preventDefault();
            login.mutate();
          }}
        >
          <label>
            Tên đăng nhập
            <input
              autoFocus
              required
              autoComplete="username"
              value={username}
              onChange={(e) => user(e.target.value)}
            />
          </label>
          <label>
            Mật khẩu
            <div className="password">
              <input
                required
                autoComplete="current-password"
                type={reveal ? "text" : "password"}
                value={password}
                onChange={(e) => pass(e.target.value)}
              />
              <button
                type="button"
                aria-label={reveal ? "Ẩn mật khẩu" : "Hiện mật khẩu"}
                onClick={() => setReveal(!reveal)}
              >
                {reveal ? <EyeOff size={17} /> : <Eye size={17} />}
              </button>
            </div>
          </label>
          <Load loading={false} error={login.error} />
          <Button type="submit" disabled={login.isPending}>
            {login.isPending ? "Đang đăng nhập…" : "Đăng nhập"}
            <ArrowRight size={17} />
          </Button>
        </form>
      </section>
    </main>
  );
}
function Console({
  account,
  ...themePicker
}: { account: User } & ThemePickerProps) {
  const view = useSelector((s: State) => s.ui.view),
    toast = useSelector((s: State) => s.ui.toast),
    dispatch = useDispatch(),
    qc = useQueryClient();
  const [menu, setMenu] = useState(false);
  const logout = useMutation({
    mutationFn: () => api("/auth/logout", "POST"),
    onSuccess: () => {
      qc.removeQueries({ predicate: (q) => q.queryKey[0] !== "/auth/me" });
      dispatch(navigate("Dashboard"));
      dispatch(notify(null));
      void qc.invalidateQueries({ queryKey: ["/auth/me"] });
    },
    onError: (e: Error) => dispatch(notify({ text: e.message, error: true })),
  });
  useEffect(() => {
    if (!toast) return;
    const t = setTimeout(() => dispatch(notify(null)), 6000);
    return () => clearTimeout(t);
  }, [toast, dispatch]);
  const date = new Intl.DateTimeFormat("vi-VN", {
    timeZone: "Asia/Ho_Chi_Minh",
    day: "numeric",
    month: "long",
    year: "numeric",
  }).format(Date.now());
  return (
    <div className="shell">
      {menu && (
        <button
          className="scrim"
          aria-label="Đóng trình đơn"
          onClick={() => setMenu(false)}
        />
      )}
      <aside className={menu ? "open" : ""}>
        <Brand />
        <nav aria-label="Điều hướng chính">
          {views.map((v, i) => {
            const Icon = icons[i];
            return (
              <button
                key={v}
                className={view === v ? "active" : ""}
                aria-current={view === v ? "page" : undefined}
                onClick={() => {
                  dispatch(navigate(v));
                  setMenu(false);
                }}
              >
                <Icon size={18} />
                {v}
                {view === v && <ChevronRight size={15} />}
              </button>
            );
          })}
        </nav>
        <div className="account">
          <span>
            {(account.fullName || account.username).slice(0, 1).toUpperCase()}
          </span>
          <div>
            <strong>{account.fullName || account.username}</strong>
            <small>Tài khoản cửa hàng</small>
          </div>
          <button
            aria-label="Đăng xuất"
            disabled={logout.isPending}
            onClick={() => logout.mutate()}
          >
            <LogOut size={17} />
          </button>
        </div>
      </aside>
      <main className="workspace">
        <header>
          <div className="header-location">
            <button
              className="menu-button"
              aria-label="Mở trình đơn"
              onClick={() => setMenu(!menu)}
            >
              {menu ? <PanelLeftClose size={20} /> : <Menu size={20} />}
            </button>
            <Store className="breadcrumb-prefix" size={16} />
            <span className="breadcrumb-prefix">Cửa hàng</span>
            <ChevronRight className="breadcrumb-prefix" size={14} />
            <b>{view}</b>
          </div>
          <div className="header-actions">
            <span className="date">
              <CalendarDays size={15} />
              {date}
            </span>
            <ThemePicker {...themePicker} />
          </div>
        </header>
        <div className="content">
          <div className="page-title">
            <span className="title-icon">
              {view === "Dashboard" ? (
                <BarChart3 />
              ) : (
                (() => {
                  const Icon = icons[views.indexOf(view)];
                  return <Icon />;
                })()
              )}
            </span>
            <h1>{view === "Dashboard" ? "Tổng quan cửa hàng" : view}</h1>
          </div>
          {view === "Dashboard" ? (
            <Dashboard />
          ) : view === "Đơn hàng" ? (
            <Orders key="board" />
          ) : view === "Đơn đã hủy" ? (
            <Orders key="cancel" mode="cancelled" />
          ) : view === "Sản phẩm" ? (
            <Catalog />
          ) : view === "Nhập hàng" ? (
            <Receipts />
          ) : view === "Tồn kho" ? (
            <Inventory />
          ) : view === "Vận chuyển COD" ? (
            <Orders key="shipping" mode="shipping" />
          ) : view === "Chi phí phát sinh" ? (
            <Expenses key="expense" />
          ) : view === "BC ADS" ? (
            <Expenses ads key="ads" />
          ) : null}
        </div>
      </main>
      {toast && (
        <div
          className={"toast " + (toast.error ? "error" : "")}
          role={toast.error ? "alert" : "status"}
        >
          {toast.error ? <CircleAlert size={17} /> : <Check size={17} />}{" "}
          {toast.text}
          <button
            aria-label="Đóng thông báo"
            onClick={() => dispatch(notify(null))}
          >
            <X size={14} />
          </button>
        </div>
      )}
    </div>
  );
}
function App() {
  const [theme, setTheme] = useState(initialTheme);
  function onThemeChange(next: Theme) {
    saveTheme(next);
    setTheme(next);
  }
  const q = useRead<User>("/auth/me");
  useEffect(() => {
    const lost = () => {
      client.removeQueries({
        predicate: (entry) => entry.queryKey[0] !== "/auth/me",
      });
      void q.refetch();
    };
    window.addEventListener("session-expired", lost);
    return () => window.removeEventListener("session-expired", lost);
  }, [q.refetch]);
  if (q.error instanceof ApiError && q.error.status === 401)
    return <Login theme={theme} onThemeChange={onThemeChange} />;
  if (q.data)
    return (
      <Console account={q.data} theme={theme} onThemeChange={onThemeChange} />
    );
  return (
    <div className="startup">
      <Brand />
      <Load loading={q.isPending} error={q.error} />
      {q.error && <Button onClick={() => q.refetch()}>Thử lại</Button>}
    </div>
  );
}
createRoot(document.getElementById("root")!).render(
  <Provider store={store}>
    <QueryClientProvider client={client}>
      <App />
    </QueryClientProvider>
  </Provider>,
);
