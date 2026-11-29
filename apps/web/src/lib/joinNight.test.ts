import { describe, it, expect } from "vitest";
import {
  decideJoinNight,
  isLiveGameNight,
  joinPath,
  normalizeJoinCode,
  publicJoinPreview,
  resumeNightCtaLabel,
  resumeNightDestination,
  tournamentPath,
} from "./joinNight";

describe("normalizeJoinCode", () => {
  it("uppercases and strips junk", () => {
    expect(normalizeJoinCode(" xk7m ")).toBe("XK7M");
    expect(normalizeJoinCode("xk-7m")).toBe("XK7M");
  });

  it("rejects short or empty codes", () => {
    expect(normalizeJoinCode("")).toBeNull();
    expect(normalizeJoinCode("AB")).toBeNull();
    expect(normalizeJoinCode(null)).toBeNull();
  });

  it("accepts existing 4-character codes and new 8-character codes", () => {
    expect(normalizeJoinCode("xk7m")).toBe("XK7M");
    expect(normalizeJoinCode("ab12cd34")).toBe("AB12CD34");
    expect(normalizeJoinCode("ABC")).toBeNull();
    expect(normalizeJoinCode("ABCD12345")).toBeNull();
  });
});

describe("joinPath", () => {
  it("builds a relative join landing URL", () => {
    expect(joinPath("XK7M")).toBe("/join/XK7M");
  });
});

describe("decideJoinNight", () => {
  it("sends existing members to the table even while a game is running", () => {
    expect(
      decideJoinNight({
        status: "RUNNING",
        hasRunningGame: true,
        alreadyJoined: true,
        isFull: true,
      })
    ).toEqual({ ok: true, alreadyJoined: true, destination: "table" });
  });

  it("lets new players sit mid-tournament (no chips until next tourney)", () => {
    expect(
      decideJoinNight({
        status: "RUNNING",
        hasRunningGame: true,
        alreadyJoined: false,
        isFull: false,
      })
    ).toEqual({ ok: true, alreadyJoined: false, destination: "table" });
  });

  it("lets new players join the table before host locks seating", () => {
    expect(
      decideJoinNight({
        status: "RUNNING",
        hasRunningGame: true,
        alreadyJoined: false,
        isFull: false,
        preDealJoinOpen: true,
      })
    ).toEqual({ ok: true, alreadyJoined: false, destination: "table" });
  });

  it("lets new players join a lobby", () => {
    expect(
      decideJoinNight({
        status: "LOBBY",
        hasRunningGame: false,
        alreadyJoined: false,
        isFull: false,
      })
    ).toEqual({ ok: true, alreadyJoined: false, destination: "lobby" });
  });

  it("sends members of a closed night to results", () => {
    expect(
      decideJoinNight({
        status: "FINISHED",
        hasRunningGame: false,
        alreadyJoined: true,
        isFull: false,
      })
    ).toEqual({ ok: true, alreadyJoined: true, destination: "results" });
  });
});

describe("tournamentPath", () => {
  it("maps destination to the lobby, table, or results route", () => {
    expect(tournamentPath("abc", "lobby")).toBe("/tournament/abc");
    expect(tournamentPath("abc", "table")).toBe("/tournament/abc/table");
    expect(tournamentPath("abc", "results")).toBe("/tournament/abc/results");
  });
});

describe("resumeNightDestination", () => {
  it("sends live nights with a running game to the table", () => {
    expect(
      resumeNightDestination({ status: "RUNNING", hasRunningGame: true })
    ).toBe("table");
  });

  it("sends lobby / between-tournaments nights to the lobby", () => {
    expect(
      resumeNightDestination({ status: "LOBBY", hasRunningGame: false })
    ).toBe("lobby");
    expect(
      resumeNightDestination({ status: "RUNNING", hasRunningGame: false })
    ).toBe("lobby");
  });

  it("sends finished nights to results", () => {
    expect(
      resumeNightDestination({ status: "FINISHED", hasRunningGame: false })
    ).toBe("results");
  });
});

describe("resumeNightCtaLabel", () => {
  it("labels the return CTA for lobby, table, or results", () => {
    expect(resumeNightCtaLabel("lobby")).toBe("Return to lobby");
    expect(resumeNightCtaLabel("table")).toBe("Return to table");
    expect(resumeNightCtaLabel("results")).toBe("View results");
  });
});

describe("isLiveGameNight", () => {
  it("treats lobby and running as live", () => {
    expect(isLiveGameNight("LOBBY")).toBe(true);
    expect(isLiveGameNight("RUNNING")).toBe(true);
    expect(isLiveGameNight("FINISHED")).toBe(false);
  });
});

describe("publicJoinPreview", () => {
  it("does not include player emails, hole cards, or a roster", () => {
    const preview = publicJoinPreview({
      name: "Friday Night",
      hostDisplayName: "Sanjay",
      buyInCents: 2000,
      status: "LOBBY",
      joinCode: "XK7M",
      playerCount: 3,
      maxPlayers: 9,
    });
    expect(preview).toEqual({
      name: "Friday Night",
      hostDisplayName: "Sanjay",
      buyInCents: 2000,
      status: "LOBBY",
      joinCode: "XK7M",
      playerCount: 3,
      maxPlayers: 9,
    });
    expect(JSON.stringify(preview)).not.toMatch(/hole|cards|email/i);
  });
});
