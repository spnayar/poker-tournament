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
  before: number[],
  after: number[]
): boolean {
  if (before.length !== after.length) return true;
  return before.some((n, i) => n !== after[i]);
}
