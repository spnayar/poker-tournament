import { z } from "zod";

/**
 * One shared Meeting SDK join for the night: a single publisher joins Zoom as
 * "The Poker Table Club" and relays face JPEG snapshots over the game socket.
 * Other opted-in players subscribe only — they never open a second SDK client.
 */

export const ZOOM_FACES_REDIS_KEY_PREFIX = "zoom:faces:publisher:";

export function zoomFacesPublisherKey(tournamentId: string): string {
  return `${ZOOM_FACES_REDIS_KEY_PREFIX}${tournamentId}`;
}

export const ZoomFaceFrameSchema = z.object({
  /** Zoom attendee userId (numeric). */
  userId: z.number().int(),
  displayName: z.string().min(1).max(128),
  /** JPEG data URL (data:image/jpeg;base64,...) — keep small (~168×95). */
  jpegDataUrl: z.string().min(32).max(120_000),
});
export type ZoomFaceFrame = z.infer<typeof ZoomFaceFrameSchema>;

export const ZoomFacesFramesPayloadSchema = z.object({
  tournamentId: z.string().min(1),
  seq: z.number().int().nonnegative(),
  ts: z.number().int().nonnegative(),
  faces: z.array(ZoomFaceFrameSchema).max(9),
});
export type ZoomFacesFramesPayload = z.infer<typeof ZoomFacesFramesPayloadSchema>;

export const ZoomFacesSpeakingPayloadSchema = z.object({
  tournamentId: z.string().min(1),
  /** Poker seat userIds matched from Zoom active speakers. */
  speakingUserIds: z.array(z.string()).max(16),
});
export type ZoomFacesSpeakingPayload = z.infer<
  typeof ZoomFacesSpeakingPayloadSchema
>;

export const ZoomFacesStatusSchema = z.object({
  tournamentId: z.string().min(1),
  publisherUserId: z.string().nullable(),
  publisherDisplayName: z.string().nullable(),
  /** This socket's role after claim/subscribe. */
  role: z.enum(["none", "publisher", "viewer"]),
  subscriberCount: z.number().int().nonnegative(),
});
export type ZoomFacesStatus = z.infer<typeof ZoomFacesStatusSchema>;

export const ZoomFacesPublisherRecordSchema = z.object({
  userId: z.string().min(1),
  displayName: z.string().min(1).max(128),
  socketId: z.string().min(1),
  claimedAt: z.number().int().nonnegative(),
});
export type ZoomFacesPublisherRecord = z.infer<
  typeof ZoomFacesPublisherRecordSchema
>;

export const ZoomFacesClientEvents = {
  CLAIM: "zoom:faces:claim",
  RELEASE: "zoom:faces:release",
  SUBSCRIBE: "zoom:faces:subscribe",
  UNSUBSCRIBE: "zoom:faces:unsubscribe",
  FRAMES: "zoom:faces:frames",
  SPEAKING: "zoom:faces:speaking",
  STATUS_REQUEST: "zoom:faces:status-request",
} as const;

export const ZoomFacesServerEvents = {
  STATUS: "zoom:faces:status",
  FRAMES: "zoom:faces:frames",
  SPEAKING: "zoom:faces:speaking",
} as const;
