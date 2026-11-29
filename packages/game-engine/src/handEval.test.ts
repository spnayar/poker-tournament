import { describe, it, expect } from "vitest";
import {
  evaluateHand,
  findPotWinners,
  formatHandDescr,
} from "./handEval";

describe("formatHandDescr", () => {
  it("strips suits from flush / straight-flush high labels", () => {
    expect(formatHandDescr("Flush, Ah High")).toBe("Flush, A High");
    expect(formatHandDescr("Flush, 10h High")).toBe("Flush, 10 High");
    expect(formatHandDescr("Straight Flush, 9h High")).toBe(
      "Straight Flush, 9 High"
    );
  });

  it("leaves other hand labels unchanged", () => {
    expect(formatHandDescr("Pair, A's")).toBe("Pair, A's");
    expect(formatHandDescr("Straight, A High")).toBe("Straight, A High");
    expect(formatHandDescr("A High")).toBe("A High");
    expect(formatHandDescr("Full House, A's over 2's")).toBe(
      "Full House, A's over 2's"
    );
    expect(formatHandDescr("Royal Flush")).toBe("Royal Flush");
  });
});

describe("evaluateHand", () => {
  it("returns the five cards that make the best hand", () => {
    const result = evaluateHand(
      0,
      ["As", "Ks"],
      ["Qs", "Js", "Ts", "2c", "3d"]
    );

    expect(result.cards).toHaveLength(5);
    expect(result.hand.descr).toContain("Flush");
    expect(result.cards).toEqual(["As", "Ks", "Qs", "Js", "Ts"]);
  });

  it("groups pair / trips cards together in the best-five order", () => {
    // Screenshot case: hole 5s/8c, board includes a five — pair of fives first.
    const pair = evaluateHand(
      0,
      ["5s", "8c"],
      ["5d", "2h", "9c", "Jc", "3d"]
    );
    expect(formatHandDescr(pair.hand.descr)).toBe("Pair, 5's");
    expect(pair.cards).toEqual(["5s", "5d", "Jc", "9c", "8c"]);

    const trips = evaluateHand(
      1,
      ["7h", "2c"],
      ["7d", "7s", "As", "Kd", "3c"]
    );
    expect(trips.cards.slice(0, 3)).toEqual(["7h", "7d", "7s"]);

    const twoPair = evaluateHand(
      2,
      ["Ah", "9d"],
      ["Ad", "9c", "Ks", "2c", "3d"]
    );
    expect(twoPair.cards).toEqual(["Ah", "Ad", "9d", "9c", "Ks"]);
  });

  it("exposes rank-only hand names for showdown copy", () => {
    const flush = evaluateHand(
      0,
      ["Ah", "Kh"],
      ["Qh", "Jh", "9h", "2c", "3d"]
    );
    const { handName } = findPotWinners([flush]);
    expect(handName).toBe("Flush, A High");
  });

  it("ranks aces over kings at showdown", () => {
    const board = ["2c", "3d", "7h", "8s", "9c"];
    const bob = evaluateHand(0, ["Ad", "Ah"], board);
    const alice = evaluateHand(1, ["Kd", "Kh"], board);
    const { winners } = findPotWinners([bob, alice]);
    expect(winners.map((w) => w.seatId)).toEqual([0]);
  });
});
