/**
 * @vitest-environment jsdom
 */
import { describe, expect, it } from "vitest";
import {
  captureFaceJpeg,
  findSdkMediaForName,
  mediaHasPixels,
  stripZoomChrome,
} from "./zoomFaceMedia";

describe("findSdkMediaForName", () => {
  it("finds canvas inside a named gallery frame", () => {
    const root = document.createElement("div");
    root.innerHTML = `
      <div class="gallery-video-container__video-frame">
        <canvas width="320" height="180"></canvas>
        <span class="video-avatar__avatar-name">Sanjay Nayar</span>
      </div>
      <div class="gallery-video-container__video-frame">
        <canvas width="320" height="180"></canvas>
        <span class="video-avatar__avatar-name">Alex</span>
      </div>
    `;
    const media = findSdkMediaForName(root, "Sanjay Nayar");
    expect(media).toBeInstanceOf(HTMLCanvasElement);
    expect(
      media?.closest(".gallery-video-container__video-frame")?.textContent
    ).toContain("Sanjay Nayar");
  });

  it("finds Component View video-player by aria-label", () => {
    const root = document.createElement("div");
    const player = document.createElement("video-player");
    player.setAttribute("aria-label", "Video for Sanjay Nayar");
    player.id = "zoom-sdk-video-player-thumbnail-42";
    const canvas = document.createElement("canvas");
    canvas.width = 320;
    canvas.height = 180;
    player.appendChild(canvas);
    root.appendChild(player);

    const media = findSdkMediaForName(root, "Sanjay Nayar");
    expect(media).toBe(canvas);
  });

  it("matches Component View aria-label with host suffix", () => {
    const root = document.createElement("div");
    const player = document.createElement("video-player");
    player.setAttribute("aria-label", "Video for Sanjay Nayar (Host)");
    player.id = "zoom-sdk-video-player-thumbnail-42";
    const canvas = document.createElement("canvas");
    canvas.width = 320;
    canvas.height = 180;
    player.appendChild(canvas);
    root.appendChild(player);

    expect(findSdkMediaForName(root, "Sanjay Nayar", 42)).toBe(canvas);
  });

  it("finds Component View video-player by Zoom userId", () => {
    const root = document.createElement("div");
    const player = document.createElement("video-player");
    player.setAttribute("aria-label", "Video for Someone Else");
    player.id = "zoom-sdk-video-player-gallery-99";
    const canvas = document.createElement("canvas");
    canvas.width = 320;
    canvas.height = 180;
    player.appendChild(canvas);
    root.appendChild(player);

    const media = findSdkMediaForName(root, "Ignored Name", 99);
    expect(media).toBe(canvas);
  });

  it("falls back to document when media is portaled outside sdkRoot", () => {
    const sdkRoot = document.createElement("div");
    document.body.appendChild(sdkRoot);
    const portal = document.createElement("div");
    const player = document.createElement("video-player");
    player.setAttribute("aria-label", "Video for Sanjay Nayar");
    player.id = "zoom-sdk-video-player-thumbnail-7";
    const canvas = document.createElement("canvas");
    canvas.width = 320;
    canvas.height = 180;
    player.appendChild(canvas);
    portal.appendChild(player);
    document.body.appendChild(portal);
    try {
      const media = findSdkMediaForName(sdkRoot, "Sanjay Nayar", 7);
      expect(media).toBe(canvas);
    } finally {
      portal.remove();
      sdkRoot.remove();
    }
  });
});

describe("captureFaceJpeg", () => {
  it("returns a jpeg data URL from a drawable Component View canvas", () => {
    const root = document.createElement("div");
    document.body.appendChild(root);
    const player = document.createElement("video-player");
    player.setAttribute("aria-label", "Video for Sanjay Nayar");
    player.id = "zoom-sdk-video-player-thumbnail-3";
    const canvas = document.createElement("canvas");
    canvas.width = 320;
    canvas.height = 180;
    player.appendChild(canvas);
    root.appendChild(player);

    // jsdom has no real 2d canvas — stub draw + encode for this unit test.
    const fakeJpeg = `data:image/jpeg;base64,${"A".repeat(900)}`;
    const getContext = HTMLCanvasElement.prototype.getContext;
    const toDataURL = HTMLCanvasElement.prototype.toDataURL;
    HTMLCanvasElement.prototype.getContext = (() =>
      ({
        clearRect() {},
        drawImage() {},
      })) as typeof HTMLCanvasElement.prototype.getContext;
    HTMLCanvasElement.prototype.toDataURL = () => fakeJpeg;

    try {
      expect(mediaHasPixels(canvas)).toBe(true);
      const jpeg = captureFaceJpeg(root, "Sanjay Nayar", 168, 95, 0.8, 3);
      expect(jpeg).toBe(fakeJpeg);
    } finally {
      HTMLCanvasElement.prototype.getContext = getContext;
      HTMLCanvasElement.prototype.toDataURL = toDataURL;
      root.remove();
    }
  });

  it("returns null when the player has no drawable media yet", () => {
    const root = document.createElement("div");
    const player = document.createElement("video-player");
    player.setAttribute("aria-label", "Video for Sanjay Nayar");
    root.appendChild(player);
    expect(captureFaceJpeg(root, "Sanjay Nayar", 168, 95)).toBeNull();
  });
});

describe("stripZoomChrome", () => {
  it("hides shield / meeting-info chrome nodes", () => {
    const root = document.createElement("div");
    root.innerHTML = `
      <div class="suspension-header">hdr</div>
      <div class="meeting-info-encryption-icon__icon-wrap">shield</div>
      <button class="gallery-video-container__switch-button">grid</button>
    `;
    stripZoomChrome(root);
    for (const el of Array.from(root.querySelectorAll("*"))) {
      if (!(el instanceof HTMLElement)) continue;
      if (
        el.className.includes("suspension-header") ||
        el.className.includes("encryption") ||
        el.className.includes("switch-button")
      ) {
        expect(el.style.display).toBe("none");
      }
    }
  });
});
