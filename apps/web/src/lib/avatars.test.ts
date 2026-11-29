import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import {
  AVATAR_LIBRARY,
  AVATAR_SOURCES,
  DICEBEAR_STYLES,
  DICEBEAR_VERSION,
  LEGACY_AVATAR_LIBRARY,
  dicebear,
  fallbackAvatarUrl,
  findAvatarByUrl,
  isAllowedAvatarUrl,
  resolveAvatarUrl,
} from "./avatars";

const publicAvatars = path.resolve(__dirname, "../../public/avatars");

describe("avatar library", () => {
  it("covers every DiceBear HTTP API style with unique picker tiles", () => {
    const ids = AVATAR_LIBRARY.map((avatar) => avatar.id);
    expect(new Set(ids).size).toBe(ids.length);
    expect(DICEBEAR_STYLES.length).toBe(63);
    expect(AVATAR_LIBRARY.length).toBe(DICEBEAR_STYLES.length * 8);

    const stylesInLibrary = new Set(AVATAR_LIBRARY.map((a) => a.style));
    for (const style of DICEBEAR_STYLES) {
      expect(stylesInLibrary.has(style)).toBe(true);
    }

    for (const avatar of AVATAR_LIBRARY) {
      expect(avatar.url.startsWith(`https://api.dicebear.com/${DICEBEAR_VERSION}/`)).toBe(
        true
      );
      expect(avatar.url).toContain(`/${avatar.style}/svg?`);
      expect(isAllowedAvatarUrl(avatar.url)).toBe(true);
    }
  });

  it("keeps legacy local SVGs for existing profiles", () => {
    expect(LEGACY_AVATAR_LIBRARY.length).toBe(AVATAR_SOURCES.length);
    expect(LEGACY_AVATAR_LIBRARY.length).toBeGreaterThan(50);

    for (const avatar of LEGACY_AVATAR_LIBRARY) {
      expect(avatar.url).toBe(`/avatars/${avatar.id}.svg`);
      expect(isAllowedAvatarUrl(avatar.url)).toBe(true);
      const file = path.join(publicAvatars, `${avatar.id}.svg`);
      expect(existsSync(file), `missing ${file}`).toBe(true);
      const body = readFileSync(file, "utf8");
      expect(body).toMatch(/<svg[\s>]/i);
    }
  });

  it("maps legacy DiceBear 7.x HTTP URLs onto local assets", () => {
    const bunnyRemote =
      "https://api.dicebear.com/7.x/big-ears/svg?seed=Bunny&backgroundColor=ffd5dc";
    expect(isAllowedAvatarUrl(bunnyRemote)).toBe(true);
    expect(resolveAvatarUrl(bunnyRemote)).toBe("/avatars/animal-bunny.svg");
    expect(findAvatarByUrl(bunnyRemote)?.id).toBe("animal-bunny");
    expect(findAvatarByUrl("/avatars/fun-robot-1.svg")?.label).toBe("Robot");
  });

  it("allows current DiceBear style URLs and rejects outsiders", () => {
    const modern = dicebear("lorelei", "Ace", "b6e3f4");
    expect(isAllowedAvatarUrl(modern)).toBe(true);
    expect(isAllowedAvatarUrl("https://evil.example/x.svg")).toBe(false);
    expect(isAllowedAvatarUrl("/avatars/not-a-real-one.svg")).toBe(false);
    expect(
      isAllowedAvatarUrl(
        "https://api.dicebear.com/11.x/not-a-style/svg?seed=Ace"
      )
    ).toBe(false);
    expect(
      isAllowedAvatarUrl(
        "https://api.dicebear.com/11.x/lorelei/svg?seed=Ace&flip=1"
      )
    ).toBe(false);
  });

  it("picks a stable local library URL when no avatar is saved", () => {
    const a = fallbackAvatarUrl("Sanjay");
    const b = fallbackAvatarUrl("Sanjay");
    expect(a).toBe(b);
    expect(a.startsWith("/avatars/")).toBe(true);
    expect(isAllowedAvatarUrl(a)).toBe(true);
    expect(fallbackAvatarUrl("Sanjay")).not.toBe(fallbackAvatarUrl("srcoyne"));
  });
});
