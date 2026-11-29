import { describe, expect, it } from "vitest";
import { zoomFacesPublisherKey } from "@poker/protocol";

describe("zoomFacesPublisherKey", () => {
  it("matches game-server Redis key", () => {
    expect(zoomFacesPublisherKey("night-1")).toBe(
      "zoom:faces:publisher:night-1"
    );
  });
});
