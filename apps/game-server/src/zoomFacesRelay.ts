import type Redis from "ioredis";
import type { Server, Socket } from "socket.io";
import {
  ZoomFacesFramesPayloadSchema,
  ZoomFacesPublisherRecordSchema,
  ZoomFacesSpeakingPayloadSchema,
  zoomFacesPublisherKey,
  type ZoomFacesPublisherRecord,
  type ZoomFacesStatus,
} from "@poker/protocol";

const PUBLISHER_TTL_SEC = 60 * 60 * 8; // game night

type RoomLike = {
  hostUserId: string;
  playerSockets: Map<string, string>;
};

/** In-memory subscriber sets per tournament (socket ids). */
const subscribers = new Map<string, Set<string>>();

function subSet(tournamentId: string): Set<string> {
  let set = subscribers.get(tournamentId);
  if (!set) {
    set = new Set();
    subscribers.set(tournamentId, set);
  }
  return set;
}

export async function readPublisher(
  redis: Redis,
  tournamentId: string
): Promise<ZoomFacesPublisherRecord | null> {
  const raw = await redis.get(zoomFacesPublisherKey(tournamentId));
  if (!raw) return null;
  try {
    const parsed = ZoomFacesPublisherRecordSchema.safeParse(JSON.parse(raw));
    return parsed.success ? parsed.data : null;
  } catch {
    return null;
  }
}

async function writePublisher(
  redis: Redis,
  tournamentId: string,
  record: ZoomFacesPublisherRecord
): Promise<void> {
  await redis.set(
    zoomFacesPublisherKey(tournamentId),
    JSON.stringify(record),
    "EX",
    PUBLISHER_TTL_SEC
  );
}

async function clearPublisher(
  redis: Redis,
  tournamentId: string,
  onlyIfUserId?: string
): Promise<boolean> {
  const key = zoomFacesPublisherKey(tournamentId);
  if (!onlyIfUserId) {
    await redis.del(key);
    return true;
  }
  const current = await readPublisher(redis, tournamentId);
  if (!current || current.userId !== onlyIfUserId) return false;
  await redis.del(key);
  return true;
}

function buildStatus(
  tournamentId: string,
  publisher: ZoomFacesPublisherRecord | null,
  role: ZoomFacesStatus["role"]
): ZoomFacesStatus {
  return {
    tournamentId,
    publisherUserId: publisher?.userId ?? null,
    publisherDisplayName: publisher?.displayName ?? null,
    role,
    subscriberCount: subSet(tournamentId).size,
  };
}

function emitStatusToSocket(
  socket: Socket,
  tournamentId: string,
  publisher: ZoomFacesPublisherRecord | null,
  role: ZoomFacesStatus["role"]
): void {
  socket.emit("zoom:faces:status", buildStatus(tournamentId, publisher, role));
}

function broadcastStatus(
  io: Server,
  tournamentId: string,
  publisher: ZoomFacesPublisherRecord | null
): void {
  const room = `tournament:${tournamentId}`;
  // Per-socket role: only the claiming socket is publisher (not every tab
  // for that userId) — prevents a second "The Poker Table Club" Meeting join.
  for (const sock of io.sockets.adapter.rooms.get(room) ?? []) {
    const s = io.sockets.sockets.get(sock);
    if (!s) continue;
    let role: ZoomFacesStatus["role"] = "none";
    if (publisher && s.id === publisher.socketId) role = "publisher";
    else if (publisher && subSet(tournamentId).has(s.id)) role = "viewer";
    else s.data.zoomFacesRole = "none";
    emitStatusToSocket(s, tournamentId, publisher, role);
  }
}

/**
 * Resolve tournament id for zoom faces — seated players or watchers.
 */
export function zoomTournamentIdForSocket(socket: Socket): string | null {
  const tid =
    (socket.data.tournamentId as string | undefined) ??
    (socket.data.watchingTournamentId as string | undefined);
  return tid ?? null;
}

export async function handleZoomFacesClaim(opts: {
  io: Server;
  redis: Redis;
  socket: Socket;
  userId: string;
  displayName: string;
  room: RoomLike | null;
}): Promise<void> {
  const { io, redis, socket, userId, displayName, room } = opts;
  const tournamentId = zoomTournamentIdForSocket(socket);
  if (!tournamentId) {
    socket.emit("error", { message: "Join the table before enabling faces" });
    return;
  }

  const existing = await readPublisher(redis, tournamentId);
  if (existing) {
    const stillConnected =
      io.sockets.sockets.get(existing.socketId)?.connected === true;
    if (stillConnected && existing.userId !== userId) {
      // Someone else holds the sole SDK join — this client becomes a viewer.
      subSet(tournamentId).add(socket.id);
      socket.data.zoomFacesRole = "viewer";
      emitStatusToSocket(socket, tournamentId, existing, "viewer");
      broadcastStatus(io, tournamentId, existing);
      return;
    }
    if (stillConnected && existing.userId === userId) {
      // Re-claim by same user (refresh).
      const record: ZoomFacesPublisherRecord = {
        userId,
        displayName: displayName || existing.displayName,
        socketId: socket.id,
        claimedAt: existing.claimedAt,
      };
      await writePublisher(redis, tournamentId, record);
      subSet(tournamentId).delete(socket.id);
      socket.data.zoomFacesRole = "publisher";
      emitStatusToSocket(socket, tournamentId, record, "publisher");
      broadcastStatus(io, tournamentId, record);
      return;
    }
    // Stale publisher (disconnected) — take over.
  }

  // Prefer host when both race: if host is not the claimer and room says
  // host already has a pending claim window, still allow first claimer —
  // first successful claim wins; host can reclaim after release.
  void room;

  const record: ZoomFacesPublisherRecord = {
    userId,
    displayName: displayName || "Player",
    socketId: socket.id,
    claimedAt: Date.now(),
  };
  // Atomic NX claim — prevents two browsers both becoming The Poker Table Club.
  const claimed = await redis.set(
    zoomFacesPublisherKey(tournamentId),
    JSON.stringify(record),
    "EX",
    PUBLISHER_TTL_SEC,
    "NX"
  );
  if (claimed !== "OK") {
    const winner = await readPublisher(redis, tournamentId);
    if (winner && winner.userId !== userId) {
      subSet(tournamentId).add(socket.id);
      socket.data.zoomFacesRole = "viewer";
      emitStatusToSocket(socket, tournamentId, winner, "viewer");
      broadcastStatus(io, tournamentId, winner);
      return;
    }
    // Same user won a parallel claim — refresh record.
    await writePublisher(redis, tournamentId, record);
  }
  subSet(tournamentId).delete(socket.id);
  socket.data.zoomFacesRole = "publisher";
  emitStatusToSocket(socket, tournamentId, record, "publisher");
  broadcastStatus(io, tournamentId, record);
}

export async function handleZoomFacesRelease(opts: {
  io: Server;
  redis: Redis;
  socket: Socket;
  userId: string;
}): Promise<void> {
  const { io, redis, socket, userId } = opts;
  const tournamentId = zoomTournamentIdForSocket(socket);
  if (!tournamentId) return;

  const cleared = await clearPublisher(redis, tournamentId, userId);
  subSet(tournamentId).delete(socket.id);
  socket.data.zoomFacesRole = "none";
  if (cleared) {
    // Shared join ended — drop viewers so they can re-claim or wait.
    subSet(tournamentId).clear();
    broadcastStatus(io, tournamentId, null);
  } else {
    const publisher = await readPublisher(redis, tournamentId);
    emitStatusToSocket(socket, tournamentId, publisher, "none");
  }
}

export async function handleZoomFacesSubscribe(opts: {
  io: Server;
  redis: Redis;
  socket: Socket;
}): Promise<void> {
  const { io, redis, socket } = opts;
  const tournamentId = zoomTournamentIdForSocket(socket);
  if (!tournamentId) {
    socket.emit("error", { message: "Join the table before enabling faces" });
    return;
  }
  const publisher = await readPublisher(redis, tournamentId);
  if (!publisher) {
    // No publisher yet — claim instead so the night still gets one join.
    const user = socket.data.user as { userId: string; displayName: string };
    await handleZoomFacesClaim({
      io,
      redis,
      socket,
      userId: user.userId,
      displayName: user.displayName,
      room: null,
    });
    return;
  }
  if (publisher.socketId === socket.id) {
    socket.data.zoomFacesRole = "publisher";
    emitStatusToSocket(socket, tournamentId, publisher, "publisher");
    return;
  }
  // Same user, different tab/socket — view the shared relay; do not re-join SDK.
  if (publisher.userId === (socket.data.user as { userId: string }).userId) {
    subSet(tournamentId).add(socket.id);
    socket.data.zoomFacesRole = "viewer";
    emitStatusToSocket(socket, tournamentId, publisher, "viewer");
    broadcastStatus(io, tournamentId, publisher);
    return;
  }
  subSet(tournamentId).add(socket.id);
  socket.data.zoomFacesRole = "viewer";
  emitStatusToSocket(socket, tournamentId, publisher, "viewer");
  broadcastStatus(io, tournamentId, publisher);
}

export async function handleZoomFacesUnsubscribe(opts: {
  io: Server;
  redis: Redis;
  socket: Socket;
}): Promise<void> {
  const { io, redis, socket } = opts;
  const tournamentId = zoomTournamentIdForSocket(socket);
  if (!tournamentId) return;
  subSet(tournamentId).delete(socket.id);
  if (socket.data.zoomFacesRole === "viewer") {
    socket.data.zoomFacesRole = "none";
  }
  const publisher = await readPublisher(redis, tournamentId);
  emitStatusToSocket(socket, tournamentId, publisher, "none");
  if (publisher) broadcastStatus(io, tournamentId, publisher);
}

export async function handleZoomFacesFrames(opts: {
  io: Server;
  redis: Redis;
  socket: Socket;
  userId: string;
  data: unknown;
}): Promise<void> {
  const { io, redis, socket, userId, data } = opts;
  const tournamentId = zoomTournamentIdForSocket(socket);
  if (!tournamentId) return;

  const publisher = await readPublisher(redis, tournamentId);
  if (!publisher || publisher.userId !== userId) return;

  const parsed = ZoomFacesFramesPayloadSchema.safeParse(data);
  if (!parsed.success) return;
  if (parsed.data.tournamentId !== tournamentId) return;

  // Relay only to opted-in viewers (not the whole table — bandwidth).
  for (const sid of subSet(tournamentId)) {
    if (sid === socket.id) continue;
    io.to(sid).emit("zoom:faces:frames", parsed.data);
  }
}

export async function handleZoomFacesSpeaking(opts: {
  io: Server;
  redis: Redis;
  socket: Socket;
  userId: string;
  data: unknown;
}): Promise<void> {
  const { io, redis, socket, userId, data } = opts;
  const tournamentId = zoomTournamentIdForSocket(socket);
  if (!tournamentId) return;

  const publisher = await readPublisher(redis, tournamentId);
  if (!publisher || publisher.userId !== userId) return;

  const parsed = ZoomFacesSpeakingPayloadSchema.safeParse(data);
  if (!parsed.success) return;
  if (parsed.data.tournamentId !== tournamentId) return;

  io.to(`tournament:${tournamentId}`).emit("zoom:faces:speaking", parsed.data);
}

export async function handleZoomFacesStatusRequest(opts: {
  redis: Redis;
  socket: Socket;
}): Promise<void> {
  const { redis, socket } = opts;
  const tournamentId = zoomTournamentIdForSocket(socket);
  if (!tournamentId) {
    emitStatusToSocket(socket, "", null, "none");
    return;
  }
  const publisher = await readPublisher(redis, tournamentId);
  let role: ZoomFacesStatus["role"] = "none";
  if (publisher && publisher.socketId === socket.id) role = "publisher";
  else if (publisher && subSet(tournamentId).has(socket.id)) role = "viewer";
  emitStatusToSocket(socket, tournamentId, publisher, role);
}

/** Drop publisher claim / subscriptions when a socket disconnects. */
export async function handleZoomFacesDisconnect(opts: {
  io: Server;
  redis: Redis;
  socket: Socket;
  userId: string;
}): Promise<void> {
  const { io, redis, socket, userId } = opts;
  const tournamentId = zoomTournamentIdForSocket(socket);
  if (!tournamentId) return;

  subSet(tournamentId).delete(socket.id);

  const publisher = await readPublisher(redis, tournamentId);
  if (publisher && publisher.userId === userId && publisher.socketId === socket.id) {
    await clearPublisher(redis, tournamentId, userId);
    subSet(tournamentId).clear();
    broadcastStatus(io, tournamentId, null);
  } else if (publisher) {
    broadcastStatus(io, tournamentId, publisher);
  }
}
