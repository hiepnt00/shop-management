import { useEffect, useId, useRef, useState } from "react";
import { Check, ChevronDown } from "lucide-react";
import { themes, type Theme } from "../lib/theme";
import "./theme-picker.css";

export type ThemePickerProps = {
  theme: Theme;
  onThemeChange: (theme: Theme) => void;
};

export function ThemePicker({ theme, onThemeChange }: ThemePickerProps) {
  const [open, setOpen] = useState(false);
  const wrapper = useRef<HTMLDivElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const menuId = useId();
  const selected = themes.find(({ id }) => id === theme) ?? themes[0];

  useEffect(() => {
    if (!open) return;
    const closeOutside = (event: PointerEvent) => {
      if (
        event.target instanceof Node &&
        !wrapper.current?.contains(event.target)
      )
        setOpen(false);
    };
    document.addEventListener("pointerdown", closeOutside);
    return () => document.removeEventListener("pointerdown", closeOutside);
  }, [open]);

  return (
    <div
      ref={wrapper}
      className="theme-picker"
      onKeyDown={(event) => {
        if (event.key !== "Escape" || !open) return;
        event.preventDefault();
        setOpen(false);
        trigger.current?.focus();
      }}
      onBlur={(event) => {
        if (
          event.relatedTarget &&
          !event.currentTarget.contains(event.relatedTarget)
        )
          setOpen(false);
      }}
    >
      <button
        ref={trigger}
        type="button"
        className="theme-trigger"
        aria-label={"Giao diện hiện tại: " + selected.label}
        aria-expanded={open}
        aria-controls={menuId}
        title="Đổi giao diện"
        onClick={() => setOpen(!open)}
      >
        <span className="theme-swatch" data-swatch={theme} aria-hidden="true" />
        {selected.label}
        <ChevronDown size={14} aria-hidden="true" />
      </button>
      {open && (
        <div
          id={menuId}
          className="theme-options"
          role="group"
          aria-label="Chọn giao diện"
        >
          {themes.map(({ id, label }) => (
            <button
              key={id}
              type="button"
              aria-pressed={id === theme}
              onClick={() => {
                onThemeChange(id);
                setOpen(false);
                trigger.current?.focus();
              }}
            >
              <span
                className="theme-swatch"
                data-swatch={id}
                aria-hidden="true"
              />
              {label}
              {id === theme && <Check size={14} aria-hidden="true" />}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
