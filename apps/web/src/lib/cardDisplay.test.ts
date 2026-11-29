import { describe, expect, it } from "vitest";
import {
  formatRankDisplay,
  suitFaceColorClass,
  suitLogColorClass,
  suitSymbol,
} from "./cardDisplay";

describe("formatRankDisplay", () => {
  it("renders tens as 10", () => {
    expect(formatRankDisplay("T")).toBe("10");
  });

  it("leaves other ranks unchanged", () => {
    for (const rank of ["A", "K", "Q", "J", "9", "2"]) {
      expect(formatRankDisplay(rank)).toBe(rank);
    }
  });
});

describe("four-color suit helpers", () => {
  it("maps each suit to a distinct face color", () => {
    const colors = ["c", "d", "h", "s"].map(suitFaceColorClass);
    expect(new Set(colors).size).toBe(4);
    expect(suitFaceColorClass("c")).toContain("emerald");
    expect(suitFaceColorClass("d")).toContain("blue");
    expect(suitFaceColorClass("h")).toContain("red");
    expect(suitFaceColorClass("s")).toContain("slate");
  });

  it("keeps log colors four-way distinct", () => {
    expect(new Set(["c", "d", "h", "s"].map(suitLogColorClass)).size).toBe(4);
  });

  it("returns unicode suit symbols", () => {
    expect(suitSymbol("c")).toBe("♣");
    expect(suitSymbol("s")).toBe("♠");
    expect(suitSymbol("x")).toBe("x");
  });
});
