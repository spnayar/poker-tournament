import type { HandResult, ShownHand } from "@poker/protocol";

export interface AggregatedWinner {
  seatId: number;
  displayName: string;
  avatarUrl: string | null;
  amount: number;
  handName?: string;
  wonByFold?: boolean;
  bestHand?: string[];
  holeCards?: string[];
}

/** Merge multi-pot awards and attach shown hole cards / best five. */
export function aggregateWinners(
  result: HandResult,
  shownCards: ShownHand[]
): AggregatedWinner[] {
  const map = new Map<number, AggregatedWinner>();

  for (const w of result.winners) {
    const shown = shownCards.find((s) => s.seatId === w.seatId);
    const bestHand = shown?.bestHand;
    const holeCards = shown?.holeCards;
    const existing = map.get(w.seatId);
    if (existing) {
      existing.amount += w.amount;
      if (w.handName) existing.handName = w.handName;
      if (bestHand) existing.bestHand = bestHand;
      if (holeCards) existing.holeCards = holeCards;
    } else {
      map.set(w.seatId, {
        seatId: w.seatId,
        displayName: w.displayName,
        avatarUrl: w.avatarUrl,
        amount: w.amount,
        handName: w.handName,
        wonByFold: w.wonByFold,
        bestHand,
        holeCards,
      });
    }
  }

  return [...map.values()].sort((a, b) => b.amount - a.amount);
}

export function winnerHeadline(
  winner: AggregatedWinner,
  multi: boolean
): string {
  const name = winner.displayName.trim();
  const isYou = /^you$/i.test(name);
  if (multi) {
    return isYou ? "You take the pot" : `${name} takes the pot`;
  }
  return isYou ? "You win" : `${name} wins`;
}

/** Hand name at showdown, or fold-win copy (with/without a reveal). */
export function winnerDetail(winner: AggregatedWinner): string {
  if (winner.wonByFold) {
    return winner.holeCards && winner.holeCards.length > 0
      ? "Showed after everyone folded"
      : "Everyone else folded";
  }
  return winner.handName ?? "Winning hand";
}

/**
 * Cards to show on the win overlay: engine best-five (pairs/trips grouped)
 * when present, otherwise revealed hole cards (fold-win show).
 */
export function winnerDisplayCards(winner: AggregatedWinner): string[] {
  if (winner.bestHand && winner.bestHand.length > 0) {
    return winner.bestHand;
  }
  return winner.holeCards ?? [];
}
