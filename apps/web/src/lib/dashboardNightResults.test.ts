import { describe, expect, it } from "vitest";
import {
  nightHasOpenableResults,
  sessionNetCents,
} from "./dashboardNightResults";

describe("nightHasOpenableResults", () => {
  it("is true for closed nights even with no finished game rows yet", () => {
    expect(
      nightHasOpenableResults({ status: "FINISHED", finishedGames: [] })
    ).toBe(true);
  });

  it("is true when any finished tournament exists on a live night", () => {
    expect(
      nightHasOpenableResults({
        status: "RUNNING",
        finishedGames: [{ id: "g1" }],
      })
    ).toBe(true);
  });

  it("is false for a lobby with no finished tournaments", () => {
    expect(
      nightHasOpenableResults({ status: "LOBBY", finishedGames: [] })
    ).toBe(false);
  });
});

describe("sessionNetCents", () => {
  it("subtracts buy-in from payout", () => {
    expect(sessionNetCents(6000, 2000)).toBe(4000);
    expect(sessionNetCents(0, 2000)).toBe(-2000);
  });
});
