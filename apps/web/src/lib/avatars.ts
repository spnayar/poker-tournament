/**
 * Avatar picker: every DiceBear HTTP API style (11.x), plus legacy local
 * `/public/avatars` assets for URLs already saved on profiles.
 */

const DICEBEAR_HOST = "https://api.dicebear.com";
/** Current HTTP API line that serves all styles listed on dicebear.com/styles. */
export const DICEBEAR_VERSION = "11.x";
const DICEBEAR_BASE = `${DICEBEAR_HOST}/${DICEBEAR_VERSION}`;

/** Legacy API versions still accepted for saved profile URLs. */
const LEGACY_DICEBEAR_VERSIONS = ["7.x", "9.x", "10.x"] as const;

/**
 * All styles from `GET https://api.dicebear.com/11.x` (also listed at
 * https://www.dicebear.com/styles/). Keep in sync when DiceBear adds styles.
 */
export const DICEBEAR_STYLES = [
  "adventurer",
  "adventurer-neutral",
  "avataaars",
  "avataaars-neutral",
  "big-ears",
  "big-ears-neutral",
  "big-smile",
  "blobs",
  "bottts",
  "bottts-neutral",
  "cameo",
  "cats",
  "clay",
  "constellation",
  "critters",
  "croodles",
  "croodles-neutral",
  "cutouts",
  "disco",
  "dogs",
  "dylan",
  "fun-emoji",
  "gaze",
  "glass",
  "glyphs",
  "icons",
  "identicon",
  "initial-face",
  "initials",
  "landscape",
  "line-face",
  "loops",
  "lorelei",
  "lorelei-neutral",
  "marbles",
  "micah",
  "miniavs",
  "moods",
  "notionists",
  "notionists-neutral",
  "open-peeps",
  "patchwork",
  "personas",
  "pixel-art",
  "pixel-art-neutral",
  "pixelbot",
  "planets",
  "rings",
  "shadows",
  "shape-grid",
  "shapes",
  "slice",
  "sprouts",
  "squircles",
  "stack",
  "stripes",
  "thumbs",
  "toon-head",
  "triangles",
  "voxel-art",
  "voxel-bot",
  "waves",
  "weave",
] as const;

export type DiceBearStyle = (typeof DICEBEAR_STYLES)[number];

const DICEBEAR_STYLE_SET = new Set<string>(DICEBEAR_STYLES);

/** Soft pastel backgrounds used on a subset of variants. */
const VARIANT_BACKGROUNDS = [
  undefined,
  "b6e3f4",
  "c0aede",
  "d1d4f9",
  "ffd5dc",
  "ffdfbf",
] as const;

/** Stable seeds so every client sees the same picker tiles. */
const VARIANT_SEEDS = [
  "Ace",
  "Bluff",
  "Chip",
  "Dealer",
  "Felt",
  "River",
  "Stack",
  "Tilt",
] as const;

export type AvatarCategory = "men" | "women" | "animals" | "fun";

export interface AvatarOption {
  id: string;
  label: string;
  /** DiceBear style name, or legacy category bucket for local assets. */
  style: string;
  category?: AvatarCategory;
  url: string;
}

interface LegacyAvatarSource {
  id: string;
  label: string;
  category: AvatarCategory;
  style: string;
  seed: string;
  backgroundColor?: string;
}

function dicebearUrl(
  version: string,
  style: string,
  seed: string,
  backgroundColor?: string
): string {
  const params = new URLSearchParams({ seed });
  if (backgroundColor) params.set("backgroundColor", backgroundColor);
  return `${DICEBEAR_HOST}/${version}/${style}/svg?${params.toString()}`;
}

export function dicebear(
  style: string,
  seed: string,
  backgroundColor?: string
): string {
  return dicebearUrl(DICEBEAR_VERSION, style, seed, backgroundColor);
}

function localPath(id: string): string {
  return `/avatars/${id}.svg`;
}

function titleCaseStyle(style: string): string {
  return style
    .split("-")
    .map((part) => part.charAt(0).toUpperCase() + part.slice(1))
    .join(" ");
}

/** Style/seed pairs used for the checked-in SVGs (and legacy API URL mapping). */
export const AVATAR_SOURCES: LegacyAvatarSource[] = [
  { id: "man-jack", label: "Jack", category: "men", style: "adventurer", seed: "Jack" },
  { id: "man-mike", label: "Mike", category: "men", style: "adventurer", seed: "Mike" },
  { id: "man-carlos", label: "Carlos", category: "men", style: "adventurer", seed: "Carlos" },
  { id: "man-omar", label: "Omar", category: "men", style: "adventurer", seed: "Omar" },
  { id: "man-diego", label: "Diego", category: "men", style: "adventurer", seed: "Diego" },
  { id: "man-marcus", label: "Marcus", category: "men", style: "adventurer", seed: "Marcus" },
  { id: "man-tyler", label: "Tyler", category: "men", style: "adventurer", seed: "Tyler" },
  { id: "man-vince", label: "Vince", category: "men", style: "adventurer", seed: "Vince" },
  { id: "man-rex", label: "Rex", category: "men", style: "adventurer", seed: "Rex" },
  { id: "man-brock", label: "Brock", category: "men", style: "adventurer", seed: "Brock" },
  { id: "man-felix", label: "Felix", category: "men", style: "avataaars", seed: "Felix" },
  { id: "man-oliver", label: "Oliver", category: "men", style: "avataaars", seed: "Oliver" },
  { id: "man-james", label: "James", category: "men", style: "avataaars", seed: "James" },
  { id: "man-ethan", label: "Ethan", category: "men", style: "avataaars", seed: "Ethan" },
  { id: "man-mason", label: "Mason", category: "men", style: "avataaars", seed: "Mason" },
  { id: "man-aiden", label: "Aiden", category: "men", style: "micah", seed: "Aiden" },
  { id: "man-noah", label: "Noah", category: "men", style: "micah", seed: "Noah" },
  { id: "man-liam", label: "Liam", category: "men", style: "micah", seed: "Liam" },
  { id: "man-jake", label: "Jake", category: "men", style: "micah", seed: "Jake" },
  { id: "man-ryan", label: "Ryan", category: "men", style: "micah", seed: "Ryan" },
  { id: "man-victor", label: "Victor", category: "men", style: "personas", seed: "Victor" },
  { id: "man-stefan", label: "Stefan", category: "men", style: "personas", seed: "Stefan" },
  { id: "man-arthur", label: "Arthur", category: "men", style: "notionists", seed: "Arthur" },
  { id: "man-bruce", label: "Bruce", category: "men", style: "notionists", seed: "Bruce" },
  { id: "woman-sophia", label: "Sophia", category: "women", style: "lorelei", seed: "Sophia" },
  { id: "woman-emma", label: "Emma", category: "women", style: "lorelei", seed: "Emma" },
  { id: "woman-olivia", label: "Olivia", category: "women", style: "lorelei", seed: "Olivia" },
  { id: "woman-mia", label: "Mia", category: "women", style: "lorelei", seed: "Mia" },
  { id: "woman-zoe", label: "Zoe", category: "women", style: "lorelei", seed: "Zoe" },
  { id: "woman-luna", label: "Luna", category: "women", style: "lorelei", seed: "Luna" },
  { id: "woman-chloe", label: "Chloe", category: "women", style: "lorelei", seed: "Chloe" },
  { id: "woman-grace", label: "Grace", category: "women", style: "lorelei", seed: "Grace" },
  { id: "woman-nina", label: "Nina", category: "women", style: "lorelei", seed: "Nina" },
  { id: "woman-ruby", label: "Ruby", category: "women", style: "lorelei", seed: "Ruby" },
  { id: "woman-aria", label: "Aria", category: "women", style: "avataaars-neutral", seed: "Aria" },
  { id: "woman-bella", label: "Bella", category: "women", style: "avataaars-neutral", seed: "Bella" },
  { id: "woman-jade", label: "Jade", category: "women", style: "avataaars-neutral", seed: "Jade" },
  { id: "woman-alex", label: "Alex", category: "women", style: "adventurer-neutral", seed: "Alex" },
  { id: "woman-sam", label: "Sam", category: "women", style: "adventurer-neutral", seed: "Sam" },
  { id: "woman-jordan", label: "Jordan", category: "women", style: "adventurer-neutral", seed: "Jordan" },
  { id: "woman-casey", label: "Casey", category: "women", style: "adventurer-neutral", seed: "Casey" },
  { id: "woman-riley", label: "Riley", category: "women", style: "micah", seed: "Riley" },
  { id: "woman-quinn", label: "Quinn", category: "women", style: "micah", seed: "Quinn" },
  { id: "animal-cat", label: "Cat", category: "animals", style: "fun-emoji", seed: "Cat", backgroundColor: "ffd5dc" },
  { id: "animal-dog", label: "Dog", category: "animals", style: "fun-emoji", seed: "Dog", backgroundColor: "c0aede" },
  { id: "animal-lion", label: "Lion", category: "animals", style: "fun-emoji", seed: "Lion", backgroundColor: "ffdfbf" },
  { id: "animal-bear", label: "Bear", category: "animals", style: "fun-emoji", seed: "Bear", backgroundColor: "d1d4f9" },
  { id: "animal-fox", label: "Fox", category: "animals", style: "fun-emoji", seed: "Fox", backgroundColor: "ffd5dc" },
  { id: "animal-panda", label: "Panda", category: "animals", style: "fun-emoji", seed: "Panda", backgroundColor: "c0aede" },
  { id: "animal-owl", label: "Owl", category: "animals", style: "fun-emoji", seed: "Owl", backgroundColor: "ffdfbf" },
  { id: "animal-frog", label: "Frog", category: "animals", style: "fun-emoji", seed: "Frog", backgroundColor: "b6e3f4" },
  { id: "animal-monkey", label: "Monkey", category: "animals", style: "fun-emoji", seed: "Monkey", backgroundColor: "ffd5dc" },
  { id: "animal-rabbit", label: "Rabbit", category: "animals", style: "fun-emoji", seed: "Rabbit", backgroundColor: "c0aede" },
  { id: "animal-tiger", label: "Tiger", category: "animals", style: "fun-emoji", seed: "Tiger", backgroundColor: "ffdfbf" },
  { id: "animal-wolf", label: "Wolf", category: "animals", style: "fun-emoji", seed: "Wolf", backgroundColor: "d1d4f9" },
  { id: "animal-koala", label: "Koala", category: "animals", style: "big-ears", seed: "Koala", backgroundColor: "b6e3f4" },
  { id: "animal-bunny", label: "Bunny", category: "animals", style: "big-ears", seed: "Bunny", backgroundColor: "ffd5dc" },
  { id: "animal-mouse", label: "Mouse", category: "animals", style: "big-ears", seed: "Mouse", backgroundColor: "c0aede" },
  { id: "fun-robot-1", label: "Robot", category: "fun", style: "bottts", seed: "Robot-1", backgroundColor: "b6e3f4" },
  { id: "fun-robot-2", label: "Bot", category: "fun", style: "bottts", seed: "Bot-2", backgroundColor: "c0aede" },
  { id: "fun-robot-3", label: "Droid", category: "fun", style: "bottts", seed: "Droid-3", backgroundColor: "d1d4f9" },
  { id: "fun-robot-4", label: "Mech", category: "fun", style: "bottts", seed: "Mech-4", backgroundColor: "ffdfbf" },
  { id: "fun-doodle-1", label: "Doodle", category: "fun", style: "croodles", seed: "Doodle-1", backgroundColor: "ffd5dc" },
  { id: "fun-doodle-2", label: "Sketch", category: "fun", style: "croodles", seed: "Sketch-2", backgroundColor: "b6e3f4" },
  { id: "fun-doodle-3", label: "Scribble", category: "fun", style: "croodles", seed: "Scribble-3", backgroundColor: "c0aede" },
  { id: "fun-smile-1", label: "Sunny", category: "fun", style: "big-smile", seed: "Sunny-1", backgroundColor: "ffdfbf" },
  { id: "fun-smile-2", label: "Cheery", category: "fun", style: "big-smile", seed: "Cheery-2", backgroundColor: "ffd5dc" },
  { id: "fun-smile-3", label: "Grin", category: "fun", style: "big-smile", seed: "Grin-3", backgroundColor: "b6e3f4" },
  { id: "fun-pixel-1", label: "Pixel", category: "fun", style: "pixel-art", seed: "Pixel-1", backgroundColor: "c0aede" },
  { id: "fun-pixel-2", label: "8-Bit", category: "fun", style: "pixel-art", seed: "8-Bit-2", backgroundColor: "d1d4f9" },
];

/** Legacy local files — still valid for saved profiles and offline fallbacks. */
export const LEGACY_AVATAR_LIBRARY: AvatarOption[] = AVATAR_SOURCES.map(
  (source) => ({
    id: source.id,
    label: source.label,
    style: source.style,
    category: source.category,
    url: localPath(source.id),
  })
);

/** One tile per style × seed (DiceBear 11.x HTTP API). */
export const AVATAR_LIBRARY: AvatarOption[] = DICEBEAR_STYLES.flatMap((style) =>
  VARIANT_SEEDS.map((seed, index) => {
    const backgroundColor = VARIANT_BACKGROUNDS[index % VARIANT_BACKGROUNDS.length];
    return {
      id: `${style}-${seed.toLowerCase()}`,
      label: `${titleCaseStyle(style)} · ${seed}`,
      style,
      url: dicebear(style, seed, backgroundColor),
    };
  })
);

export const AVATAR_STYLE_FILTERS: { id: string; label: string }[] = [
  { id: "all", label: "All styles" },
  ...DICEBEAR_STYLES.map((style) => ({
    id: style,
    label: titleCaseStyle(style),
  })),
];

/** @deprecated Prefer AVATAR_STYLE_FILTERS — kept for older imports. */
export const AVATAR_CATEGORIES = AVATAR_STYLE_FILTERS;

const LEGACY_TO_LOCAL = new Map(
  AVATAR_SOURCES.map((source) => [
    dicebearUrl("7.x", source.style, source.seed, source.backgroundColor),
    localPath(source.id),
  ])
);

const LEGACY_LOCAL_URLS = new Set(LEGACY_AVATAR_LIBRARY.map((a) => a.url));

function isAllowedDiceBearUrl(url: string): boolean {
  let parsed: URL;
  try {
    parsed = new URL(url);
  } catch {
    return false;
  }
  if (parsed.protocol !== "https:") return false;
  if (parsed.hostname !== "api.dicebear.com") return false;

  // /{version}/{style}/svg
  const parts = parsed.pathname.split("/").filter(Boolean);
  if (parts.length !== 3) return false;
  const [version, style, format] = parts;
  if (format !== "svg") return false;
  const knownVersion =
    version === DICEBEAR_VERSION ||
    (LEGACY_DICEBEAR_VERSIONS as readonly string[]).includes(version ?? "");
  if (!knownVersion) return false;
  if (!style || !DICEBEAR_STYLE_SET.has(style)) return false;

  // Only seed (+ optional backgroundColor) — reject open-ended option spam.
  for (const key of parsed.searchParams.keys()) {
    if (key !== "seed" && key !== "backgroundColor") return false;
  }
  const seed = parsed.searchParams.get("seed");
  if (!seed || seed.length > 64) return false;
  const bg = parsed.searchParams.get("backgroundColor");
  if (bg && !/^[0-9a-fA-F]{3,8}$/.test(bg)) return false;
  return true;
}

export function isAllowedAvatarUrl(url: string): boolean {
  if (LEGACY_LOCAL_URLS.has(url)) return true;
  if (LEGACY_TO_LOCAL.has(url)) return true;
  return isAllowedDiceBearUrl(url);
}

/** Map a previously saved DiceBear 7.x curated URL onto the local asset. */
export function resolveAvatarUrl(url: string | null | undefined): string | null {
  if (!url) return null;
  return LEGACY_TO_LOCAL.get(url) ?? url;
}

export function findAvatarByUrl(
  url: string | null | undefined
): AvatarOption | undefined {
  const resolved = resolveAvatarUrl(url);
  if (!resolved) return undefined;
  return (
    AVATAR_LIBRARY.find((avatar) => avatar.url === resolved) ??
    LEGACY_AVATAR_LIBRARY.find((avatar) => avatar.url === resolved)
  );
}

/** Stable 32-bit hash so every client picks the same fallback tile for a seed. */
function hashSeed(seed: string): number {
  let hash = 2166136261;
  for (let i = 0; i < seed.length; i++) {
    hash ^= seed.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  return hash >>> 0;
}

/**
 * When a seat has no saved avatarUrl, pick a deterministic local library asset.
 * Local files stay offline-friendly and match across clients.
 */
export function fallbackAvatarUrl(seed: string): string {
  const list = LEGACY_AVATAR_LIBRARY;
  if (list.length === 0) return localPath("man-jack");
  const index = hashSeed(seed || "player") % list.length;
  return list[index]!.url;
}
