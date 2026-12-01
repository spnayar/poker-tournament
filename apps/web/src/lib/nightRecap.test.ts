import { describe, it, expect } from "vitest";
import {
  aggregateNightFunFacts,
  buildNightRecapHtml,
  buildNightRecapText,
  computeNightItm,
  formatCardsPlain,
} from "./nightRecap";
import type { NightRecapPayload } from "./nightRecap";
import { LEDGER_DISCLAIMER } from "./utils";
import { SETTLE_UP_DISCLAIMER } from "./settleUp";
import { CLUB_INSTAGRAM_HANDLE, CLUB_INSTAGRAM_URL } from "./clubContact";
import { formatFinishPlace } from "./labels";

function samplePayload(): NightRecapPayload {
  return {
    nightName: "Friday Friction",
    ledger: [
      {
        userId: "alice",
        displayName: "Alice",
        gamesPlayed: 2,
        totalBuyInCents: 4000,
        totalPayoutCents: 7000,
        netCents: 3000,
      },
      {
        userId: "bob",
        displayName: "Bob",
        gamesPlayed: 2,
        totalBuyInCents: 4000,
        totalPayoutCents: 1000,
        netCents: -3000,
      },
    ],
    transfers: [
      {
        fromUserId: "bob",
        fromDisplayName: "Bob",
        toUserId: "alice",
        toDisplayName: "Alice",
        amountCents: 3000,
      },
    ],
    settleUpByUserId: {
      alice: [
        { provider: "VENMO", contact: "@alice-pays" },
        { provider: "ZELLE", contact: "555-0100" },
      ],
    },
    stats: {
      tournamentCount: 2,
      totalHands: 47,
      winners: [
        {
          gameNumber: 1,
          buyInCents: 2000,
          places: [
            {
              displayName: "Alice",
              finishPosition: 1,
              payoutCents: 4000,
              netCents: 2000,
            },
            {
              displayName: "Bob",
              finishPosition: 2,
              payoutCents: 0,
              netCents: -2000,
            },
          ],
        },
        {
          gameNumber: 2,
          buyInCents: 2000,
          places: [
            {
              displayName: "Alice",
              finishPosition: 1,
              payoutCents: 3000,
              netCents: 1000,
            },
            {
              displayName: "Bob",
              finishPosition: 2,
              payoutCents: 1000,
              netCents: -1000,
            },
          ],
        },
      ],
      itm: [{ displayName: "Alice", count: 2 }],
      handsWon: [
        { displayName: "Alice", count: 28 },
        { displayName: "Bob", count: 19 },
      ],
      flopsSeen: [
        { displayName: "Alice", percent: 72, seen: 34, dealt: 47 },
        { displayName: "Bob", percent: 55, seen: 26, dealt: 47 },
      ],
      knockouts: [
        { displayName: "Alice", count: 3 },
        { displayName: "Bob", count: 1 },
      ],
      largestPot: {
        amountChips: 12400,
        winnerNames: ["Alice"],
        gameNumber: 2,
        handNumber: 18,
      },
      bestHand: {
        displayName: "Bob",
        handName: "Four of a Kind, Aces",
        cards: ["As", "Ah", "Ad", "Ac", "Kh"],
        gameNumber: 1,
        handNumber: 9,
      },
    },
    createUrl: "https://www.pokertableclub.com/dashboard",
  };
}

describe("night recap email", () => {
  it("leads with settlement and includes settle-up methods for who is owed", () => {
    const html = buildNightRecapHtml(samplePayload());
    expect(html).toContain("Night settlement");
    expect(html).toContain("Venmo:");
    expect(html).toContain("@alice-pays");
    expect(html).toContain("venmo://paycharge");
    expect(html).toContain("Zelle: 555-0100");
    expect(html).toContain("Bob");
    expect(html).toContain("Alice");
    expect(html).toContain("$30.00");
    expect(html).toContain("Night highlights");
    expect(html).toContain("Run your own game night");
    expect(html).toContain(SETTLE_UP_DISCLAIMER);
    expect(html).not.toContain(LEDGER_DISCLAIMER);
    expect(html).toContain('aria-label="Hands won pie chart"');
    expect(html.indexOf("Night settlement")).toBeLessThan(
      html.indexOf("Night highlights")
    );
  });

  it("includes fun facts after settlement", () => {
    const html = buildNightRecapHtml(samplePayload());
    expect(html).toContain("Fun facts");
    expect(html).toContain("Best hand of the night");
    expect(html).toContain("Four of a Kind, Aces");
    expect(html).toContain("A♠ A♥ A♦ A♣ K♥");
    expect(html).toContain("Largest pot");
    expect(html).toContain("12,400");
    expect(html).toContain("Hands won");
    expect(html).toContain("Knockout kings");
    expect(html.indexOf("Night settlement")).toBeLessThan(
      html.indexOf("Fun facts")
    );
  });

  it("lists every place with net after buy-in for each game", () => {
    const html = buildNightRecapHtml(samplePayload());
    expect(html).toContain("Tournament #1");
    expect(html).toContain("1st");
    expect(html).toContain("2nd");
    expect(html).toContain("+$20.00");
    expect(html).toContain("-$20.00");
    expect(html).toContain("$40.00 payout");
    expect(html).toContain("$20.00 buy-in");
    expect(html).not.toContain("stacked for");
    const text = buildNightRecapText(samplePayload());
    expect(text).toContain("Tournament #1 ($20.00 buy-in)");
    expect(text).toContain("1st Alice: +$20.00 (payout $40.00)");
    expect(text).toContain("2nd Bob: -$20.00 (payout $0.00)");
  });

  it("labels chops and keeps losing cashes out of ITM copy", () => {
    const payload = samplePayload();
    payload.stats.winners = [
      {
        gameNumber: 1,
        buyInCents: 2000,
        places: [
          {
            displayName: "Alice",
            finishPosition: 1,
            payoutCents: 4000,
            netCents: 2000,
          },
          {
            displayName: "Bob",
            finishPosition: 2,
            payoutCents: 0,
            netCents: -2000,
          },
        ],
      },
      {
        gameNumber: 2,
        buyInCents: 2000,
        chopped: true,
        places: [
          {
            displayName: "Bob",
            finishPosition: 1,
            payoutCents: 2030,
            netCents: 30,
          },
          {
            displayName: "Alice",
            finishPosition: 2,
            payoutCents: 1970,
            netCents: -30,
          },
        ],
      },
    ];
    // Bob cashed below buy-in elsewhere / night down — must not appear as ITM.
    payload.stats.itm = [{ displayName: "Alice", count: 1 }];
    const html = buildNightRecapHtml(payload);
    expect(html).toContain("chopped");
    expect(html).toContain("Tournament #2");
    expect(html).toContain("In the money");
    expect(html).toContain("Alice");
    expect(html).not.toMatch(/In the money[^<]*Bob/);
    const text = buildNightRecapText(payload);
    expect(text).toContain("Tournament #2 chopped");
    expect(text).toContain("1st Bob: +$0.30");
    expect(text).not.toContain("Bob won Tournament #2");
  });

  it("omits night-down players from ITM even if they cashed once", () => {
    const payload = samplePayload();
    // Simulate a payload where Bob cashed for less than buy-in and is down overall.
    payload.stats.itm = [{ displayName: "Alice", count: 2 }];
    const html = buildNightRecapHtml(payload);
    expect(html).toContain("In the money");
    expect(html).toContain("Alice");
    expect(html).not.toMatch(/In the money[^<]*Bob/);
  });

  it("formats negative ledger nets as -$X.XX", () => {
    const html = buildNightRecapHtml(samplePayload());
    expect(html).toContain("-$30.00");
    expect(html).not.toContain("$-30.00");
  });

  it("builds plain text with pay-outs, fun facts, CTA, and Instagram", () => {
    const text = buildNightRecapText(samplePayload());
    expect(text).toContain("Suggested pay-outs:");
    expect(text).toContain("Bob → Alice: $30.00");
    expect(text).toContain("Venmo: @alice-pays");
    expect(text).toContain("Best hand of the night: Bob");
    expect(text).toContain("Hands won: Alice 28, Bob 19");
    expect(text).toContain("Most knockouts: Alice 3, Bob 1");
    expect(text).toContain("Largest pot: 12,400 chips");
    expect(text).toContain("Run your own game night:");
    expect(text).toContain(
      `Follow @${CLUB_INSTAGRAM_HANDLE} on Instagram: ${CLUB_INSTAGRAM_URL}`
    );
  });

  it("includes Instagram follow CTA in HTML", () => {
    const html = buildNightRecapHtml(samplePayload());
    expect(html).toContain(CLUB_INSTAGRAM_URL);
    expect(html).toContain(`@${CLUB_INSTAGRAM_HANDLE}`);
    expect(html).toContain("on Instagram");
  });

  it("formats showdown cards for email", () => {
    expect(formatCardsPlain(["As", "Ah", "Ad", "Ac", "Kh"])).toBe(
      "A♠ A♥ A♦ A♣ K♥"
    );
  });

  it("renders tens as 10 in email card glyphs", () => {
    expect(formatCardsPlain(["Ts", "Td", "9h"])).toBe("10♠ 10♦ 9♥");
  });
});

describe("formatFinishPlace", () => {
  it("uses English ordinals", () => {
    expect(formatFinishPlace(1)).toBe("1st");
    expect(formatFinishPlace(2)).toBe("2nd");
    expect(formatFinishPlace(3)).toBe("3rd");
    expect(formatFinishPlace(4)).toBe("4th");
    expect(formatFinishPlace(11)).toBe("11th");
    expect(formatFinishPlace(21)).toBe("21st");
  });
});

describe("computeNightItm", () => {
  it("excludes cashes that are down after buy-in and night-down players", () => {
    const itm = computeNightItm({
      buyInCents: 2000,
      ledger: [
        { userId: "alice", netCents: 3000 },
        { userId: "bob", netCents: -1000 },
        { userId: "carol", netCents: 500 },
      ],
      games: [
        {
          results: [
            { userId: "alice", displayName: "Alice", payoutCents: 5000 },
            { userId: "bob", displayName: "Bob", payoutCents: 1500 },
            { userId: "carol", displayName: "Carol", payoutCents: 500 },
          ],
        },
        {
          results: [
            { userId: "carol", displayName: "Carol", payoutCents: 3500 },
            { userId: "alice", displayName: "Alice", payoutCents: 2000 },
            { userId: "bob", displayName: "Bob", payoutCents: 500 },
          ],
        },
      ],
    });
    // Alice: game1 up, game2 break-even; night up → ×2
    // Bob: cashed below buy-in / night down → excluded
    // Carol: game1 down (skip), game2 up + night up → ×1
    expect(itm).toEqual([
      { displayName: "Alice", count: 2 },
      { displayName: "Carol", count: 1 },
    ]);
  });

  it("ignores chops for ITM counts", () => {
    const itm = computeNightItm({
      buyInCents: 2000,
      ledger: [{ userId: "alice", netCents: 100 }],
      games: [
        {
          chopped: true,
          results: [
            { userId: "alice", displayName: "Alice", payoutCents: 2100 },
          ],
        },
      ],
    });
    expect(itm).toEqual([]);
  });
});

describe("aggregateNightFunFacts", () => {
  it("merges hands won / knockouts / flops and picks best hand + largest pot", () => {
    const names = new Map([
      ["alice", "Alice"],
      ["bob", "Bob"],
    ]);
    const result = aggregateNightFunFacts(
      [
        {
          gameNumber: 1,
          funStats: {
            handsWonByUserId: { alice: 10, bob: 8 },
            knockoutsByUserId: { alice: 1 },
            handsDealtByUserId: { alice: 20, bob: 20 },
            flopsSeenByUserId: { alice: 14, bob: 10 },
            largestPot: {
              amountChips: 5000,
              winnerUserIds: ["bob"],
              handNumber: 4,
            },
            bestHand: {
              userId: "bob",
              handName: "Pair, Aces",
              cards: ["As", "Ah", "9d", "5c", "2h"],
              handNumber: 3,
            },
          },
        },
        {
          gameNumber: 2,
          funStats: {
            handsWonByUserId: { alice: 12, bob: 7 },
            knockoutsByUserId: { alice: 2, bob: 1 },
            handsDealtByUserId: { alice: 27, bob: 27 },
            flopsSeenByUserId: { alice: 20, bob: 16 },
            largestPot: {
              amountChips: 12400,
              winnerUserIds: ["alice"],
              handNumber: 18,
            },
            bestHand: {
              userId: "alice",
              handName: "Four of a Kind, Aces",
              cards: ["As", "Ah", "Ad", "Ac", "Kh"],
              handNumber: 9,
            },
          },
        },
      ],
      names
    );

    expect(result.handsWon).toEqual([
      { displayName: "Alice", count: 22 },
      { displayName: "Bob", count: 15 },
    ]);
    expect(result.knockouts).toEqual([
      { displayName: "Alice", count: 3 },
      { displayName: "Bob", count: 1 },
    ]);
    expect(result.flopsSeen).toEqual([
      { displayName: "Alice", percent: 72, seen: 34, dealt: 47 },
      { displayName: "Bob", percent: 55, seen: 26, dealt: 47 },
    ]);
    expect(result.largestPot?.amountChips).toBe(12400);
    expect(result.largestPot?.winnerNames).toEqual(["Alice"]);
    expect(result.bestHand?.displayName).toBe("Alice");
    expect(result.bestHand?.handName).toContain("Four of a Kind");
  });

  it("returns empty fun facts when games have no stats yet", () => {
    const result = aggregateNightFunFacts(
      [{ gameNumber: 1, funStats: {} }],
      new Map([["alice", "Alice"]])
    );
    expect(result.handsWon).toEqual([]);
    expect(result.knockouts).toEqual([]);
    expect(result.flopsSeen).toEqual([]);
    expect(result.largestPot).toBeNull();
    expect(result.bestHand).toBeNull();
  });
});

describe("night recap flops + hands won copy", () => {
  it("renders flops seen percents", () => {
    const html = buildNightRecapHtml(samplePayload());
    expect(html).toContain("Flops seen");
    expect(html).toContain("72%");
    const text = buildNightRecapText(samplePayload());
    expect(text).toContain("Flops seen: Alice 72%, Bob 55%");
  });
});
