import { describe, it, expect } from "vitest";
import {
  SeatPublicSchema,
  applySocketAwayFlags,
  awayDisplayNames,
  formatActorWaitingLabel,
  formatAwayBanner,
  hostSeatControl,
  isPreStartSeating,
  shouldResumeOnReconnect,
} from "./index";

describe("shouldResumeOnReconnect", () => {
  it("resumes disconnect and timeout sits, but not host sits", () => {
    expect(shouldResumeOnReconnect("disconnect")).toBe(true);
    expect(shouldResumeOnReconnect("timeout")).toBe(true);
    expect(shouldResumeOnReconnect(null)).toBe(true);
    expect(shouldResumeOnReconnect(undefined)).toBe(true);
    expect(shouldResumeOnReconnect("host")).toBe(false);
  });
});

describe("SeatPublic away fields", () => {
  it("defaults away, eliminated, awaitingNextTournament, and skipReason when omitted", () => {
    const seat = SeatPublicSchema.parse({
      seatId: 0,
      userId: "u1",
      displayName: "Alice",
      avatarUrl: null,
      chipCount: 1000,
      betThisRound: 0,
      totalBet: 0,
      folded: false,
      allIn: false,
      skipped: true,
      isDealer: false,
      isSmallBlind: false,
      isBigBlind: true,
      lastAction: null,
    });
    expect(seat.away).toBe(false);
    expect(seat.eliminated).toBe(false);
    expect(seat.awaitingNextTournament).toBe(false);
    expect(seat.skipReason).toBeNull();
  });
});

describe("applySocketAwayFlags", () => {
  const seats = [
    { userId: "host", displayName: "Host Bot", seatId: 0 },
    { userId: "guest", displayName: "Guest Bot", seatId: 1 },
    { userId: "big", displayName: "Guest Big", seatId: 2 },
  ];

  it("marks only the disconnected user away, not the current actor", () => {
    const flagged = applySocketAwayFlags(
      seats,
      ["host", "guest", "big"],
      ["host", "big"]
    );
    expect(flagged.find((s) => s.userId === "guest")!.away).toBe(true);
    expect(flagged.find((s) => s.userId === "big")!.away).toBe(false);
    expect(flagged.find((s) => s.userId === "host")!.away).toBe(false);
    expect(awayDisplayNames(flagged)).toEqual(["Guest Bot"]);
    expect(formatAwayBanner(awayDisplayNames(flagged))).toBe(
      "Guest Bot is away…"
    );
  });

  it("does not mark seats away until they have joined once", () => {
    const flagged = applySocketAwayFlags(seats, ["host"], ["host"]);
    expect(flagged.filter((s) => s.away).map((s) => s.userId)).toEqual([]);
  });

  it("keeps all seats present when Away flags are disabled (pre-start)", () => {
    const flagged = applySocketAwayFlags(
      seats,
      ["host", "guest", "big"],
      ["host"],
      { enabled: false }
    );
    expect(flagged.every((s) => s.away === false)).toBe(true);
  });

  it("suppresses Away for host Mark Back while still offline", () => {
    const flagged = applySocketAwayFlags(
      seats,
      ["host", "guest", "big"],
      ["host"],
      { suppressUserIds: ["guest"] }
    );
    expect(flagged.find((s) => s.userId === "guest")!.away).toBe(false);
    expect(flagged.find((s) => s.userId === "big")!.away).toBe(true);
  });
});

describe("isPreStartSeating", () => {
  it("is true only while waiting for host to randomize", () => {
    expect(
      isPreStartSeating({ phase: "waiting", handNumber: 0, seatingReady: false })
    ).toBe(true);
    expect(
      isPreStartSeating({ phase: "waiting", handNumber: 0 })
    ).toBe(true);
    expect(
      isPreStartSeating({ phase: "waiting", handNumber: 0, seatingReady: true })
    ).toBe(false);
    expect(
      isPreStartSeating({ phase: "preflop", handNumber: 1, seatingReady: true })
    ).toBe(false);
  });
});

describe("formatActorWaitingLabel", () => {
  it("names the live actor without calling them away", () => {
    expect(
      formatActorWaitingLabel({
        isViewerActor: false,
        actorName: "Guest Big",
        actorAway: false,
      })
    ).toBe("Waiting for Guest Big…");
  });

  it("says is away only when that actor's socket is gone", () => {
    expect(
      formatActorWaitingLabel({
        isViewerActor: false,
        actorName: "Guest Big",
        actorAway: true,
      })
    ).toBe("Guest Big is away…");
  });
});

describe("hostSeatControl", () => {
  it("offers Mark Back for sat-out seats and Mark Away otherwise", () => {
    expect(hostSeatControl({ skipped: true })).toBe("back");
    expect(hostSeatControl({ skipped: false })).toBe("away");
  });

  it("offers Mark Back when the seat is socket-Away even before sit-out", () => {
    expect(hostSeatControl({ skipped: false, away: true })).toBe("back");
    expect(hostSeatControl({ skipped: true, away: true })).toBe("back");
  });

  it("hides Away controls for eliminated seats", () => {
    expect(hostSeatControl({ skipped: false, eliminated: true })).toBeNull();
    expect(hostSeatControl({ skipped: true, eliminated: true })).toBeNull();
    expect(
      hostSeatControl({ skipped: false, away: true, eliminated: true })
    ).toBeNull();
  });
});
