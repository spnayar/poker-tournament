import { describe, expect, it } from "vitest";
import {
  ZoomFacesFramesPayloadSchema,
  ZoomFacesStatusSchema,
  zoomFacesPublisherKey,
} from "./zoomFaces";

describe("zoomFacesPublisherKey", () => {
  it("namespaces by tournament id", () => {
    expect(zoomFacesPublisherKey("abc")).toBe("zoom:faces:publisher:abc");
  });
});

describe("ZoomFacesFramesPayloadSchema", () => {
  it("accepts a small JPEG face pack", () => {
    const parsed = ZoomFacesFramesPayloadSchema.safeParse({
      tournamentId: "t1",
      seq: 1,
      ts: Date.now(),
      faces: [
        {
          userId: 42,
          displayName: "Sanjay Nayar",
          jpegDataUrl: `data:image/jpeg;base64,${"A".repeat(40)}`,
        },
      ],
    });
    expect(parsed.success).toBe(true);
  });

  it("rejects oversized payloads", () => {
    const parsed = ZoomFacesFramesPayloadSchema.safeParse({
      tournamentId: "t1",
      seq: 1,
      ts: Date.now(),
      faces: [
        {
          userId: 1,
          displayName: "X",
          jpegDataUrl: `data:image/jpeg;base64,${"A".repeat(130_000)}`,
        },
      ],
    });
    expect(parsed.success).toBe(false);
  });
});

describe("ZoomFacesStatusSchema", () => {
  it("models publisher and viewer roles", () => {
    expect(
      ZoomFacesStatusSchema.parse({
        tournamentId: "t1",
        publisherUserId: "u1",
        publisherDisplayName: "Host",
        role: "viewer",
        subscriberCount: 3,
      }).role
    ).toBe("viewer");
  });
});
