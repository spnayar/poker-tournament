import { describe, expect, it } from "vitest";
import {
  formatActionReadout,
  isPlayerActionReadout,
} from "./actionReadout";

describe("isPlayerActionReadout", () => {
  it("matches betting actions", () => {
    expect(isPlayerActionReadout("Fold")).toBe(true);
    expect(isPlayerActionReadout("Check")).toBe(true);
    expect(isPlayerActionReadout("Call 100")).toBe(true);
    expect(isPlayerActionReadout("Raise to 200")).toBe(true);
    expect(isPlayerActionReadout("Bet 50")).toBe(true);
    expect(isPlayerActionReadout("All-in 500")).toBe(true);
  });

  it("ignores blinds and awards", () => {
    expect(isPlayerActionReadout("SB 25")).toBe(false);
    expect(isPlayerActionReadout("BB 50")).toBe(false);
    expect(isPlayerActionReadout("Wins 400")).toBe(false);
    expect(isPlayerActionReadout(null)).toBe(false);
  });
});

describe("formatActionReadout", () => {
  it("writes readable sentences", () => {
    expect(formatActionReadout("Mike", "Fold")).toBe("Mike folds");
    expect(formatActionReadout("Dave", "Raise to 200")).toBe(
      "Dave raises to 200"
    );
    expect(formatActionReadout("Alex", "Check")).toBe("Alex checks");
  });
});
