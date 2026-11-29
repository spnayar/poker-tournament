/**
 * Dashboard My Game Nights → results. A night is openable when it has at least
 * one finished tournament session (or the night itself is closed).
 */

export type DashboardFinishedGame = {
  id: string;
  gameNumber: number;
  chopped: boolean;
  /** Viewer's finish place when they played; null if absent. */
  myFinishPosition: number | null;
  /** Viewer's payout cents; null if absent. */
  myPayoutCents: number | null;
};

export function nightHasOpenableResults(opts: {
  status: string;
  finishedGames: ReadonlyArray<{ id: string }>;
}): boolean {
  if (opts.status === "FINISHED") return true;
  return opts.finishedGames.length > 0;
}

/** Net ledger for one finished session (payout − buy-in). */
export function sessionNetCents(
  payoutCents: number,
  buyInCents: number
): number {
  return payoutCents - buyInCents;
}
