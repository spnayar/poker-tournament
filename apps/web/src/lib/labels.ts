/** User-facing terminology: Game Night (container) → Tournament (single session). */

export function formatSessionLabel(gameNumber: number): string {
  return `Tournament ${gameNumber}`;
}

export function formatSessionLabelShort(gameNumber: number): string {
  return `Tournament #${gameNumber}`;
}

/** 1 → 1st, 2 → 2nd, 3 → 3rd, 4 → 4th, … */
export function formatFinishPlace(position: number): string {
  const n = Math.trunc(position);
  if (!Number.isFinite(n) || n < 1) return String(position);
  const mod100 = n % 100;
  if (mod100 >= 11 && mod100 <= 13) return `${n}th`;
  switch (n % 10) {
    case 1:
      return `${n}st`;
    case 2:
      return `${n}nd`;
    case 3:
      return `${n}rd`;
    default:
      return `${n}th`;
  }
}

export function formatSessionHistoryName(
  gameNightName: string,
  gameNumber: number
): string {
  return `${gameNightName} — ${formatSessionLabel(gameNumber)}`;
}
