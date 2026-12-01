/** Client-only table UI prefs (font scale). */

export const TABLE_FONT_SCALES = ["sm", "md", "lg", "xl"] as const;
export type TableFontScale = (typeof TABLE_FONT_SCALES)[number];

export const TABLE_FONT_SCALE_LABELS: Record<TableFontScale, string> = {
  sm: "Smaller",
  md: "Default",
  lg: "Bigger",
  xl: "Largest",
};

/** CSS multiplier applied via --table-font-scale on the play shell. */
export const TABLE_FONT_SCALE_VALUES: Record<TableFontScale, number> = {
  sm: 0.92,
  md: 1,
  lg: 1.12,
  xl: 1.24,
};

const FONT_KEY = "poker-table-font-scale";

/** Default is a notch above the old table type — fonts felt small. */
export function getTableFontScale(): TableFontScale {
  if (typeof window === "undefined") return "lg";
  const raw = localStorage.getItem(FONT_KEY);
  if (raw && (TABLE_FONT_SCALES as readonly string[]).includes(raw)) {
    return raw as TableFontScale;
  }
  return "lg";
}

export function setTableFontScale(scale: TableFontScale): void {
  if (typeof window === "undefined") return;
  localStorage.setItem(FONT_KEY, scale);
}
