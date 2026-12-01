/**
 * Bridge Meeting SDK gallery media into our custom landscape tiles.
 *
 * Component View (ZoomMtgEmbedded) renders participants as custom
 * `<video-player aria-label="Video for {name}" id="zoom-sdk-video-player-…">`
 * elements — NOT the classic Client View
 * `.gallery-video-container__video-frame` / `.video-avatar__avatar-name` DOM.
 * Blitting only against gallery selectors left tiles blank and the JPEG relay
 * empty ("Waiting for shared faces…").
 */

import { normalizeZoomDisplayName } from "@/lib/zoomDisplayName";

const FRAME_SELECTORS = [
  ".gallery-video-container__video-frame",
  ".mobile-gallery-video-container__video-frame",
  ".speaker-active-container__video-frame",
  ".video-avatar__avatar",
  "[class*='video-frame']",
];

const NAME_SELECTORS = [
  ".video-avatar__avatar-name",
  ".video-avatar__name-tag",
  ".suspension-user-name",
  ".active-avatar-name",
  "[class*='avatar-name']",
  "[class*='user-name']",
];

const CHROME_SELECTORS = [
  ".suspension-header",
  ".meeting-info-container",
  ".meeting-info-container__inner-icons",
  ".meeting-info-container__wrapper",
  ".meeting-info-encryption-icon__icon-wrap",
  ".meeting-info-encryption-icon__button-wrap",
  "[class*='encryption-icon']",
  "[class*='meeting-info']",
  ".gallery-video-container__switch-button",
  ".gallery-video-container__pagination",
  ".speaker-active-container__switch-button",
  ".speaker-view-button",
  ".more-button",
  ".video-avatar__group-btn",
  ".avatar-more",
  ".avatar-more-xs-btn",
  ".footer",
  ".footer__inner",
  ".sharee-container-box",
];

export type FaceMediaLookup = {
  displayName: string;
  /** Zoom participant userId — matches `zoom-sdk-video-player-*-{userId}`. */
  userId?: number | null;
};

function collectMediaInHost(
  host: Element | null | undefined
): Array<HTMLVideoElement | HTMLCanvasElement> {
  const out: Array<HTMLVideoElement | HTMLCanvasElement> = [];
  if (!host) return out;
  if (host instanceof HTMLVideoElement || host instanceof HTMLCanvasElement) {
    out.push(host);
    return out;
  }

  const pushAll = (scope: ParentNode) => {
    for (const el of Array.from(scope.querySelectorAll("video, canvas"))) {
      if (el instanceof HTMLVideoElement || el instanceof HTMLCanvasElement) {
        out.push(el);
      }
    }
  };

  pushAll(host);

  // Component View may stash the canvas in an open shadow root.
  const shadow = (host as HTMLElement).shadowRoot;
  if (shadow) pushAll(shadow);

  // Same-origin iframes (rare) — best-effort.
  for (const iframe of Array.from(host.querySelectorAll("iframe"))) {
    try {
      const doc = iframe.contentDocument;
      if (doc) pushAll(doc);
    } catch {
      /* cross-origin */
    }
  }

  return out;
}

function mediaFromHost(
  host: Element | null | undefined
): HTMLVideoElement | HTMLCanvasElement | null {
  return pickBestMedia(collectMediaInHost(host));
}

function ariaLabelMatches(el: Element, key: string): boolean {
  const label = el.getAttribute("aria-label") ?? "";
  if (!label || !key) return false;
  // Component View: `Video for ${displayName}` (sometimes with host/role suffix)
  const stripped = label.replace(/^video\s+for\s+/i, "");
  const normalized = normalizeZoomDisplayName(stripped);
  const full = normalizeZoomDisplayName(label);
  if (normalized === key || full === key) return true;
  // Fuzzy: roster "sanjay nayar" vs DOM "sanjay nayar host" / "sanjay nayar (me)"
  if (normalized.startsWith(key + " ") || key.startsWith(normalized + " ")) {
    return true;
  }
  return false;
}

/** Prefer a live canvas/video with drawable pixels over empty placeholders. */
function pickBestMedia(
  candidates: Array<HTMLVideoElement | HTMLCanvasElement | null | undefined>
): HTMLVideoElement | HTMLCanvasElement | null {
  let fallback: HTMLVideoElement | HTMLCanvasElement | null = null;
  for (const c of candidates) {
    if (!c) continue;
    if (!fallback) fallback = c;
    if (mediaHasPixels(c)) return c;
  }
  return fallback;
}

/**
 * Component View path: `<video-player aria-label="Video for …">`.
 */
function findComponentViewMedia(
  scope: ParentNode,
  key: string,
  userId?: number | null
): HTMLVideoElement | HTMLCanvasElement | null {
  const players = Array.from(
    scope.querySelectorAll(
      "video-player, video-player-container video-player, [id^='zoom-sdk-video-player']"
    )
  );

  if (typeof userId === "number") {
    const byId = players.find((el) => {
      const id = el.id || "";
      return (
        id === `zoom-sdk-video-player-thumbnail-${userId}` ||
        id === `zoom-sdk-video-player-gallery-${userId}` ||
        id.endsWith(`-${userId}`)
      );
    });
    const media = mediaFromHost(byId);
    if (media) return media;
  }

  for (const player of players) {
    if (!ariaLabelMatches(player, key)) continue;
    const media = mediaFromHost(player);
    if (media) return media;
  }

  // aria-label on a wrapper around the player
  for (const el of Array.from(scope.querySelectorAll("[aria-label]"))) {
    if (!ariaLabelMatches(el, key)) continue;
    const media =
      mediaFromHost(el) ??
      mediaFromHost(el.querySelector("video-player")) ??
      mediaFromHost(
        el.querySelector("[id^='zoom-sdk-video-player']") ?? undefined
      );
    if (media) return media;
  }

  return null;
}

/** Classic Client View / suspension gallery frames. */
function findLegacyGalleryMedia(
  scope: ParentNode,
  key: string
): HTMLVideoElement | HTMLCanvasElement | null {
  for (const frameSel of FRAME_SELECTORS) {
    for (const frame of Array.from(scope.querySelectorAll(frameSel))) {
      let label = "";
      for (const nameSel of NAME_SELECTORS) {
        const el = frame.querySelector(nameSel);
        if (el?.textContent?.trim()) {
          label = el.textContent.trim();
          break;
        }
      }
      if (!label || normalizeZoomDisplayName(label) !== key) continue;
      const media = mediaFromHost(frame);
      if (media) return media;
    }
  }

  for (const nameSel of NAME_SELECTORS) {
    for (const nameEl of Array.from(scope.querySelectorAll(nameSel))) {
      if (normalizeZoomDisplayName(nameEl.textContent ?? "") !== key) continue;
      const host =
        nameEl.closest(FRAME_SELECTORS.join(",")) ?? nameEl.parentElement;
      const media = mediaFromHost(host);
      if (media) return media;
    }
  }

  return null;
}

function findMediaInScope(
  scope: ParentNode,
  key: string,
  userId?: number | null
): HTMLVideoElement | HTMLCanvasElement | null {
  return (
    findComponentViewMedia(scope, key, userId) ??
    findLegacyGalleryMedia(scope, key)
  );
}

/**
 * Locate Zoom gallery/speaker media for a participant.
 * Prefer `sdkRoot`, then fall back to `document` — Component View sometimes
 * portals frames outside zoomAppRoot.
 */
export function findSdkMediaForName(
  sdkRoot: ParentNode | null | undefined,
  displayName: string,
  userId?: number | null
): HTMLVideoElement | HTMLCanvasElement | null {
  const key = normalizeZoomDisplayName(displayName);
  if (!key && typeof userId !== "number") return null;

  if (sdkRoot) {
    const hit = findMediaInScope(sdkRoot, key, userId);
    if (hit) return hit;
  }

  if (typeof document !== "undefined" && sdkRoot !== document) {
    return findMediaInScope(document, key, userId);
  }

  return null;
}

/** @deprecated prefer findSdkMediaForName with userId — kept for call-site clarity */
export function findSdkMediaForFace(
  sdkRoot: ParentNode | null | undefined,
  face: FaceMediaLookup
): HTMLVideoElement | HTMLCanvasElement | null {
  return findSdkMediaForName(sdkRoot, face.displayName, face.userId);
}

/** Hide / remove Zoom chrome that leaks beside our custom tiles. */
export function stripZoomChrome(scope: ParentNode = document): void {
  for (const sel of CHROME_SELECTORS) {
    for (const el of Array.from(scope.querySelectorAll(sel))) {
      if (!(el instanceof HTMLElement)) continue;
      el.style.setProperty("display", "none", "important");
      el.style.setProperty("visibility", "hidden", "important");
      el.style.setProperty("pointer-events", "none", "important");
      el.setAttribute("aria-hidden", "true");
    }
  }
  try {
    for (const btn of Array.from(
      scope.querySelectorAll(
        "button[aria-label*='Security' i], button[aria-label*='Gallery' i], button[aria-label*='Speaker' i], button[aria-label*='View' i], button[title*='Security' i], button[title*='View' i]"
      )
    )) {
      if (!(btn instanceof HTMLElement)) continue;
      btn.style.setProperty("display", "none", "important");
      btn.style.setProperty("visibility", "hidden", "important");
    }
  } catch {
    /* older query engines may reject case-insensitive attribute flags */
  }
}

function sourceSize(
  source: HTMLVideoElement | HTMLCanvasElement
): { w: number; h: number } {
  if (source instanceof HTMLVideoElement) {
    return {
      w: source.videoWidth || source.clientWidth || 0,
      h: source.videoHeight || source.clientHeight || 0,
    };
  }
  return {
    w: source.width || source.clientWidth || 0,
    h: source.height || source.clientHeight || 0,
  };
}

/** True when the source has drawable pixel dimensions. */
export function mediaHasPixels(
  source: HTMLVideoElement | HTMLCanvasElement | null | undefined
): boolean {
  if (!source) return false;
  const { w, h } = sourceSize(source);
  return w > 0 && h > 0;
}

/** Draw source into dest with object-fit: cover. Returns false if skipped. */
export function blitCover(
  source: HTMLVideoElement | HTMLCanvasElement,
  dest: HTMLCanvasElement
): boolean {
  const ctx = dest.getContext("2d");
  if (!ctx) return false;
  const { w: sw, h: sh } = sourceSize(source);
  const dw = dest.width;
  const dh = dest.height;
  if (!sw || !sh || !dw || !dh) return false;
  const scale = Math.max(dw / sw, dh / sh);
  const rw = sw * scale;
  const rh = sh * scale;
  const ox = (dw - rw) / 2;
  const oy = (dh - rh) / 2;
  ctx.clearRect(0, 0, dw, dh);
  try {
    ctx.drawImage(source, ox, oy, rw, rh);
    return true;
  } catch {
    /* source may be cross-origin / not ready */
    return false;
  }
}

export type FaceBlitHandle = {
  stop: () => void;
};

/**
 * Continuously blit SDK media for a face into `dest` until stopped.
 * Re-resolves the source when disconnected or still zero-sized so we pick up
 * late-attached Component View canvases.
 */
export function startFaceBlit(
  sdkRoot: HTMLElement | null,
  displayName: string,
  dest: HTMLCanvasElement,
  userId?: number | null
): FaceBlitHandle {
  let raf = 0;
  let stopped = false;
  let source: HTMLVideoElement | HTMLCanvasElement | null = null;

  const tick = () => {
    if (stopped) return;
    if (!source || !source.isConnected || !mediaHasPixels(source)) {
      source = findSdkMediaForName(sdkRoot, displayName, userId);
    }
    if (source) blitCover(source, dest);
    raf = requestAnimationFrame(tick);
  };

  raf = requestAnimationFrame(tick);
  return {
    stop: () => {
      stopped = true;
      if (raf) cancelAnimationFrame(raf);
    },
  };
}

/** Capture one cover-blitted JPEG for relay (shared-join viewers). */
export function captureFaceJpeg(
  sdkRoot: HTMLElement | null,
  displayName: string,
  width: number,
  height: number,
  quality = 0.55,
  userId?: number | null
): string | null {
  const source = findSdkMediaForName(sdkRoot, displayName, userId);
  if (!source || !mediaHasPixels(source)) return null;
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  if (!blitCover(source, canvas)) return null;
  try {
    const url = canvas.toDataURL("image/jpeg", quality);
    // Reject near-empty black frames (all zeros compress tiny / look blank).
    if (!url.startsWith("data:image/jpeg")) return null;
    if (url.length < 800) return null;
    return url;
  } catch {
    return null;
  }
}
