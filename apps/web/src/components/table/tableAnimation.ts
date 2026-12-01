/** Seconds between each hole card dealt to a player. */
export const HOLE_CARD_DELAY_SEC = 0.22;

/** Seconds between each flop card when the flop is revealed (normal betting). */
export const FLOP_CARD_STAGGER_SEC = 0.4;

/** Seconds before a single turn or river card (normal betting). */
export const STREET_CARD_STAGGER_SEC = 0.35;

/** Seconds between flop cards during an all-in runout (preflop shove). */
export const RUNOUT_FLOP_CARD_STAGGER_SEC = 0.35;

/**
 * Pause after flop before turn, and after turn before river, during an
 * all-in runout (flop → pause → turn → pause → river).
 */
export const RUNOUT_STREET_PAUSE_SEC = 1.5;

/** @deprecated Use RUNOUT_STREET_PAUSE_SEC */
export const RUNOUT_FLOP_PAUSE_SEC = RUNOUT_STREET_PAUSE_SEC;

/** @deprecated Use RUNOUT_STREET_PAUSE_SEC */
export const RUNOUT_STREET_DELAY_SEC = RUNOUT_STREET_PAUSE_SEC;

/** @deprecated Use RUNOUT_STREET_PAUSE_SEC */
export const RUNOUT_CARD_STAGGER_SEC = RUNOUT_STREET_PAUSE_SEC;

/** Community card flip animation duration (seconds). */
export const COMMUNITY_FLIP_DURATION_SEC = 0.4;

/** Hole card deal animation duration (seconds). */
export const HOLE_CARD_DEAL_DURATION_SEC = 0.35;

/**
 * All-in runout: pause after flipping hole cards before the board starts
 * dealing (flop/turn/river suspense).
 */
export const ALL_IN_HOLE_PAUSE_MS = 1500;

/** Brief pause after the last community card before showing hand result. */
export const POST_REVEAL_PAUSE_MS = 600;

/**
 * Whether the felt should stagger a board length increase.
 * Mid-join / late hydrate (first paint already has cards, never saw empty) snaps.
 */
export function shouldAnimateBoardReveal(
  prevLength: number,
  nextLength: number,
  sawEmptyBoard: boolean
): boolean {
  if (nextLength <= prevLength) return false;
  if (!sawEmptyBoard && prevLength === 0) return false;
  return true;
}

/**
 * Schedule (ms from now) when each new board slot should appear.
 * Returns entries sorted by slot index.
 */
export function getBoardRevealSchedule(
  prevLength: number,
  nextBoard: string[]
): { slot: number; delayMs: number }[] {
  const nextLength = nextBoard.length;
  if (nextLength <= prevLength) return [];

  const ms = (sec: number) => Math.round(sec * 1000);

  // Full board runout (e.g. preflop all-in): hole pause, then flop, pause, turn, river.
  if (prevLength === 0 && nextLength === 5) {
    const holePause = ALL_IN_HOLE_PAUSE_MS / 1000;
    const flopDone = holePause + RUNOUT_FLOP_CARD_STAGGER_SEC * 2;
    const turnAt = flopDone + RUNOUT_STREET_PAUSE_SEC;
    const riverAt = turnAt + RUNOUT_STREET_PAUSE_SEC;
    return [
      { slot: 0, delayMs: ms(holePause) },
      { slot: 1, delayMs: ms(holePause + RUNOUT_FLOP_CARD_STAGGER_SEC) },
      { slot: 2, delayMs: ms(holePause + RUNOUT_FLOP_CARD_STAGGER_SEC * 2) },
      { slot: 3, delayMs: ms(turnAt) },
      { slot: 4, delayMs: ms(riverAt) },
    ];
  }

  // Turn + river runout (board jumps 3 → 5, e.g. flop all-in).
  if (prevLength === 3 && nextLength === 5) {
    const holePause = ALL_IN_HOLE_PAUSE_MS / 1000;
    return [
      { slot: 3, delayMs: ms(holePause + RUNOUT_STREET_PAUSE_SEC) },
      {
        slot: 4,
        delayMs: ms(holePause + RUNOUT_STREET_PAUSE_SEC * 2),
      },
    ];
  }

  // River-only runout (board jumps 4 → 5, e.g. turn all-in).
  if (prevLength === 4 && nextLength === 5) {
    const holePause = ALL_IN_HOLE_PAUSE_MS / 1000;
    return [{ slot: 4, delayMs: ms(holePause + RUNOUT_STREET_PAUSE_SEC) }];
  }

  const newCount = nextLength - prevLength;
  const isFlop = prevLength === 0 && newCount === 3;
  const staggerSec = isFlop
    ? FLOP_CARD_STAGGER_SEC
    : STREET_CARD_STAGGER_SEC;

  const entries: { slot: number; delayMs: number }[] = [];
  for (let i = 0; i < newCount; i++) {
    entries.push({
      slot: prevLength + i,
      delayMs: ms(i * staggerSec),
    });
  }
  return entries;
}

export function getBoardRevealTotalMs(
  prevLength: number,
  nextBoard: string[]
): number {
  const schedule = getBoardRevealSchedule(prevLength, nextBoard);
  if (schedule.length === 0) return 0;
  const last = schedule[schedule.length - 1]!;
  return last.delayMs + Math.round(COMMUNITY_FLIP_DURATION_SEC * 1000);
}
