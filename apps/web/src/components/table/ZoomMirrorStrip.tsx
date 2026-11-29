"use client";

import {
  createContext,
  useContext,
  useEffect,
  useRef,
  useState,
  useCallback,
  type MutableRefObject,
  type ReactNode,
  type RefObject,
} from "react";
import { createPortal } from "react-dom";
import type { Socket } from "socket.io-client";
import {
  ClientEvents,
  ServerEvents,
  ZoomFacesFramesPayloadSchema,
  ZoomFacesSpeakingPayloadSchema,
  ZoomFacesStatusSchema,
  type ZoomFacesStatus,
} from "@poker/protocol";
import {
  matchSpeakerUserIds,
  ZOOM_MIRROR_PARTICIPANT_NAME,
} from "@/lib/zoomDisplayName";
import {
  loadZoomMtgEmbedded,
  type ZoomEmbeddedClient,
} from "@/lib/zoomMeetingSdkLoader";
import {
  captureFaceJpeg,
  startFaceBlit,
  stripZoomChrome,
} from "./zoomFaceMedia";
import {
  ZOOM_FACES_MAX,
  ZOOM_FACES_PHONE_STRIP_HEIGHT,
  ZOOM_FACES_TILE_GAP,
  ZOOM_FACES_TILE_HEIGHT,
  ZOOM_FACES_TILE_WIDTH,
  ZOOM_SDK_TILE_HEIGHT,
  ZOOM_SDK_TILE_WIDTH,
  listVideoOnFaces,
  stackHeightForTiles,
  type ZoomFaceTileModel,
} from "./zoomFacesLayout";

export {
  ZOOM_SDK_VIEW_HEIGHT,
  ZOOM_SDK_VIEW_WIDTH,
  ZOOM_FACES_MAX,
} from "./zoomFacesLayout";

/** ~3 fps JPEG relay — enough for faces, light on the game socket. */
const FACE_RELAY_INTERVAL_MS = 350;
const FACE_JPEG_W = ZOOM_FACES_TILE_WIDTH * 2;
const FACE_JPEG_H = ZOOM_FACES_TILE_HEIGHT * 2;

type ZoomStatus = {
  videoMode: string;
  zoomJoinUrl: string | null;
  zoomMeetingNumber: string | null;
  hasPwdQuery: boolean;
  hasPasscodePlain: boolean;
  mirrorConfigured: boolean;
  canMirror: boolean;
};

type SeatLike = { userId: string; displayName: string };

type ZoomMirrorContextValue = {
  status: ZoomStatus | null;
  joining: boolean;
  /** Local session opted into faces (publisher SDK joined or viewer subscribed). */
  joined: boolean;
  expanded: boolean;
  error: string | null;
  canAttemptMirror: boolean;
  role: ZoomFacesStatus["role"];
  publisherDisplayName: string | null;
  videoOnCount: number;
  faces: ZoomFaceTileModel[];
  /** Viewer (and publisher fallback) JPEG map keyed by Zoom userId. */
  faceJpegs: Record<number, string>;
  rootRef: RefObject<HTMLDivElement | null>;
  startMirror: () => void;
  leaveMirror: () => void;
  setExpanded: (next: boolean) => void;
};

const ZoomMirrorContext = createContext<ZoomMirrorContextValue | null>(null);

function useZoomMirror(): ZoomMirrorContextValue {
  const ctx = useContext(ZoomMirrorContext);
  if (!ctx) {
    throw new Error("Zoom mirror components require ZoomMirrorProvider");
  }
  return ctx;
}

type ZoomMirrorProviderProps = {
  tournamentId: string;
  seats: SeatLike[];
  socket: Socket | null;
  onSpeakingUserIds: (userIds: string[]) => void;
  children: ReactNode;
};

function readFaces(client: ZoomEmbeddedClient): ZoomFaceTileModel[] {
  try {
    const list = client.getAttendeeslist?.() ?? [];
    return listVideoOnFaces(list, ZOOM_MIRROR_PARTICIPANT_NAME, ZOOM_FACES_MAX);
  } catch {
    return [];
  }
}

/**
 * Meeting SDK video mirror — one shared join for the night.
 *
 * Publisher (first claimer, often host): joins Meeting SDK once as
 * "The Poker Table Club", blits local tiles, relays JPEG snapshots + speaking
 * over the game WebSocket.
 *
 * Viewers: never open Meeting SDK; render relayed JPEGs when they opt in.
 */
export function ZoomMirrorProvider({
  tournamentId,
  seats,
  socket,
  onSpeakingUserIds,
  children,
}: ZoomMirrorProviderProps) {
  const rootRef = useRef<HTMLDivElement>(null);
  const clientRef = useRef<ZoomEmbeddedClient | null>(null);
  const seatsRef = useRef(seats);
  seatsRef.current = seats;
  const facesRef = useRef<ZoomFaceTileModel[]>([]);
  const relaySeqRef = useRef(0);
  const roleRef = useRef<ZoomFacesStatus["role"]>("none");
  const joiningSdkRef = useRef(false);

  const [status, setStatus] = useState<ZoomStatus | null>(null);
  const [expanded, setExpanded] = useState(false);
  const [joining, setJoining] = useState(false);
  const [joined, setJoined] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [faces, setFaces] = useState<ZoomFaceTileModel[]>([]);
  const [faceJpegs, setFaceJpegs] = useState<Record<number, string>>({});
  const [role, setRole] = useState<ZoomFacesStatus["role"]>("none");
  const [publisherDisplayName, setPublisherDisplayName] = useState<
    string | null
  >(null);

  facesRef.current = faces;
  roleRef.current = role;

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const res = await fetch(`/api/tournaments/${tournamentId}/zoom`);
        if (!res.ok) return;
        const data = await res.json();
        if (!cancelled) setStatus(data.zoom ?? null);
      } catch {
        /* ignore — faces are optional */
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [tournamentId]);

  useEffect(() => {
    const root = document.documentElement;
    if (joined && expanded) {
      root.classList.add("zoom-faces-active");
    } else {
      root.classList.remove("zoom-faces-active");
    }
    return () => root.classList.remove("zoom-faces-active");
  }, [joined, expanded]);

  const enforceAudioOff = useCallback(async (client: ZoomEmbeddedClient) => {
    try {
      await client.stopAudio?.();
    } catch {
      /* stopAudio may no-op if audio never joined */
    }
    try {
      await client.mute?.(true);
    } catch {
      /* mute may fail before media ready */
    }
  }, []);

  const pinGalleryForVideoOn = useCallback(
    async (client: ZoomEmbeddedClient, count: number) => {
      const tiles = Math.max(1, Math.min(ZOOM_FACES_MAX, count || 1));
      const height = ZOOM_SDK_TILE_HEIGHT * tiles;
      try {
        await client.setViewType?.("gallery");
      } catch {
        /* view type may be unavailable mid-join */
      }
      try {
        client.updateVideoOptions?.({
          isResizable: false,
          viewSizes: {
            default: { width: ZOOM_SDK_TILE_WIDTH, height },
            ribbon: { width: ZOOM_SDK_TILE_WIDTH, height },
          },
          popper: { disableDraggable: true },
        });
      } catch {
        /* size pin is best-effort */
      }
    },
    []
  );

  const refreshFaces = useCallback(
    (client: ZoomEmbeddedClient) => {
      const next = readFaces(client);
      setFaces(next);
      void pinGalleryForVideoOn(client, next.length);
      stripZoomChrome(document);
    },
    [pinGalleryForVideoOn]
  );

  const leaveSdk = useCallback(async () => {
    const client = clientRef.current;
    clientRef.current = null;
    if (!client) return;
    try {
      await client.leaveMeeting?.();
    } catch {
      /* leaving is best-effort */
    }
  }, []);

  const leaveMirror = useCallback(async () => {
    const wasPublisher = roleRef.current === "publisher";
    const wasViewer = roleRef.current === "viewer";
    setJoined(false);
    setExpanded(false);
    setFaces([]);
    setFaceJpegs({});
    setRole("none");
    setPublisherDisplayName(null);
    onSpeakingUserIds([]);
    await leaveSdk();
    if (socket?.connected) {
      if (wasPublisher) {
        socket.emit(ClientEvents.ZOOM_FACES_RELEASE);
      } else if (wasViewer) {
        socket.emit(ClientEvents.ZOOM_FACES_UNSUBSCRIBE);
      }
    }
  }, [leaveSdk, onSpeakingUserIds, socket]);

  const joinAsPublisher = useCallback(async () => {
    setError(null);
    setJoining(true);
    try {
      const res = await fetch(
        `/api/tournaments/${tournamentId}/zoom/signature`,
        { method: "POST" }
      );
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setError(
          typeof data.error === "string"
            ? data.error
            : "Could not start table faces"
        );
        if (socket?.connected) {
          socket.emit(ClientEvents.ZOOM_FACES_RELEASE);
        }
        setRole("none");
        return;
      }

      if (data.audioPolicy !== "mirror_video_only") {
        setError("Server refused mirror without audio-off policy");
        return;
      }

      const root = rootRef.current;
      if (!root) {
        setError("Video container missing");
        return;
      }

      setExpanded(true);

      const ZoomMtgEmbedded = await loadZoomMtgEmbedded();
      const client = ZoomMtgEmbedded.createClient();
      clientRef.current = client;

      const onActiveSpeaker = (payload: unknown) => {
        try {
          const speakers = Array.isArray(payload)
            ? (payload as {
                displayName?: string | null;
                userName?: string | null;
              }[])
            : [];
          const ids = matchSpeakerUserIds(seatsRef.current ?? [], speakers);
          onSpeakingUserIds(ids);
          if (socket?.connected) {
            socket.emit(ClientEvents.ZOOM_FACES_SPEAKING, {
              tournamentId,
              speakingUserIds: ids,
            });
          }
        } catch {
          onSpeakingUserIds([]);
        }
        void enforceAudioOff(client);
      };

      const onRosterChange = () => {
        refreshFaces(client);
        void enforceAudioOff(client);
      };

      await client.init({
        zoomAppRoot: root,
        language: "en-US",
        patchJsMedia: true,
        leaveOnPageUnload: true,
        disableJoinAudio: true,
        disablePreview: true,
        maximumVideosInGalleryView: ZOOM_FACES_MAX,
        customize: {
          meetingInfo: [],
          video: {
            isResizable: false,
            defaultViewType: "gallery",
            viewSizes: {
              default: {
                width: ZOOM_SDK_TILE_WIDTH,
                height: ZOOM_SDK_TILE_HEIGHT,
              },
              ribbon: {
                width: ZOOM_SDK_TILE_WIDTH,
                height: ZOOM_SDK_TILE_HEIGHT * ZOOM_FACES_MAX,
              },
            },
            popper: { disableDraggable: true },
          },
        },
      });

      client.on?.("active-speaker", onActiveSpeaker);
      client.on?.("user-added", onRosterChange);
      client.on?.("user-removed", onRosterChange);
      client.on?.("user-updated", onRosterChange);

      const userName = ZOOM_MIRROR_PARTICIPANT_NAME;
      const meetingNumber = String(data.meetingNumber ?? "").trim();
      const password =
        typeof data.password === "string" ? data.password : "";
      const signature =
        typeof data.signature === "string" ? data.signature : "";
      if (!signature || !meetingNumber) {
        setError("Meeting SDK join is missing signature or meeting number");
        clientRef.current = null;
        setExpanded(false);
        if (socket?.connected) socket.emit(ClientEvents.ZOOM_FACES_RELEASE);
        setRole("none");
        return;
      }

      await client.join({
        signature,
        meetingNumber,
        password,
        userName,
      });

      await enforceAudioOff(client);
      refreshFaces(client);
      stripZoomChrome(document);
      setJoined(true);
      setRole("publisher");
    } catch (err) {
      const raw =
        err instanceof Error ? err.message : "Meeting SDK join failed";
      const message = /reading 'includes'/i.test(raw)
        ? "Could not start table faces (Zoom listener ran before init). Try again."
        : raw;
      setError(message);
      clientRef.current = null;
      setJoined(false);
      setExpanded(false);
      setFaces([]);
      setRole("none");
      onSpeakingUserIds([]);
      if (socket?.connected) socket.emit(ClientEvents.ZOOM_FACES_RELEASE);
    } finally {
      setJoining(false);
    }
  }, [
    enforceAudioOff,
    onSpeakingUserIds,
    refreshFaces,
    socket,
    tournamentId,
  ]);

  const startMirror = useCallback(() => {
    if (!socket?.connected) {
      setError("Connect to the table before enabling faces");
      return;
    }
    setError(null);
    setJoining(true);
    setExpanded(true);
    // Claim sole publisher slot (or become viewer if taken).
    socket.emit(ClientEvents.ZOOM_FACES_CLAIM);
  }, [socket]);

  // Handle shared-session status / frames / speaking from game-server.
  useEffect(() => {
    if (!socket) return;

    const onStatus = (payload: unknown) => {
      const parsed = ZoomFacesStatusSchema.safeParse(payload);
      if (!parsed.success) return;
      if (parsed.data.tournamentId && parsed.data.tournamentId !== tournamentId) {
        return;
      }
      setPublisherDisplayName(parsed.data.publisherDisplayName);
      setRole(parsed.data.role);

      if (parsed.data.role === "publisher") {
        // Only join SDK once per claim (guard against status re-broadcasts).
        if (!clientRef.current && !joiningSdkRef.current) {
          joiningSdkRef.current = true;
          void joinAsPublisher().finally(() => {
            joiningSdkRef.current = false;
          });
        } else if (clientRef.current) {
          setJoining(false);
          setJoined(true);
          setExpanded(true);
        }
      } else if (parsed.data.role === "viewer") {
        setJoining(false);
        setJoined(true);
        setExpanded(true);
        // Ensure we are not holding an SDK client as a viewer.
        void leaveSdk();
      } else if (parsed.data.role === "none") {
        // Publisher left or we released — clear local faces session.
        if (clientRef.current || roleRef.current !== "none") {
          setJoined(false);
          setExpanded(false);
          setFaces([]);
          setFaceJpegs({});
          onSpeakingUserIds([]);
          void leaveSdk();
        }
      }
    };

    const onFrames = (payload: unknown) => {
      if (roleRef.current !== "viewer") return;
      const parsed = ZoomFacesFramesPayloadSchema.safeParse(payload);
      if (!parsed.success) return;
      if (parsed.data.tournamentId !== tournamentId) return;
      const nextFaces: ZoomFaceTileModel[] = parsed.data.faces.map((f) => ({
        userId: f.userId,
        displayName: f.displayName,
      }));
      const jpegs: Record<number, string> = {};
      for (const f of parsed.data.faces) {
        jpegs[f.userId] = f.jpegDataUrl;
      }
      setFaces(nextFaces);
      setFaceJpegs(jpegs);
    };

    const onSpeaking = (payload: unknown) => {
      const parsed = ZoomFacesSpeakingPayloadSchema.safeParse(payload);
      if (!parsed.success) return;
      if (parsed.data.tournamentId !== tournamentId) return;
      // Publisher already applied locally; viewers (and others) take relay.
      if (roleRef.current !== "publisher") {
        onSpeakingUserIds(parsed.data.speakingUserIds);
      }
    };

    socket.on(ServerEvents.ZOOM_FACES_STATUS, onStatus);
    socket.on(ServerEvents.ZOOM_FACES_FRAMES, onFrames);
    socket.on(ServerEvents.ZOOM_FACES_SPEAKING, onSpeaking);
    socket.emit(ClientEvents.ZOOM_FACES_STATUS_REQUEST);

    return () => {
      socket.off(ServerEvents.ZOOM_FACES_STATUS, onStatus);
      socket.off(ServerEvents.ZOOM_FACES_FRAMES, onFrames);
      socket.off(ServerEvents.ZOOM_FACES_SPEAKING, onSpeaking);
    };
  }, [joinAsPublisher, leaveSdk, onSpeakingUserIds, socket, tournamentId]);

  // Publisher: relay JPEG snapshots to opted-in viewers.
  // Keep last-good JPEGs so a brief blit miss does not clear viewers back to
  // "Waiting for shared faces…".
  useEffect(() => {
    if (!joined || role !== "publisher" || !socket?.connected) return;
    const lastGood = new Map<
      number,
      { displayName: string; jpegDataUrl: string }
    >();
    const id = window.setInterval(() => {
      const root = rootRef.current;
      const current = facesRef.current;
      if (!current.length) {
        lastGood.clear();
        socket.emit(ClientEvents.ZOOM_FACES_FRAMES, {
          tournamentId,
          seq: ++relaySeqRef.current,
          ts: Date.now(),
          faces: [],
        });
        return;
      }
      const liveIds = new Set(current.map((f) => f.userId));
      for (const id of [...lastGood.keys()]) {
        if (!liveIds.has(id)) lastGood.delete(id);
      }
      const facesPayload = [];
      for (const face of current) {
        const jpeg = captureFaceJpeg(
          root,
          face.displayName,
          FACE_JPEG_W,
          FACE_JPEG_H,
          0.55,
          face.userId
        );
        if (jpeg) {
          lastGood.set(face.userId, {
            displayName: face.displayName,
            jpegDataUrl: jpeg,
          });
        }
        const cached = lastGood.get(face.userId);
        if (!cached) continue;
        facesPayload.push({
          userId: face.userId,
          displayName: face.displayName,
          jpegDataUrl: cached.jpegDataUrl,
        });
      }
      // Skip empty emits while roster is non-empty — avoids wiping viewers
      // during the first seconds before Component View attaches canvases.
      if (!facesPayload.length) return;
      socket.emit(ClientEvents.ZOOM_FACES_FRAMES, {
        tournamentId,
        seq: ++relaySeqRef.current,
        ts: Date.now(),
        faces: facesPayload,
      });
    }, FACE_RELAY_INTERVAL_MS);
    return () => window.clearInterval(id);
  }, [joined, role, socket, tournamentId]);

  useEffect(() => {
    return () => {
      void leaveMirror();
    };
  }, [leaveMirror]);

  useEffect(() => {
    if (!joined || !expanded) return;
    stripZoomChrome(document);
    const id = window.setInterval(() => stripZoomChrome(document), 750);
    const mo = new MutationObserver(() => stripZoomChrome(document));
    mo.observe(document.body, { childList: true, subtree: true });
    return () => {
      window.clearInterval(id);
      mo.disconnect();
    };
  }, [joined, expanded]);

  // If claim timed out with no status, clear joining spinner.
  useEffect(() => {
    if (!joining) return;
    const t = window.setTimeout(() => {
      if (roleRef.current === "none") {
        setJoining(false);
        setError((prev) => prev ?? "Could not start shared faces session");
      }
    }, 12_000);
    return () => window.clearTimeout(t);
  }, [joining]);

  const canAttemptMirror = Boolean(
    status?.mirrorConfigured && status?.canMirror
  );

  const value: ZoomMirrorContextValue = {
    status,
    joining,
    joined,
    expanded,
    error,
    canAttemptMirror,
    role,
    publisherDisplayName,
    videoOnCount: faces.length,
    faces,
    faceJpegs,
    rootRef,
    startMirror,
    leaveMirror: () => {
      void leaveMirror();
    },
    setExpanded,
  };

  return (
    <ZoomMirrorContext.Provider value={value}>
      {children}
    </ZoomMirrorContext.Provider>
  );
}

/** Slim Join / Show / Hide controls — no video height. */
export function ZoomMirrorToolbar() {
  const {
    status,
    joining,
    joined,
    expanded,
    error,
    canAttemptMirror,
    role,
    publisherDisplayName,
    startMirror,
    leaveMirror,
    setExpanded,
  } = useZoomMirror();

  if (!status?.zoomJoinUrl && !status?.zoomMeetingNumber) {
    return null;
  }

  return (
    <div className="shrink-0 w-full max-w-7xl mx-auto">
      <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-[11px] sm:text-xs text-slate-400 mb-0.5">
        <span className="text-emerald-400/90 font-medium">Zoom linked</span>
        {status.zoomMeetingNumber ? (
          <span className="font-mono text-slate-500">
            · {status.zoomMeetingNumber}
          </span>
        ) : null}
        {status.zoomJoinUrl ? (
          <>
            <a
              href={status.zoomJoinUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="text-emerald-300 hover:text-emerald-200 underline-offset-2 hover:underline"
            >
              Join Zoom
            </a>
            <button
              type="button"
              className="text-slate-400 hover:text-slate-200 underline-offset-2 hover:underline"
              onClick={() => {
                void navigator.clipboard?.writeText(status.zoomJoinUrl!);
              }}
            >
              Copy
            </button>
          </>
        ) : null}
        {canAttemptMirror ? (
          joined ? (
            <button
              type="button"
              className="text-amber-300 hover:text-amber-200 underline-offset-2 hover:underline"
              onClick={() => setExpanded(!expanded)}
            >
              {expanded ? "Hide faces" : "Show faces"}
            </button>
          ) : (
            <button
              type="button"
              disabled={joining}
              className="text-amber-300 hover:text-amber-200 underline-offset-2 hover:underline disabled:opacity-50"
              onClick={startMirror}
            >
              {joining ? "Starting faces…" : "Show table faces"}
            </button>
          )
        ) : status.mirrorConfigured && !status.hasPasscodePlain ? (
          <span className="text-amber-400/80">
            · Host: add plain Zoom passcode for in-app faces
          </span>
        ) : !status.mirrorConfigured ? (
          <span className="text-slate-500">
            · In-app faces need Meeting SDK credentials
          </span>
        ) : null}
        {joined && role === "viewer" && publisherDisplayName ? (
          <span className="text-slate-500">
            · via {publisherDisplayName}
          </span>
        ) : null}
        {joined && role === "publisher" ? (
          <span className="text-slate-500">· shared join</span>
        ) : null}
        {joined ? (
          <button
            type="button"
            className="text-slate-500 hover:text-slate-300 underline-offset-2 hover:underline"
            onClick={leaveMirror}
          >
            Leave faces
          </button>
        ) : null}
      </div>
      {error ? (
        <p
          className="text-[11px] text-amber-300/90 mb-0.5 truncate"
          title={error}
        >
          {error}
        </p>
      ) : null}
    </div>
  );
}

function ZoomFaceTile({
  face,
  sdkRoot,
  jpegDataUrl,
  mode,
}: {
  face: ZoomFaceTileModel;
  sdkRoot: HTMLElement | null;
  jpegDataUrl?: string;
  mode: "blit" | "jpeg";
}) {
  const canvasRef = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    if (mode !== "blit") return;
    const canvas = canvasRef.current;
    if (!canvas) return;
    canvas.width = FACE_JPEG_W;
    canvas.height = FACE_JPEG_H;
    const handle = startFaceBlit(
      sdkRoot,
      face.displayName,
      canvas,
      face.userId
    );
    return () => handle.stop();
  }, [face.displayName, face.userId, mode, sdkRoot]);

  return (
    <div
      className="zoom-face-tile"
      style={{
        width: ZOOM_FACES_TILE_WIDTH,
        height: ZOOM_FACES_TILE_HEIGHT,
      }}
    >
      {mode === "jpeg" && jpegDataUrl ? (
        // eslint-disable-next-line @next/next/no-img-element
        <img
          src={jpegDataUrl}
          alt=""
          className="zoom-face-tile__canvas"
          draggable={false}
        />
      ) : (
        <canvas
          ref={canvasRef}
          className="zoom-face-tile__canvas"
          aria-hidden
        />
      )}
      <span className="zoom-face-tile__name" title={face.displayName}>
        {face.displayName}
      </span>
    </div>
  );
}

/**
 * Custom landscape face stack + offscreen Meeting SDK gallery (publisher only).
 * SDK engine is portaled to document.body so column `contain` cannot trap it
 * into a visible float panel (blank Sanjay tile / shield chrome).
 */
export function ZoomMirrorFacesFrame() {
  const { joined, expanded, faces, faceJpegs, rootRef, role } = useZoomMirror();
  const show = joined && expanded;
  const [sdkEl, setSdkEl] = useState<HTMLElement | null>(null);
  const [portalReady, setPortalReady] = useState(false);

  useEffect(() => {
    setPortalReady(true);
  }, []);

  const setRoot = useCallback(
    (node: HTMLDivElement | null) => {
      (rootRef as MutableRefObject<HTMLDivElement | null>).current = node;
      setSdkEl(node);
    },
    [rootRef]
  );

  const stackH = stackHeightForTiles(faces.length);
  const tileMode = role === "publisher" ? "blit" : "jpeg";

  const sdkEngine =
    portalReady && typeof document !== "undefined"
      ? createPortal(
          <div
            className="zoom-faces-sdk-engine"
            aria-hidden
            style={{
              width: ZOOM_SDK_TILE_WIDTH,
              height: Math.max(
                ZOOM_SDK_TILE_HEIGHT,
                ZOOM_SDK_TILE_HEIGHT * Math.max(faces.length, 1)
              ),
            }}
          >
            <div
              ref={setRoot}
              id="zoom-meeting-sdk-root"
              className="zoom-faces-sdk-root"
            />
          </div>,
          document.body
        )
      : null;

  return (
    <aside
      className="zoom-faces-column order-last lg:order-first shrink-0 overflow-hidden flex flex-col items-stretch self-start"
      data-expanded={show ? "true" : "false"}
      data-video-on={faces.length}
      data-role={role}
      aria-label="Table faces"
      aria-hidden={!show}
      style={
        show
          ? {
              width: ZOOM_FACES_TILE_WIDTH,
              minHeight:
                faces.length > 0 ? stackH : ZOOM_FACES_PHONE_STRIP_HEIGHT,
            }
          : undefined
      }
    >
      {sdkEngine}

      {show ? (
        faces.length > 0 ? (
          <div
            className="zoom-faces-stack"
            style={{
              width: ZOOM_FACES_TILE_WIDTH,
              gap: ZOOM_FACES_TILE_GAP,
            }}
          >
            {faces.map((face) => (
              <ZoomFaceTile
                key={face.userId}
                face={face}
                sdkRoot={sdkEl}
                jpegDataUrl={faceJpegs[face.userId]}
                mode={tileMode}
              />
            ))}
          </div>
        ) : (
          <p className="text-[10px] text-slate-500 text-center px-1 mt-1 leading-tight">
            {role === "viewer"
              ? "Waiting for shared faces…"
              : "Waiting for cameras…"}
          </p>
        )
      ) : null}
    </aside>
  );
}

/**
 * Back-compat wrapper: toolbar + faces stacked.
 * Table page uses Provider + Toolbar + FacesFrame in the sidebar instead.
 */
export function ZoomMirrorStrip({
  tournamentId,
  seats,
  socket,
  onSpeakingUserIds,
}: {
  tournamentId: string;
  seats: SeatLike[];
  socket?: Socket | null;
  onSpeakingUserIds: (userIds: string[]) => void;
}) {
  return (
    <ZoomMirrorProvider
      tournamentId={tournamentId}
      seats={seats}
      socket={socket ?? null}
      onSpeakingUserIds={onSpeakingUserIds}
    >
      <ZoomMirrorToolbar />
      <ZoomMirrorFacesFrame />
    </ZoomMirrorProvider>
  );
}
