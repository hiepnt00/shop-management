import { useId, type ReactNode } from "react";
import { AlertCircle, LoaderCircle, PackageOpen, X } from "lucide-react";
import { Button } from "./ui/button";
import { Modal } from "./Modal";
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
  headerAction,
  wide = false,
  compact = false,
  preventFileDrop,
  toastDialogId,
}: {
  title: string;
  children: ReactNode;
  onClose: () => void;
  footer?: ReactNode;
  headerAction?: ReactNode;
  wide?: boolean;
  compact?: boolean;
  preventFileDrop?: boolean;
  toastDialogId?: string;
}) {
  return (
    <Modal
      className={compact ? "sheet compact" : wide ? "sheet wide" : "sheet"}
      label={title}
      onClose={onClose}
      preventFileDrop={preventFileDrop}
      toastDialogId={toastDialogId}
    >
      <div className="sheet-head">
        <h2>{title}</h2>
        <div className="sheet-head-actions">
          {headerAction}
          <Button variant="ghost" aria-label="Đóng" onClick={onClose}>
            <X size={18} />
          </Button>
        </div>
      </div>
      <div className="sheet-body">{children}</div>
      {footer && <div className="form-footer">{footer}</div>}
    </Modal>
  );
}
export function Field({
  name,
  label,
  value,
  change,
  type = "text",
  required = false,
  error,
  min,
  max,
}: {
  name?: string;
  label: string;
  value: string | number;
  change: (value: string) => void;
  type?: string;
  required?: boolean;
  error?: string;
  min?: number | string;
  max?: number | string;
}) {
  const id = useId();
  return (
    <label>
      <span id={`${id}-label`}>{label}</span>
      <input
        name={name}
        type={type}
        value={value}
        onChange={(e) => change(e.target.value)}
        aria-labelledby={`${id}-label`}
        aria-required={required || undefined}
        aria-invalid={!!error || undefined}
        aria-describedby={error ? `${id}-error` : undefined}
        min={min}
        max={max}
        step={type === "number" ? 1 : undefined}
      />
      {error && <FieldError id={`${id}-error`} message={error} />}
    </label>
  );
}
export function FieldError({ id, message }: { id?: string; message: string }) {
  return (
    <small className="field-error" id={id}>
      {message}
    </small>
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
  clearLabel = "Tất cả thời gian",
}: {
  from: string;
  to: string;
  setFrom: (v: string) => void;
  setTo: (v: string) => void;
  clearLabel?: string;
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
          aria-label="Tất cả thời gian"
          onClick={() => {
            setFrom("");
            setTo("");
          }}
        >
          {clearLabel}
        </Button>
      )}
    </div>
  );
}
