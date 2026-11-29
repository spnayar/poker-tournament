/**
 * Protocol/engine ranks use a single char (`T` for ten). UI labels use `10`.
 * Keep encoding as-is; only call this at render / email-format boundaries.
 */
export function formatRankDisplay(rank: string): string {
  return rank === "T" ? "10" : rank;
}

/** Unicode suit glyphs for plain-text / email. */
export const SUIT_SYMBOLS: Record<string, string> = {
  c: "♣",
  d: "♦",
  h: "♥",
  s: "♠",
};

/**
 * Four-color deck on light card faces — clubs≠spades, diamonds≠hearts.
 * Tailwind classes for `bg-slate-50` PlayingCards.
 */
export const SUIT_FACE_COLORS: Record<string, string> = {
  c: "text-emerald-700",
  d: "text-blue-600",
  h: "text-red-600",
  s: "text-slate-950",
};

/** Four-color on dark Action Log chips (white mini faces). */
export const SUIT_LOG_COLORS: Record<string, string> = {
  c: "text-emerald-600",
  d: "text-blue-500",
  h: "text-red-500",
  s: "text-slate-900",
};

export function suitSymbol(suit: string): string {
  return SUIT_SYMBOLS[suit] ?? suit;
}

export function suitFaceColorClass(suit: string): string {
  return SUIT_FACE_COLORS[suit] ?? "text-slate-900";
}

export function suitLogColorClass(suit: string): string {
  return SUIT_LOG_COLORS[suit] ?? "text-slate-900";
}
