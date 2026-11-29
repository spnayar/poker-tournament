import { describe, expect, it } from "vitest";
import {
  ZoomFacesFramesPayloadSchema,
  ZoomFacesPublisherRecordSchema,
  zoomFacesPublisherKey,
} from "@poker/protocol";

describe("zoom faces shared-join contracts", () => {
  it("uses a stable Redis key per tournament", () => {
    expect(zoomFacesPublisherKey("t-99")).toBe("zoom:faces:publisher:t-99");
  });

  it("accepts publisher records written by claim", () => {
    const parsed = ZoomFacesPublisherRecordSchema.safeParse({
      userId: "u1",
      displayName: "Sanjay",
      socketId: "sock-1",
      claimedAt: 1,
    });
    expect(parsed.success).toBe(true);
  });

  it("accepts relay frames under the JPEG size cap", () => {
    const jpeg = `data:image/jpeg;base64,${Buffer.alloc(800, 1).toString("base64")}`;
    const parsed = ZoomFacesFramesPayloadSchema.safeParse({
      tournamentId: "t1",
      seq: 3,
      ts: Date.now(),
      faces: [{ userId: 7, displayName: "Sanjay Nayar", jpegDataUrl: jpeg }],
    });
    expect(parsed.success).toBe(true);
  });
});
