import { describe, expect, it } from "vitest";
import {
  adjustPayoutsForHeadcount,
  payoutPercentsChanged,
} from "./rosterPayouts";

describe("adjustPayoutsForHeadcount", () => {
  it("keeps a valid 70/20/10 when headcount stays at 3+", () => {
    const result = adjustPayoutsForHeadcount({
      buyInCents: 2000,
      playerCount: 5,
      storedPercents: [70, 20, 10],
    });
    expect(result.payoutPercents).toEqual([70, 20, 10]);
    expect(result.payouts.reduce((a, b) => a + b, 0)).toBe(10_000);
  });

  it("switches to 80/20 when headcount drops to 2", () => {
    const result = adjustPayoutsForHeadcount({
      buyInCents: 2000,
      playerCount: 2,
      storedPercents: [70, 20, 10],
    });
    expect(result.payoutPercents).toEqual([80, 20]);
    expect(result.payouts).toEqual([3200, 800]);
  });

  it("switches to 100 when only one player remains", () => {
    const result = adjustPayoutsForHeadcount({
      buyInCents: 2000,
      playerCount: 1,
      storedPercents: [80, 20],
    });
    expect(result.payoutPercents).toEqual([100]);
    expect(result.payouts).toEqual([2000]);
  });
});

describe("payoutPercentsChanged", () => {
  it("detects length and value changes", () => {
    expect(payoutPercentsChanged([70, 20, 10], [70, 20, 10])).toBe(false);
    expect(payoutPercentsChanged([70, 20, 10], [80, 20])).toBe(true);
  });
});
