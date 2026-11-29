import { describe, expect, it } from "vitest";
import {
  aggregateWinners,
  winnerDetail,
  winnerDisplayCards,
  winnerHeadline,
} from "./handResultDisplay";
import type { HandResult, ShownHand } from "@poker/protocol";

const baseResult: HandResult = {
  handNumber: 7,
  totalAwarded: 900,
  winners: [
    {
      seatId: 0,
      displayName: "Alex",
      avatarUrl: null,
      amount: 900,
      potIndex: 0,
      handName: "Two Pair, Aces and Nines",
    },
  ],
  shownCards: [],
};

const shown: ShownHand[] = [
  {
    seatId: 0,
    holeCards: ["Ah", "9d"],
    bestHand: ["Ah", "Ad", "9d", "9c", "Ks"],
  },
];

describe("handResultDisplay", () => {
  it("aggregates multi-pot wins and attaches shown hole cards", () => {
    const result: HandResult = {
      ...baseResult,
      totalAwarded: 1200,
      winners: [
        {
          seatId: 0,
          displayName: "Alex",
          avatarUrl: null,
          amount: 800,
          potIndex: 0,
          handName: "Flush, Ace High",
        },
        {
          seatId: 0,
          displayName: "Alex",
          avatarUrl: null,
          amount: 400,
          potIndex: 1,
          handName: "Flush, Ace High",
        },
      ],
    };

    const rows = aggregateWinners(result, shown);
    expect(rows).toHaveLength(1);
    expect(rows[0]?.amount).toBe(1200);
    expect(rows[0]?.holeCards).toEqual(["Ah", "9d"]);
    expect(rows[0]?.bestHand).toEqual(["Ah", "Ad", "9d", "9c", "Ks"]);
    expect(rows[0]?.handName).toBe("Flush, Ace High");
  });

  it("prefers ordered best-five cards over hole cards for the overlay", () => {
    const [primary] = aggregateWinners(baseResult, shown);
    expect(winnerDisplayCards(primary!)).toEqual([
      "Ah",
      "Ad",
      "9d",
      "9c",
      "Ks",
    ]);
  });

  it("falls back to hole cards when best-five is empty (fold-win reveal)", () => {
    expect(
      winnerDisplayCards({
        seatId: 1,
        displayName: "Blake",
        avatarUrl: null,
        amount: 450,
        wonByFold: true,
        holeCards: ["Qs", "Qd"],
        bestHand: [],
      })
    ).toEqual(["Qs", "Qd"]);
  });

  it("names the winner and showdown hand without truncating suitless labels", () => {
    const [primary] = aggregateWinners(baseResult, shown);
    expect(primary).toBeDefined();
    expect(winnerHeadline(primary!, false)).toBe("Alex wins");
    expect(winnerDetail(primary!)).toBe("Two Pair, Aces and Nines");
    expect(
      winnerHeadline(
        { ...primary!, displayName: "You" },
        false
      )
    ).toBe("You win");
  });

  it("uses fold-win copy and updates when cards are shown", () => {
    const foldWin: HandResult = {
      ...baseResult,
      winners: [
        {
          seatId: 1,
          displayName: "Blake",
          avatarUrl: null,
          amount: 450,
          potIndex: 0,
          wonByFold: true,
        },
      ],
    };

    const before = aggregateWinners(foldWin, [])[0]!;
    expect(winnerHeadline(before, false)).toBe("Blake wins");
    expect(winnerDetail(before)).toBe("Everyone else folded");

    const after = aggregateWinners(foldWin, [
      { seatId: 1, holeCards: ["Qs", "Qd"], bestHand: [] },
    ])[0]!;
    expect(winnerDetail(after)).toBe("Showed after everyone folded");
  });
});
