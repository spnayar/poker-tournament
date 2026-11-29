import { describe, expect, it } from "vitest";
import { roomMatchesRunningGame } from "./roomGameMatch";

describe("roomMatchesRunningGame", () => {
  it("matches the same game number and id", () => {
    expect(
      roomMatchesRunningGame(
        { gameNumber: 2, gameId: "g2" },
        { gameNumber: 2, id: "g2" }
      )
    ).toBe(true);
  });

  it("rejects a prior tourney room when a new game is running", () => {
    expect(
      roomMatchesRunningGame(
        { gameNumber: 1, gameId: "g1" },
        { gameNumber: 2, id: "g2" }
      )
    ).toBe(false);
  });

  it("rejects when game ids diverge even if numbers match", () => {
    expect(
      roomMatchesRunningGame(
        { gameNumber: 1, gameId: "old" },
        { gameNumber: 1, id: "new" }
      )
    ).toBe(false);
  });
});
