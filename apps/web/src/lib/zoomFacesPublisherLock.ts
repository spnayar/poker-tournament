/**
 * Redis lock shared with game-server: only the claimed publisher may mint a
 * Meeting SDK JWT. Prevents N browsers from each joining as The Poker Table Club.
 */

import Redis from "ioredis";
import {
  ZoomFacesPublisherRecordSchema,
  zoomFacesPublisherKey,
  type ZoomFacesPublisherRecord,
} from "@poker/protocol";

let redis: Redis | null | undefined;

function getRedis(): Redis | null {
  if (redis !== undefined) return redis;
  const url = process.env["REDIS_URL"];
  if (!url) {
    redis = null;
    return null;
  }
  try {
    redis = new Redis(url, {
      maxRetriesPerRequest: 1,
      enableOfflineQueue: false,
      lazyConnect: true,
    });
    redis.on("error", (err) => {
      console.warn("[zoomFacesPublisherLock] Redis error", err.message);
    });
    return redis;
  } catch {
    redis = null;
    return null;
  }
}

export async function readZoomFacesPublisher(
  tournamentId: string
): Promise<ZoomFacesPublisherRecord | null> {
  const client = getRedis();
  if (!client) return null;
  try {
    if (client.status !== "ready") {
      await client.connect().catch(() => undefined);
    }
    const raw = await client.get(zoomFacesPublisherKey(tournamentId));
    if (!raw) return null;
    const parsed = ZoomFacesPublisherRecordSchema.safeParse(JSON.parse(raw));
    return parsed.success ? parsed.data : null;
  } catch {
    return null;
  }
}

/**
 * Allow signature mint when:
 * - Redis unavailable (dev without Redis) — soft allow, or
 * - Claimed publisher matches the requesting user.
 */
export async function assertZoomFacesPublisher(
  tournamentId: string,
  userId: string
): Promise<
  | { ok: true }
  | { ok: false; code: string; error: string; status: number }
> {
  const client = getRedis();
  if (!client) {
    // Production must enforce the sole publisher lock. Dev without Redis soft-allows.
    if (process.env.NODE_ENV === "production") {
      return {
        ok: false,
        status: 503,
        code: "ZOOM_FACES_LOCK_UNAVAILABLE",
        error:
          "Shared Zoom faces lock unavailable. Try again shortly, or use Join Zoom for audio.",
      };
    }
    return { ok: true };
  }

  const publisher = await readZoomFacesPublisher(tournamentId);
  if (!publisher) {
    return {
      ok: false,
      status: 409,
      code: "ZOOM_FACES_CLAIM_REQUIRED",
      error:
        "Claim the shared Zoom faces session from the table before joining Meeting SDK.",
    };
  }
  if (publisher.userId !== userId) {
    return {
      ok: false,
      status: 409,
      code: "ZOOM_FACES_PUBLISHER_TAKEN",
      error:
        "Another player already holds the sole Zoom faces join for this night. Enable Show faces to view their relay.",
    };
  }
  return { ok: true };
}
