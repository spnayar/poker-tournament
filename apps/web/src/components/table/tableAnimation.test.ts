import { describe, expect, it } from "vitest";
import {
  ALL_IN_HOLE_PAUSE_MS,
  FLOP_CARD_STAGGER_SEC,
  getBoardRevealSchedule,
  getBoardRevealTotalMs,
  RUNOUT_FLOP_CARD_STAGGER_SEC,
  RUNOUT_STREET_PAUSE_SEC,
  shouldAnimateBoardReveal,
  STREET_CARD_STAGGER_SEC,
} from "./tableAnimation";

describe("shouldAnimateBoardReveal", () => {
  it("animates in-hand growth after seeing an empty board", () => {
    expect(shouldAnimateBoardReveal(0, 5, true)).toBe(true);
    expect(shouldAnimateBoardReveal(0, 3, true)).toBe(true);
    expect(shouldAnimateBoardReveal(3, 5, true)).toBe(true);
  });

  it("snaps mid-join when the first board is already dealt", () => {
    expect(shouldAnimateBoardReveal(0, 5, false)).toBe(false);
    expect(shouldAnimateBoardReveal(0, 3, false)).toBe(false);
  });

  it("does not animate shrinks or no-ops", () => {
    expect(shouldAnimateBoardReveal(5, 5, true)).toBe(false);
    expect(shouldAnimateBoardReveal(3, 0, true)).toBe(false);
  });
});

describe("getBoardRevealSchedule", () => {
  it("staggers a normal flop quickly", () => {
    const schedule = getBoardRevealSchedule(0, ["As", "Kd", "7c"]);
    expect(schedule).toEqual([
      { slot: 0, delayMs: 0 },
      { slot: 1, delayMs: Math.round(FLOP_CARD_STAGGER_SEC * 1000) },
      { slot: 2, delayMs: Math.round(FLOP_CARD_STAGGER_SEC * 2000) },
    ]);
    expect(getBoardRevealTotalMs(0, ["As", "Kd", "7c"])).toBeLessThan(2000);
  });

  it("staggers turn quickly", () => {
    const turn = getBoardRevealSchedule(3, ["As", "Kd", "7c", "2h"]);
    expect(turn).toEqual([{ slot: 3, delayMs: 0 }]);
    expect(getBoardRevealTotalMs(3, ["As", "Kd", "7c", "2h"])).toBeLessThan(
      1000
    );
    expect(STREET_CARD_STAGGER_SEC).toBeLessThan(0.6);
  });

  it("runs out preflop all-ins after hole pause then flop/turn/river", () => {
    const schedule = getBoardRevealSchedule(0, [
      "As",
      "Kd",
      "7c",
      "2h",
      "9s",
    ]);
    const holePause = ALL_IN_HOLE_PAUSE_MS / 1000;
    const flopDone = holePause + RUNOUT_FLOP_CARD_STAGGER_SEC * 2;
    const turnAt = flopDone + RUNOUT_STREET_PAUSE_SEC;
    const riverAt = turnAt + RUNOUT_STREET_PAUSE_SEC;
    expect(schedule).toEqual([
      { slot: 0, delayMs: Math.round(holePause * 1000) },
      {
        slot: 1,
        delayMs: Math.round((holePause + RUNOUT_FLOP_CARD_STAGGER_SEC) * 1000),
      },
      {
        slot: 2,
        delayMs: Math.round(
          (holePause + RUNOUT_FLOP_CARD_STAGGER_SEC * 2) * 1000
        ),
      },
      { slot: 3, delayMs: Math.round(turnAt * 1000) },
      { slot: 4, delayMs: Math.round(riverAt * 1000) },
    ]);
    expect(ALL_IN_HOLE_PAUSE_MS).toBe(1500);
    expect(RUNOUT_STREET_PAUSE_SEC).toBe(1.5);
    expect(schedule[3]!.delayMs - schedule[2]!.delayMs).toBe(
      Math.round(RUNOUT_STREET_PAUSE_SEC * 1000)
    );
    expect(schedule[4]!.delayMs - schedule[3]!.delayMs).toBe(
      Math.round(RUNOUT_STREET_PAUSE_SEC * 1000)
    );
  });

  it("pauses for holes then between turn and river on flop all-ins", () => {
    const schedule = getBoardRevealSchedule(3, [
      "As",
      "Kd",
      "7c",
      "2h",
      "9s",
    ]);
    const holePause = ALL_IN_HOLE_PAUSE_MS / 1000;
    expect(schedule).toEqual([
      {
        slot: 3,
        delayMs: Math.round((holePause + RUNOUT_STREET_PAUSE_SEC) * 1000),
      },
      {
        slot: 4,
        delayMs: Math.round((holePause + RUNOUT_STREET_PAUSE_SEC * 2) * 1000),
      },
    ]);
  });
});
