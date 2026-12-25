import { useEffect, useId, useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { createRoot } from "react-dom/client";
import { Provider, useDispatch, useSelector } from "react-redux";
import {
  QueryClient,
  QueryClientProvider,
  useMutation,
  useQueryClient,
} from "@tanstack/react-query";
import { z } from "zod";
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
  PanelLeftOpen,
  Receipt,
  Store,
  Truck,
  Wallet,
  X,
} from "lucide-react";
import {
  store,
  views,
  navigate,
  notify,
  type State,
  type Toast,
} from "./store";
import { api, ApiError, useRead } from "./lib/api";
import { Button } from "./components/ui/button";
import { FieldError, Load } from "./components/common";
import { requiredText, useFormValidation } from "./lib/form-validation";
import { ConfirmProvider } from "./components/ConfirmDialog";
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
      <strong className="brand-name">Sổ Shop</strong>
    </div>
  );
}
const loginForm = z.object({
  username: requiredText("Tên đăng nhập", 128),
  password: z
    .string()
    .min(1, "Nhập mật khẩu.")
    .refine(
      (password) => new TextEncoder().encode(password).length <= 72,
      "Mật khẩu vượt quá độ dài cho phép.",
    ),
});

function Login(themePicker: ThemePickerProps) {
  const id = useId();
  const { errors, validate } = useFormValidation();
  const pendingCredentials = useRef<z.output<typeof loginForm>>();
  const [username, user] = useState(""),
    [password, pass] = useState(""),
    [reveal, setReveal] = useState(false);
  const query = useQueryClient();
  const login = useMutation({
    mutationFn: () => {
      const credentials = pendingCredentials.current;
      pendingCredentials.current = undefined;
      if (!credentials) throw new Error("Nhập thông tin đăng nhập.");
      return api<User>("/auth/login", "POST", credentials);
    },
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
          noValidate
          onSubmit={(e) => {
            e.preventDefault();
            if (login.isPending) return;
            const credentials = validate(
              loginForm,
              { username, password },
              e.currentTarget,
            );
            if (credentials) {
              pendingCredentials.current = credentials;
              login.mutate();
            }
          }}
        >
          <label>
            <span id={`${id}-username`}>Tên đăng nhập</span>
            <input
              autoFocus
              aria-labelledby={`${id}-username`}
              aria-required="true"
              aria-invalid={!!errors.username || undefined}
              aria-describedby={
                errors.username ? `${id}-username-error` : undefined
              }
              autoComplete="username"
              value={username}
              onChange={(e) => user(e.target.value)}
            />
            {errors.username && (
              <FieldError
                id={`${id}-username-error`}
                message={errors.username}
              />
            )}
          </label>
          <label>
            <span id={`${id}-password`}>Mật khẩu</span>
            <div className="password">
              <input
                aria-labelledby={`${id}-password`}
                aria-required="true"
                aria-invalid={!!errors.password || undefined}
                aria-describedby={
                  errors.password ? `${id}-password-error` : undefined
                }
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
            {errors.password && (
              <FieldError
                id={`${id}-password-error`}
                message={errors.password}
              />
            )}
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
function Notification({ toast }: { toast: Toast }) {
  const [dialog, setDialog] = useState<HTMLDialogElement | null>(null);
  const [closing, setClosing] = useState(false);
  const dispatch = useDispatch();
  useEffect(() => {
    const timeout = window.setTimeout(() => setClosing(true), 5000);
    return () => window.clearTimeout(timeout);
  }, []);
  useEffect(() => {
    if (!closing) return;
    const timeout = window.setTimeout(() => dispatch(notify(null)), 220);
    return () => window.clearTimeout(timeout);
  }, [closing, dispatch]);
  useLayoutEffect(() => {
    function updateHost() {
      const focusedDialog =
        document.activeElement?.closest<HTMLDialogElement>("dialog:modal");
      const openDialogs = Array.from(
        document.querySelectorAll<HTMLDialogElement>("dialog:modal"),
      );
      const requestedDialog = openDialogs.find(
        (el) => el.dataset.toastDialogId === toast.dialogId,
      );
      setDialog(
        focusedDialog ??
          (toast.dialogId ? requestedDialog : undefined) ??
          openDialogs.at(-1) ??
          null,
      );
    }
    updateHost();
    const observer = new MutationObserver(updateHost);
    observer.observe(document.body, {
      childList: true,
      subtree: true,
      attributes: true,
      attributeFilter: ["open"],
    });
    return () => observer.disconnect();
  }, [toast]);
  const message = (
    <div
      className={
        "toast" +
        (toast.error ? " error" : "") +
        (closing ? " toast-closing" : "")
      }
      role={toast.error ? "alert" : "status"}
    >
      {toast.error ? <CircleAlert size={17} /> : <Check size={17} />}
      <span
        className="toast-message"
        tabIndex={toast.text.includes("\n") ? 0 : undefined}
      >
        {toast.text}
      </span>
      <button aria-label="Đóng thông báo" onClick={() => setClosing(true)}>
        <X size={14} />
      </button>
    </div>
  );
  return dialog ? createPortal(message, dialog) : message;
}

function Console({
  account,
  ...themePicker
}: { account: User } & ThemePickerProps) {
  const view = useSelector((s: State) => s.ui.view),
    toast = useSelector((s: State) => s.ui.toast),
    toastVersion = useSelector((s: State) => s.ui.toastVersion),
    dispatch = useDispatch(),
    qc = useQueryClient();
  const [menu, setMenu] = useState(false);
  const [collapsed, setCollapsed] = useState(() => {
    try {
      return localStorage.getItem("shop-sidebar-collapsed") === "true";
    } catch {
      return false;
    }
  });
  function toggleSidebar() {
    const next = !collapsed;
    setCollapsed(next);
    try {
      localStorage.setItem("shop-sidebar-collapsed", String(next));
    } catch {
      // The current layout is still available without browser storage.
    }
  }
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
  const date = new Intl.DateTimeFormat("vi-VN", {
    timeZone: "Asia/Ho_Chi_Minh",
    day: "numeric",
    month: "long",
    year: "numeric",
  }).format(Date.now());
  const PageIcon =
    view === "Dashboard" ? BarChart3 : icons[views.indexOf(view)];
  const pageTitle = (
    <>
      <span className="title-icon">
        <PageIcon />
      </span>
      <h1>{view === "Dashboard" ? "Tổng quan cửa hàng" : view}</h1>
    </>
  );
  return (
    <div className={collapsed ? "shell sidebar-collapsed" : "shell"}>
      {menu && (
        <button
          className="scrim"
          aria-label="Đóng trình đơn"
          onClick={() => setMenu(false)}
        />
      )}
      <aside id="shop-sidebar" className={menu ? "open" : ""}>
        <Brand />
        <nav aria-label="Điều hướng chính">
          {views.map((v, i) => {
            const Icon = icons[i];
            return (
              <button
                key={v}
                aria-label={v}
                title={v}
                className={view === v ? "active" : ""}
                aria-current={view === v ? "page" : undefined}
                onClick={() => {
                  dispatch(navigate(v));
                  setMenu(false);
                }}
              >
                <Icon size={18} />
                <span className="nav-label">{v}</span>
                {view === v && (
                  <ChevronRight className="nav-chevron" size={15} />
                )}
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
            <button
              type="button"
              className="desktop-sidebar-toggle"
              aria-label={collapsed ? "Mở rộng thanh bên" : "Thu gọn thanh bên"}
              title={collapsed ? "Mở rộng thanh bên" : "Thu gọn thanh bên"}
              aria-expanded={!collapsed}
              aria-controls="shop-sidebar"
              onClick={toggleSidebar}
            >
              {collapsed ? (
                <PanelLeftOpen size={19} />
              ) : (
                <PanelLeftClose size={19} />
              )}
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
          {view !== "Đơn hàng" && <div className="page-title">{pageTitle}</div>}
          {view === "Dashboard" ? (
            <Dashboard />
          ) : view === "Đơn hàng" ? (
            <Orders key="board" title={pageTitle} />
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
      {toast && <Notification key={toastVersion} toast={toast} />}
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
      <ConfirmProvider>
        <Console account={q.data} theme={theme} onThemeChange={onThemeChange} />
      </ConfirmProvider>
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
