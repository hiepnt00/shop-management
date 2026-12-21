import { useEffect, useRef, type ReactNode } from "react";
import { AlertCircle, LoaderCircle, PackageOpen, X } from "lucide-react";
import { Button } from "./ui/button";
export function Load({
  loading,
  error,
}: {
  loading: boolean;
  error: Error | null;
}) {
  if (error)
    return (
      <p className="notice" role="alert">
        <AlertCircle size={17} />
        {error.message}
      </p>
    );
  if (loading)
    return (
      <p className="muted flex gap-2 items-center" role="status">
        <LoaderCircle className="animate-spin" size={16} />
        Đang tải…
      </p>
    );
  return null;
}
export function Empty({ children }: { children: ReactNode }) {
  return (
    <div className="empty">
      <PackageOpen size={23} />
      <span>{children}</span>
    </div>
  );
}
export function Panel({
  title,
  children,
  onClose,
  footer,
  wide = false,
}: {
  title: string;
  children: ReactNode;
  onClose: () => void;
  footer?: ReactNode;
  wide?: boolean;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const el = dialog.current;
    el?.showModal();
    return () => el?.close();
  }, []);
  return (
    <dialog
      ref={dialog}
      className={"sheet " + (wide ? "wide" : "")}
      aria-label={title}
      onCancel={(event) => {
        event.preventDefault();
        onClose();
      }}
    >
      <div className="sheet-head">
        <h2>{title}</h2>
        <Button variant="ghost" aria-label="Đóng" onClick={onClose}>
          <X size={18} />
        </Button>
      </div>
      <div className="sheet-body">{children}</div>
      {footer && <div className="form-footer">{footer}</div>}
    </dialog>
  );
}
export function Field({
  name,
  label,
  value,
  change,
  type = "text",
  required = false,
  min,
  max,
}: {
  name?: string;
  label: string;
  value: string | number;
  change: (value: string) => void;
  type?: string;
  required?: boolean;
  min?: number | string;
  max?: number | string;
}) {
  return (
    <label>
      {label}
      <input
        name={name}
        type={type}
        value={value}
        onChange={(e) => change(e.target.value)}
        required={required}
        min={min}
        max={max}
        step={type === "number" ? 1 : undefined}
      />
    </label>
  );
}
export function Save({ busy, form }: { busy: boolean; form: string }) {
  return (
    <Button type="submit" form={form} disabled={busy}>
      {busy ? "Đang lưu…" : "Lưu thay đổi"}
    </Button>
  );
}
export function Table({
  heads,
  children,
}: {
  heads: string[];
  children: ReactNode;
}) {
  return (
    <div className="table-wrap">
      <table>
        <thead>
          <tr>
            {heads.map((h, i) => (
              <th key={i}>{h}</th>
            ))}
          </tr>
        </thead>
        <tbody>{children}</tbody>
      </table>
    </div>
  );
}
export function DayRange({
  from,
  to,
  setFrom,
  setTo,
}: {
  from: string;
  to: string;
  setFrom: (v: string) => void;
  setTo: (v: string) => void;
}) {
  return (
    <div className="dates">
      <Field
        label="Từ ngày"
        type="date"
        value={from}
        change={setFrom}
        max={to || undefined}
      />
      <Field
        label="Đến ngày"
        type="date"
        value={to}
        change={setTo}
        min={from || undefined}
      />
      {(from || to) && (
        <Button
          variant="ghost"
          onClick={() => {
            setFrom("");
            setTo("");
          }}
        >
          Tất cả thời gian
        </Button>
      )}
    </div>
  );
}
