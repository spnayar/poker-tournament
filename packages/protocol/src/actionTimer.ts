import { z } from "zod";

/** Seconds options for game-night action timers. 0 = timer off. */
export const ACTION_TIMER_SECONDS_OPTIONS = [0, 30, 45, 60, 90, 120] as const;
export type ActionTimerSeconds = (typeof ACTION_TIMER_SECONDS_OPTIONS)[number];

export const DEFAULT_ACTION_TIMER_SECONDS: ActionTimerSeconds = 60;

/** Personal nudge when this many seconds remain on the acting player's clock. */
export const ACTION_TIMER_NUDGE_SECONDS = 15;

export const ActionTimerSecondsSchema = z
  .number()
  .int()
  .refine(
    (n): n is ActionTimerSeconds =>
      (ACTION_TIMER_SECONDS_OPTIONS as readonly number[]).includes(n),
    { message: "Invalid action timer seconds" }
  );

export function resolveActionTimerSeconds(
  value: unknown
): ActionTimerSeconds {
  const parsed = ActionTimerSecondsSchema.safeParse(value);
  return parsed.success ? parsed.data : DEFAULT_ACTION_TIMER_SECONDS;
}

export function formatActionTimerLabel(seconds: number): string {
  if (seconds <= 0) return "Off";
  return `${seconds}s`;
}

/** Offset to add to client Date.now() to approximate server time. */
export function clientClockOffsetMs(
  serverNow: number,
  clientNow: number
): number {
  return serverNow - clientNow;
}

export function serverSyncedNowMs(
  clientNow: number,
  clockOffsetMs: number
): number {
  return clientNow + clockOffsetMs;
}

/**
 * Whole seconds left on the action clock.
 * `nowMs` should be server-synced (local now + clock offset from TABLE_STATE).
 * Returns null when there is no active countdown to show.
 */
export function actionTimerRemainingSeconds(opts: {
  deadlineAt: number | null | undefined;
  nowMs: number;
  paused?: boolean;
  pausedRemainingMs?: number | null;
}): number | null {
  if (opts.paused) {
    if (opts.pausedRemainingMs == null) return null;
    return Math.max(0, Math.ceil(opts.pausedRemainingMs / 1000));
  }
  if (opts.deadlineAt == null) return null;
  return Math.max(0, Math.ceil((opts.deadlineAt - opts.nowMs) / 1000));
}

/**
 * Seat/badge display value: never surface a stuck red "0s" while a turn is
 * still healthy — hide expired zeros (waiting / about to resync).
 */
export function actionTimerDisplaySeconds(
  remaining: number | null
): number | null {
  if (remaining == null || remaining <= 0) return null;
  return remaining;
}
