import { Palette } from "lucide-react";
import { themes, type Theme } from "../lib/theme";
import "./theme-picker.css";

export type ThemePickerProps = {
  theme: Theme;
  onThemeChange: (theme: Theme) => void;
};

export function ThemePicker({ theme, onThemeChange }: ThemePickerProps) {
  return (
    <label className="theme-picker" title="Đổi giao diện">
      <Palette size={16} aria-hidden="true" />
      <select
        aria-label="Giao diện"
        value={theme}
        onChange={(event) => {
          const next = themes.find(({ id }) => id === event.target.value);
          if (next) onThemeChange(next.id);
        }}
      >
        {themes.map(({ id, label }) => (
          <option value={id} key={id}>
            {label}
          </option>
        ))}
      </select>
    </label>
  );
}
