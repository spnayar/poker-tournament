import { describe, it, expect } from "vitest";
import { needsProfileSetup, needsSettleUpPrompt } from "./profileSetup";

describe("needsProfileSetup", () => {
  it("is incomplete until name is confirmed and an avatar is picked", () => {
    expect(
      needsProfileSetup({ displayNameSet: false, avatarUrl: null })
    ).toBe(true);
    expect(
      needsProfileSetup({
        displayNameSet: true,
        avatarUrl: null,
      })
    ).toBe(true);
    expect(
      needsProfileSetup({
        displayNameSet: false,
        avatarUrl: "https://example.com/a.png",
      })
    ).toBe(true);
    expect(
      needsProfileSetup({
        displayNameSet: true,
        avatarUrl: "https://example.com/a.png",
      })
    ).toBe(false);
  });
});

describe("needsSettleUpPrompt", () => {
  it("is true until at least one settle-up method is saved", () => {
    expect(needsSettleUpPrompt({ displayNameSet: true, avatarUrl: "x" })).toBe(
      true
    );
    expect(
      needsSettleUpPrompt({
        displayNameSet: true,
        avatarUrl: "x",
        settleUpMethods: [],
      })
    ).toBe(true);
    expect(
      needsSettleUpPrompt({
        displayNameSet: true,
        avatarUrl: "x",
        settleUpMethods: [{ provider: "VENMO", contact: "@a" }],
      })
    ).toBe(false);
  });
});
