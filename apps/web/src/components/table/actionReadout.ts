const ACTION_RE =
  /^(fold|check|call|bet|raise|all-in)\b/i;

export function isPlayerActionReadout(action: string | null | undefined): boolean {
  if (!action) return false;
  return ACTION_RE.test(action.trim());
}

export function formatActionReadout(
  displayName: string,
  action: string
): string {
  const a = action.trim();
  const lower = a.toLowerCase();
  if (lower.startsWith("fold")) return `${displayName} folds`;
  if (lower.startsWith("check")) return `${displayName} checks`;
  if (lower.startsWith("call")) {
    const amount = a.replace(/^call\s*/i, "").trim();
    return amount
      ? `${displayName} calls ${amount}`
      : `${displayName} calls`;
  }
  if (lower.startsWith("raise to")) {
    return `${displayName} raises${a.slice("raise".length)}`;
  }
  if (lower.startsWith("raise")) {
    return `${displayName} raises${a.slice("raise".length)}`;
  }
  if (lower.startsWith("bet")) {
    return `${displayName} bets${a.slice("bet".length)}`;
  }
  if (lower.startsWith("all-in")) {
    return `${displayName} goes all-in`;
  }
  return `${displayName}: ${a}`;
}
