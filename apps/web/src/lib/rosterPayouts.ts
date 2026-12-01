import {
  computePayoutsFromPercents,
  payoutPercentsForHeadcount,
} from "@poker/protocol";

/** Recompute stored split + dollar places after a roster change before start. */
export function adjustPayoutsForHeadcount(opts: {
  buyInCents: number;
  playerCount: number;
  storedPercents: number[] | null | undefined;
}): { payoutPercents: number[]; payouts: number[] } {
  const payoutPercents = payoutPercentsForHeadcount(
    opts.storedPercents,
    opts.playerCount
  );
  const payouts = computePayoutsFromPercents(
    opts.buyInCents * opts.playerCount,
    payoutPercents,
    opts.playerCount
  );
  return { payoutPercents, payouts };
}

/** Persist only when the headcount forces a different split. */
export function payoutPercentsChanged(
  before: number[] | null | undefined,
  after: number[] | null | undefined
): boolean {
  const a = before ?? [];
  const b = after ?? [];
  if (a.length !== b.length) return true;
  return a.some((n, i) => n !== b[i]);
}
