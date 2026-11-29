import { describe, expect, it } from "vitest";
import {
  ACTION_TIMER_NUDGE_SECONDS,
  DEFAULT_ACTION_TIMER_SECONDS,
  actionTimerDisplaySeconds,
  actionTimerRemainingSeconds,
  clientClockOffsetMs,
  formatActionTimerLabel,
  resolveActionTimerSeconds,
  serverSyncedNowMs,
} from "./actionTimer";

describe("actionTimer", () => {
  it("defaults to 60 seconds", () => {
    expect(DEFAULT_ACTION_TIMER_SECONDS).toBe(60);
    expect(resolveActionTimerSeconds(undefined)).toBe(60);
    expect(resolveActionTimerSeconds(null)).toBe(60);
    expect(resolveActionTimerSeconds(15)).toBe(60);
  });

  it("accepts configured options including off", () => {
    expect(resolveActionTimerSeconds(0)).toBe(0);
    expect(resolveActionTimerSeconds(30)).toBe(30);
    expect(resolveActionTimerSeconds(60)).toBe(60);
    expect(resolveActionTimerSeconds(120)).toBe(120);
  });

  it("labels off and seconds clearly", () => {
    expect(formatActionTimerLabel(0)).toBe("Off");
    expect(formatActionTimerLabel(60)).toBe("60s");
  });

  it("nudges at 15 seconds remaining", () => {
    expect(ACTION_TIMER_NUDGE_SECONDS).toBe(15);
  });

  it("corrects client clock skew via serverNow offset", () => {
    const serverNow = 1_700_000_060_000;
    const deadlineAt = serverNow + 60_000;
    // Client clock is 90s ahead — raw local math would already be expired.
    const skewedClientNow = serverNow + 90_000;
    const offset = clientClockOffsetMs(serverNow, skewedClientNow);
    const synced = serverSyncedNowMs(skewedClientNow, offset);
    expect(synced).toBe(serverNow);
    expect(
      actionTimerRemainingSeconds({ deadlineAt, nowMs: skewedClientNow })
    ).toBe(0);
    expect(
      actionTimerRemainingSeconds({ deadlineAt, nowMs: synced })
    ).toBe(60);
  });

  it("hides expired zeros from seat display", () => {
    expect(actionTimerDisplaySeconds(null)).toBeNull();
    expect(actionTimerDisplaySeconds(0)).toBeNull();
    expect(actionTimerDisplaySeconds(1)).toBe(1);
  });

  it("uses paused remaining when frozen", () => {
    expect(
      actionTimerRemainingSeconds({
        deadlineAt: null,
        nowMs: 0,
        paused: true,
        pausedRemainingMs: 12_400,
      })
    ).toBe(13);
  });
});
