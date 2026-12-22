export const themes = [
  { id: "green", label: "Xanh lá" },
  { id: "dark", label: "Tối" },
  { id: "blue", label: "Xanh dương" },
  { id: "amber", label: "Vàng nâu" },
] as const;

export type Theme = (typeof themes)[number]["id"];
const storageKey = "shop-theme";

export function readTheme(): Theme {
  try {
    const saved = localStorage.getItem(storageKey);
    return themes.find(({ id }) => id === saved)?.id ?? "green";
  } catch {
    return "green";
  }
}

export function applyTheme(theme: Theme) {
  const root = document.documentElement;
  root.dataset.theme = theme;
  const chromeColor = getComputedStyle(root)
    .getPropertyValue("--sidebar")
    .trim();
  if (chromeColor) {
    document
      .querySelector('meta[name="theme-color"]')
      ?.setAttribute("content", chromeColor);
  }
}

export function saveTheme(theme: Theme) {
  applyTheme(theme);
  try {
    localStorage.setItem(storageKey, theme);
  } catch {
    // Applying a theme still works when browser storage is unavailable.
  }
}
