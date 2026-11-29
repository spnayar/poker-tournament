/**
 * Between-hand Deal controls. Must stay available even when HAND_RESULT was
 * missed (reconnect) or cleared — phase hand-complete is enough.
 *
 * The button seat deals while available. The host may always Deal as well
 * (forgetful button holders, away/skipped dealers, or missing next seat) —
 * copy must name the real button holder when host ≠ dealer.
 */

export function isAwaitingNextHand(opts: {
  phase: string;
  gameFinished: boolean;
  boardRevealing: boolean;
}): boolean {
  return (
    !opts.gameFinished &&
    opts.phase === "hand-complete" &&
    !opts.boardRevealing
  );
}

export function canDealNextHand(opts: {
  awaitingNextHand: boolean;
  awaitingFirstDeal: boolean;
  mySeatId: number | null | undefined;
  nextDealerSeat: number | null | undefined;
  isHost: boolean;
  nextDealerUnavailable: boolean;
}): boolean {
  if (!opts.awaitingNextHand && !opts.awaitingFirstDeal) return false;
  if (opts.mySeatId == null) return false;

  // Available button seat deals. Away/skipped button does not keep Deal —
  // host override covers that (including when the host is the away dealer).
  if (opts.nextDealerSeat === opts.mySeatId && !opts.nextDealerUnavailable) {
    return true;
  }

  // Host can always deal for a forgetful / away / missing button holder.
  return opts.isHost;
}

export function shouldShowDealNextBar(opts: {
  awaitingNextHand: boolean;
  awaitingFirstDeal: boolean;
  nextDealerSeat: number | null | undefined;
  isHost: boolean;
}): boolean {
  if (!opts.awaitingNextHand && !opts.awaitingFirstDeal) return false;
  if (opts.nextDealerSeat != null) return true;
  // Tournament should finish when no next dealer; host still needs a path
  // if finish hasn't arrived yet (show bar with host deal / waiting copy).
  return opts.isHost && opts.awaitingNextHand;
}

/** Viewer is the next button seat (not merely host dealing for them). */
export function isViewerNextDealer(opts: {
  mySeatId: number | null | undefined;
  nextDealerSeat: number | null | undefined;
}): boolean {
  return (
    opts.mySeatId != null &&
    opts.nextDealerSeat != null &&
    opts.mySeatId === opts.nextDealerSeat
  );
}

/** Toast title when the viewer can Deal. */
export function dealPromptToastTitle(opts: {
  isViewerDealer: boolean;
  dealerName: string;
  dealerAway: boolean;
}): string {
  if (opts.isViewerDealer) return "Your turn to deal";
  if (opts.dealerAway) return `${opts.dealerName} is away — you can deal`;
  return `${opts.dealerName}'s turn to deal`;
}

/** Supporting hint under the deal title. */
export function dealPromptFooterHint(opts: {
  isViewerDealer: boolean;
  dealerName: string;
}): string {
  if (opts.isViewerDealer) return "Your button — deal when ready.";
  return `${opts.dealerName} has the button — you can Deal for them.`;
}

/** Deal button label — names the button holder when host is dealing for them. */
export function dealPromptButtonLabel(opts: {
  isViewerDealer: boolean;
  dealerName: string;
  pending: boolean;
}): string {
  if (opts.pending) return "Dealing…";
  if (opts.isViewerDealer) return "Deal";
  return `Deal for ${opts.dealerName}`;
}
