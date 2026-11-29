import { describe, expect, it } from "vitest";
import { tableHeroAlignOffsets } from "./tableHeroAlign";

describe("tableHeroAlignOffsets", () => {
  it("shifts left when Action Log sits to the right of the felt", () => {
    // Footer content 0–1000; felt 100–700; log occupies the right remainder.
    const o = tableHeroAlignOffsets({
      tableLeft: 100,
      tableWidth: 600,
      contentLeft: 0,
      contentWidth: 1000,
      padLeft: 8,
      padRight: 8,
    });
    expect(o.left).toBe(92);
    expect(o.width).toBe(600);
    expect(o.centerX).toBe(400);
  });

  it("clamps width so the band stays inside the footer content box", () => {
    const o = tableHeroAlignOffsets({
      tableLeft: 50,
      tableWidth: 900,
      contentLeft: 0,
      contentWidth: 800,
      padLeft: 8,
      padRight: 8,
    });
    expect(o.left).toBe(42);
    expect(o.width).toBe(800 - 8 - 8 - 42);
  });

  it("does not go negative when the felt is flush with content", () => {
    const o = tableHeroAlignOffsets({
      tableLeft: 0,
      tableWidth: 500,
      contentLeft: 0,
      contentWidth: 500,
      padLeft: 0,
      padRight: 0,
    });
    expect(o.left).toBe(0);
    expect(o.width).toBe(500);
    expect(o.centerX).toBe(250);
  });
});
