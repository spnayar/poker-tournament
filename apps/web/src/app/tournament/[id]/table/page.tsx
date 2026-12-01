"use client";

import { useSession } from "next-auth/react";
import { useRouter, useParams } from "next/navigation";
import { useEffect, useState, useRef, useCallback, useLayoutEffect } from "react";
import { io, Socket } from "socket.io-client";
import { PokerTable } from "@/components/table/PokerTable";
import { ActionPanel } from "@/components/table/ActionPanel";
import { ActionLogPanel } from "@/components/table/ActionLogPanel";
import { HandResultOverlay, HandWinnerChipBurst } from "@/components/table/HandResultOverlay";
import { POST_REVEAL_PAUSE_MS } from "@/components/table/tableAnimation";
import { GameEndSidebar } from "@/components/table/GameEndSidebar";
import { BlindTimerBar } from "@/components/table/BlindTimerBar";
import { BlindsUpToast } from "@/components/table/BlindsUpToast";
import { ActionTimerControls } from "@/components/table/ActionTimerControls";
import { ActionTimerNudge } from "@/components/table/ActionTimerNudge";
import { DealNextHandBar } from "@/components/table/DealNextHandBar";
import { ShowCardsControl } from "@/components/table/ShowCardsControl";
import { DashboardLink } from "@/components/table/DashboardLink";
import { HostMenu } from "@/components/table/HostMenu";
import { ChopDialog } from "@/components/table/ChopDialog";
import {
  ActionReadoutOverlay,
  type ActionReadout,
} from "@/components/table/ActionReadoutOverlay";
import { isPlayerActionReadout } from "@/components/table/actionReadout";
import {
  TableSettingsGearButton,
  TableSettingsModal,
} from "@/components/table/TableSettingsModal";
import {
  ZoomMirrorProvider,
  ZoomMirrorToolbar,
  ZoomMirrorFacesFrame,
} from "@/components/table/ZoomMirrorStrip";
import { useSoundPreference } from "@/hooks/useSoundPreference";
import {
  playHandEndCheer,
  playNewHandSounds,
  unlockTableSounds,
} from "@/lib/sounds";
import {
  getTableFontScale,
  setTableFontScale,
  TABLE_FONT_SCALE_VALUES,
  type TableFontScale,
} from "@/lib/tableUiPreferences";
import {
  getTurnAlertId,
  playTurnAlert,
  setTurnAlertId,
  type TurnAlertId,
} from "@/lib/turnAlertSounds";
import { LEDGER_DISCLAIMER } from "@/lib/utils";
import {
  canDealNextHand,
  isAwaitingNextHand,
  isViewerNextDealer,
  shouldShowDealNextBar,
} from "@/lib/dealNextHand";
import {
  shouldApplyTableState,
  shouldClearHandResultOnTableState,
} from "@/lib/tableStateSync";
import { tableHeroAlignOffsets } from "@/lib/tableHeroAlign";
import {
  ServerEvents,
  ClientEvents,
  type TableState,
  type LegalActions,
  type HandResult,
  type GameFinished,
  type GameStarted,
  type ActionLogEntry,
  type ShownHand,
  type BlindTimerState,
  type BlindsUp,
  awayDisplayNames,
  formatActorWaitingLabel,
  formatAwayBanner,
} from "@poker/protocol";

const GAME_SERVER_WS =
  process.env.NEXT_PUBLIC_GAME_SERVER_WS ?? "http://localhost:3001";

function handStorageKey(tournamentId: string): string {
  return `poker-hand-${tournamentId}`;
}

const MAX_ACTION_LOG_ENTRIES = 400;

function mergeActionLog(
  previous: ActionLogEntry[],
  incoming: ActionLogEntry[]
): ActionLogEntry[] {
  const byId = new Map(previous.map((e) => [e.id, e]));
  for (const entry of incoming) {
    byId.set(entry.id, entry);
  }
  const merged = [...byId.values()].sort((a, b) => a.id - b.id);
  if (merged.length > MAX_ACTION_LOG_ENTRIES) {
    return merged.slice(merged.length - MAX_ACTION_LOG_ENTRIES);
  }
  return merged;
}

export default function TablePage() {
  const { data: session, status } = useSession();
  const router = useRouter();
  const params = useParams();
  const tournamentId = params.id as string;
  const gameToken = session?.user?.gameToken;

  const socketRef = useRef<Socket | null>(null);
  /** Live socket for Zoom faces shared-join relay (publisher → viewers). */
  const [gameSocket, setGameSocket] = useState<Socket | null>(null);
  const handNumberRef = useRef(0);
  const gameFinishedRef = useRef(false);
  const viewerSeatIdRef = useRef<number | null>(null);
  const tableStateRef = useRef<TableState | null>(null);
  const actionLogRef = useRef<ActionLogEntry[]>([]);
  const syncSeqRef = useRef(0);
  const footerRef = useRef<HTMLDivElement>(null);
  const footerContentRef = useRef<HTMLDivElement>(null);
  const tableAlignRef = useRef<HTMLDivElement>(null);
  const [tableState, setTableState] = useState<TableState | null>(null);
  const [actionLog, setActionLog] = useState<ActionLogEntry[]>([]);
  const [myCards, setMyCards] = useState<string[]>([]);
  const [legalActions, setLegalActions] = useState<LegalActions | null>(null);
  const [shownCards, setShownCards] = useState<ShownHand[]>([]);
  const [handResult, setHandResult] = useState<HandResult | null>(null);
  const [showHandResult, setShowHandResult] = useState(false);
  const [boardRevealing, setBoardRevealing] = useState(false);
  const [visibleBoard, setVisibleBoard] = useState<(string | undefined)[]>([]);
  const [footerH, setFooterH] = useState(0);
  const [gameFinished, setGameFinished] = useState<GameFinished | null>(null);
  const [connected, setConnected] = useState(false);
  const [actionPending, setActionPending] = useState(false);
  const [dealNextPending, setDealNextPending] = useState(false);
  const [showCardsPending, setShowCardsPending] = useState(false);
  const [hostActionLoading, setHostActionLoading] = useState(false);
  const [chopOpen, setChopOpen] = useState(false);
  const [chopSubmitting, setChopSubmitting] = useState(false);
  const [chopError, setChopError] = useState("");
  const chopOpenRef = useRef(false);
  chopOpenRef.current = chopOpen;
  const [blindTimer, setBlindTimer] = useState<
    (BlindTimerState & { hostUserId?: string }) | null
  >(null);
  const [blindsUpEvent, setBlindsUpEvent] = useState<BlindsUp | null>(null);
  const [timerActionLoading, setTimerActionLoading] = useState(false);
  const [animateDeal, setAnimateDeal] = useState(true);
  const [viewerSeatId, setViewerSeatId] = useState<number | null>(null);
  const { enabled: soundEnabled, toggle: toggleSound } = useSoundPreference();
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [fontScale, setFontScaleState] = useState<TableFontScale>("lg");
  const [turnAlert, setTurnAlertState] = useState<TurnAlertId>("ding");
  const [actionReadout, setActionReadout] = useState<ActionReadout | null>(
    null
  );
  const lastReadoutActionIdRef = useRef<number | null>(null);
  const lastTurnAlertSeatRef = useRef<number | null>(null);

  useEffect(() => {
    setFontScaleState(getTableFontScale());
    setTurnAlertState(getTurnAlertId());
  }, []);
  const cheeredHandRef = useRef<number | null>(null);
  const [speakingUserIds, setSpeakingUserIds] = useState<string[]>([]);
  const [zoomJoinUrl, setZoomJoinUrl] = useState<string | null>(null);
  const [zoomMeetingNumber, setZoomMeetingNumber] = useState<string | null>(
    null
  );
  const [hostUserId, setHostUserId] = useState<string | null>(null);

  useEffect(() => {
    if (typeof window === "undefined") return;
    const stored = sessionStorage.getItem(handStorageKey(tournamentId));
    handNumberRef.current = stored ? parseInt(stored, 10) : 0;
    actionLogRef.current = [];
    setActionLog([]);
    cheeredHandRef.current = null;
  }, [tournamentId]);

  useEffect(() => {
    if (status !== "authenticated") return;
    let cancelled = false;
    void (async () => {
      try {
        const [zoomRes, tournamentRes] = await Promise.all([
          fetch(`/api/tournaments/${tournamentId}/zoom`),
          fetch(`/api/tournaments/${tournamentId}`),
        ]);
        if (cancelled) return;
        if (zoomRes.ok) {
          const data = await zoomRes.json();
          if (cancelled) return;
          const url =
            typeof data?.zoom?.zoomJoinUrl === "string"
              ? data.zoom.zoomJoinUrl
              : null;
          setZoomJoinUrl(url);
          setZoomMeetingNumber(
            typeof data?.zoom?.zoomMeetingNumber === "string"
              ? data.zoom.zoomMeetingNumber
              : null
          );
        }
        if (tournamentRes.ok) {
          const data = await tournamentRes.json();
          if (cancelled) return;
          if (typeof data?.tournament?.hostUserId === "string") {
            setHostUserId(data.tournament.hostUserId);
          }
        }
      } catch {
        // Zoom banner / host hint are optional; table still works without them.
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [status, tournamentId]);

  useEffect(() => {
    if (!handResult) {
      setShowHandResult(false);
      return;
    }
    if (boardRevealing) {
      setShowHandResult(false);
      return;
    }
    const t = setTimeout(() => setShowHandResult(true), POST_REVEAL_PAUSE_MS);
    return () => clearTimeout(t);
  }, [handResult, boardRevealing]);

  useEffect(() => {
    if (!showHandResult || !handResult) return;
    const handKey = handResult.handNumber ?? handNumberRef.current;
    if (cheeredHandRef.current === handKey) return;
    cheeredHandRef.current = handKey;
    playHandEndCheer();
  }, [showHandResult, handResult]);

  // Readable nonblocking action overlay from the latest player action log line.
  useEffect(() => {
    if (actionLog.length === 0) return;
    const latest = actionLog[actionLog.length - 1]!;
    if (lastReadoutActionIdRef.current === latest.id) return;
    if (!isPlayerActionReadout(latest.action)) return;
    lastReadoutActionIdRef.current = latest.id;
    const name =
      latest.displayName ||
      tableState?.seats.find((s) => s.seatId === latest.seatId)?.displayName ||
      "Player";
    setActionReadout({
      id: `action-${latest.id}`,
      displayName: name,
      action: latest.action,
    });
  }, [actionLog, tableState?.seats]);

  // Subtle your-turn alert when action lands on the viewer.
  useEffect(() => {
    const actor = tableState?.currentActorSeat ?? null;
    const myId = viewerSeatId;
    if (actor == null || myId == null || actor !== myId) {
      if (actor !== lastTurnAlertSeatRef.current) {
        lastTurnAlertSeatRef.current = actor;
      }
      return;
    }
    if (lastTurnAlertSeatRef.current === actor) return;
    lastTurnAlertSeatRef.current = actor;
    playTurnAlert(turnAlert);
  }, [tableState?.currentActorSeat, viewerSeatId, turnAlert]);

  const handleBoardRevealChange = useCallback((revealing: boolean) => {
    setBoardRevealing(revealing);
  }, []);

  const handleVisibleBoardChange = useCallback(
    (next: (string | undefined)[]) => {
      setVisibleBoard(next);
    },
    []
  );

  useLayoutEffect(() => {
    const el = footerRef.current;
    if (!el) {
      setFooterH(0);
      return;
    }
    const update = () => setFooterH(el.getBoundingClientRect().height);
    update();
    const ro = new ResizeObserver(update);
    ro.observe(el);
    return () => ro.disconnect();
  }, [
    tableState?.phase,
    tableState?.currentActorSeat,
    legalActions,
    handResult,
    boardRevealing,
  ]);

  // Align Deal (and toast) under the felt/hero column — not viewport center,
  // which drifts right when the Action Log sits beside the table.
  useLayoutEffect(() => {
    const table = tableAlignRef.current;
    const content = footerContentRef.current;
    const footer = footerRef.current;
    if (!table || !content) return;

    const sync = () => {
      const t = table.getBoundingClientRect();
      const c = content.getBoundingClientRect();
      const padLeft = parseFloat(getComputedStyle(content).paddingLeft) || 0;
      const padRight = parseFloat(getComputedStyle(content).paddingRight) || 0;
      const { left, width, centerX } = tableHeroAlignOffsets({
        tableLeft: t.left,
        tableWidth: t.width,
        contentLeft: c.left,
        contentWidth: c.width,
        padLeft,
        padRight,
      });
      content.style.setProperty("--table-align-left", `${left}px`);
      content.style.setProperty("--table-align-width", `${width}px`);
      // Toast is position:fixed — viewport X of the felt center.
      const center = `${centerX}px`;
      content.style.setProperty("--table-center-x", center);
      footer?.style.setProperty("--table-center-x", center);
    };

    sync();
    const ro = new ResizeObserver(sync);
    ro.observe(table);
    ro.observe(content);
    window.addEventListener("resize", sync);
    return () => {
      ro.disconnect();
      window.removeEventListener("resize", sync);
    };
  }, [
    tableState?.phase,
    tableState?.currentActorSeat,
    legalActions,
    handResult,
    boardRevealing,
    footerH,
  ]);

  useEffect(() => {
    if (status === "unauthenticated") router.push("/login");
  }, [status, router]);

  const joinTournament = useCallback(
    (socket: Socket) => {
      socket.emit(ClientEvents.JOIN_TOURNAMENT, tournamentId);
    },
    [tournamentId]
  );

  const watchTournament = useCallback(
    (socket: Socket) => {
      socket.emit(ClientEvents.WATCH_TOURNAMENT, tournamentId);
    },
    [tournamentId]
  );

  const syncTournamentConnection = useCallback(
    (socket: Socket) => {
      if (gameFinishedRef.current) {
        watchTournament(socket);
      } else {
        joinTournament(socket);
      }
    },
    [joinTournament, watchTournament]
  );

  useEffect(() => {
    gameFinishedRef.current = gameFinished !== null;
  }, [gameFinished]);

  useEffect(() => {
    if (status !== "authenticated" || !gameToken) return;

    const handleTableState = (state: TableState) => {
      const decision = shouldApplyTableState({
        incomingSyncSeq: state.syncSeq,
        localSyncSeq: syncSeqRef.current,
        incomingHandNumber: state.handNumber,
        localHandNumber: handNumberRef.current,
      });
      if (!decision.apply) return;
      syncSeqRef.current = decision.nextLocalSyncSeq;

      const previousHand = handNumberRef.current;
      const handAdvanced = state.handNumber > previousHand;
      const isActivePhase =
        state.phase !== "hand-complete" &&
        state.phase !== "showdown" &&
        state.phase !== "waiting";
      // Mid-join: storage empty / 0 but table already past hand 1 — don't re-animate.
      const joinedMidHand = previousHand === 0 && state.handNumber > 1;
      const isNewHand = handAdvanced && isActivePhase && !joinedMidHand;

      // Always drop showdown/deal latch when the table leaves that hand —
      // do not require isNewHand animation gates (joinedMidHand / phase).
      if (
        shouldClearHandResultOnTableState({
          handAdvanced,
          phase: state.phase,
          currentActorSeat: state.currentActorSeat,
        })
      ) {
        setHandResult(null);
        setShowHandResult(false);
      }

      if (isNewHand) {
        setShownCards([]);
        setMyCards([]);
        setAnimateDeal(true);
        setDealNextPending(false);
        setShowCardsPending(false);
        cheeredHandRef.current = null;
        const activePlayers = state.seats.filter(
          (s) =>
            s.userId &&
            !s.eliminated &&
            !s.folded &&
            (s.chipCount > 0 || s.allIn)
        ).length;
        playNewHandSounds(Math.max(activePlayers, 2));
      } else if (handAdvanced && joinedMidHand) {
        setShownCards([]);
        setMyCards([]);
        setDealNextPending(false);
        setShowCardsPending(false);
        setAnimateDeal(false);
      } else if (state.handNumber === previousHand && previousHand > 0) {
        setAnimateDeal(false);
      }

      if (state.phase === "waiting" && state.handNumber === 0) {
        actionLogRef.current = [];
      } else {
        actionLogRef.current = mergeActionLog(
          actionLogRef.current,
          state.actionLog
        );
      }
      setActionLog(actionLogRef.current);

      handNumberRef.current = state.handNumber;
      if (typeof window !== "undefined") {
        sessionStorage.setItem(
          handStorageKey(tournamentId),
          String(state.handNumber)
        );
      }

      tableStateRef.current = state;
      const mySeatInState = state.seats.find(
        (s) => s.userId === session?.user?.id
      );
      if (mySeatInState) {
        viewerSeatIdRef.current = mySeatInState.seatId;
        setViewerSeatId(mySeatInState.seatId);
      }
      if (
        !mySeatInState ||
        mySeatInState.skipped ||
        mySeatInState.seatId !== state.currentActorSeat
      ) {
        setLegalActions(null);
      }
      setTableState(state);
      setActionPending(false);
    };

    const handlePlayerCards = (cards: string[]) => {
      setMyCards(cards);
    };

    const handleActionRequired = (legal: LegalActions) => {
      setLegalActions(legal);
      setActionPending(false);
      // Server only emits ACTION_REQUIRED in betting phases. Clear showdown
      // latch so a missed TABLE_STATE cannot block sendAction forever.
      setHandResult(null);
      setShowHandResult(false);
    };

    const handleHandResult = (result: HandResult) => {
      const state = tableStateRef.current;
      if (
        state &&
        state.phase !== "hand-complete" &&
        state.phase !== "showdown" &&
        state.currentActorSeat !== null
      ) {
        return;
      }
      if (
        result.handNumber !== undefined &&
        handNumberRef.current > 0 &&
        result.handNumber !== handNumberRef.current
      ) {
        return;
      }
      setHandResult(result);
      setShownCards(result.shownCards);
      setShowCardsPending(false);
      // Muck / optional show updates reuse HAND_RESULT — keep overlay up.
      const viewerSeatId = viewerSeatIdRef.current;
      if (viewerSeatId !== null) {
        const mine = result.shownCards.find((s) => s.seatId === viewerSeatId);
        if (mine && mine.holeCards.length > 0) {
          setMyCards(mine.holeCards);
        }
      }
      setLegalActions(null);
      setActionPending(false);
    };

    const handleCardsShown = (shown: ShownHand) => {
      setShownCards((prev) => {
        const without = prev.filter((s) => s.seatId !== shown.seatId);
        return [...without, shown];
      });
      setShowCardsPending(false);
      const viewerSeatId = viewerSeatIdRef.current;
      if (viewerSeatId !== null && shown.seatId === viewerSeatId) {
        setMyCards(shown.holeCards);
      }
      setHandResult((prev) => {
        if (!prev) return prev;
        return {
          ...prev,
          shownCards: [
            ...prev.shownCards.filter((s) => s.seatId !== shown.seatId),
            shown,
          ],
        };
      });
    };

    const handleBlindTimer = (
      payload: BlindTimerState & { hostUserId?: string }
    ) => {
      setBlindTimer(payload);
    };

    const handleBlindsUp = (payload: BlindsUp) => {
      setBlindsUpEvent({ ...payload });
    };

    const handleGameStarted = (_payload: GameStarted) => {
      gameFinishedRef.current = false;
      setGameFinished(null);
      setHandResult(null);
      setShowHandResult(false);
      setShownCards([]);
      setMyCards([]);
      setDealNextPending(false);
      setShowCardsPending(false);
      handNumberRef.current = 0;
      actionLogRef.current = [];
      setActionLog([]);
      syncSeqRef.current = 0;
      joinTournament(socket!);
    };

    const handleGameFinished = (result: GameFinished) => {
      gameFinishedRef.current = true;
      setGameFinished(result);
      setLegalActions(null);
      setActionPending(false);
      setDealNextPending(false);
      socketRef.current?.emit(ClientEvents.WATCH_TOURNAMENT, tournamentId);
    };

    const handleTournamentFinished = () => {
      router.push(`/tournament/${tournamentId}/results`);
    };

    const handleError = (err: { message?: string }) => {
      const message = typeof err?.message === "string" ? err.message : "";
      if (message.includes("No game in progress")) {
        watchTournament(socket!);
        // Between tournaments / after a chop, restore results so reload
        // is not stuck on "Loading table…".
        if (!gameFinishedRef.current) {
          void (async () => {
            try {
              const res = await fetch(`/api/tournaments/${tournamentId}`);
              if (!res.ok) return;
              const data = await res.json();
              if (data?.tournament?.status === "FINISHED") {
                router.push(`/tournament/${tournamentId}/results`);
                return;
              }
              const finished = (data?.tournament?.games ?? []).find(
                (g: { status: string }) => g.status === "FINISHED"
              );
              if (!finished || !Array.isArray(finished.results)) return;
              const buyInCents =
                typeof data.tournament?.buyInCents === "number"
                  ? data.tournament.buyInCents
                  : 0;
              setGameFinished({
                gameId: finished.id,
                gameNumber: finished.gameNumber,
                buyInCents,
                hostUserId: data.tournament?.hostUserId ?? "",
                finishOrder: finished.results.map(
                  (r: {
                    userId: string;
                    finishPosition: number;
                    payoutCents: number;
                    user?: {
                      displayName?: string;
                      avatarUrl?: string | null;
                    };
                  }) => ({
                    userId: r.userId,
                    position: r.finishPosition,
                    payoutCents: r.payoutCents,
                    displayName: r.user?.displayName ?? "Player",
                    avatarUrl: r.user?.avatarUrl ?? null,
                  })
                ),
                prizePoolCents: finished.prizePoolCents ?? 0,
                chopped: Boolean(finished.chopped),
              });
            } catch {
              // Keep watching; host may start another tournament.
            }
          })();
        }
        return;
      }
      console.error("Game error:", message || err);
      setActionPending(false);
      setDealNextPending(false);
      setShowCardsPending(false);
      setChopSubmitting(false);
      if (chopOpenRef.current) setChopError(message || "Something went wrong");
      if (message.includes("deleted")) {
        router.push("/dashboard");
      }
    };

    let socket = socketRef.current;
    if (!socket) {
      socket = io(GAME_SERVER_WS, {
        auth: { token: gameToken },
        reconnection: true,
        reconnectionAttempts: 10,
        reconnectionDelay: 1000,
      });
      socketRef.current = socket;
    }
    setGameSocket(socket);

    const onConnect = () => {
      // Game-server recycle resets room syncSeq; rebase so JOIN/resync apply.
      syncSeqRef.current = 0;
      setConnected(true);
      syncTournamentConnection(socket!);
    };

    const onDisconnect = () => {
      setConnected(false);
    };

    socket.on("connect", onConnect);
    socket.on("disconnect", onDisconnect);
    socket.on(ServerEvents.TABLE_STATE, handleTableState);
    socket.on(ServerEvents.PLAYER_CARDS, handlePlayerCards);
    socket.on(ServerEvents.ACTION_REQUIRED, handleActionRequired);
    socket.on(ServerEvents.HAND_RESULT, handleHandResult);
    socket.on(ServerEvents.CARDS_SHOWN, handleCardsShown);
    socket.on(ServerEvents.GAME_FINISHED, handleGameFinished);
    socket.on(ServerEvents.GAME_STARTED, handleGameStarted);
    socket.on(ServerEvents.BLIND_TIMER, handleBlindTimer);
    socket.on(ServerEvents.BLINDS_UP, handleBlindsUp);
    socket.on(ServerEvents.TOURNAMENT_FINISHED, handleTournamentFinished);
    socket.on(ServerEvents.ERROR, handleError);

    if (socket.connected) {
      onConnect();
    }

    return () => {
      socket.off("connect", onConnect);
      socket.off("disconnect", onDisconnect);
      socket.off(ServerEvents.TABLE_STATE, handleTableState);
      socket.off(ServerEvents.PLAYER_CARDS, handlePlayerCards);
      socket.off(ServerEvents.ACTION_REQUIRED, handleActionRequired);
      socket.off(ServerEvents.HAND_RESULT, handleHandResult);
      socket.off(ServerEvents.CARDS_SHOWN, handleCardsShown);
      socket.off(ServerEvents.GAME_FINISHED, handleGameFinished);
      socket.off(ServerEvents.GAME_STARTED, handleGameStarted);
      socket.off(ServerEvents.BLIND_TIMER, handleBlindTimer);
      socket.off(ServerEvents.BLINDS_UP, handleBlindsUp);
      socket.off(ServerEvents.TOURNAMENT_FINISHED, handleTournamentFinished);
      socket.off(ServerEvents.ERROR, handleError);
    };
  }, [status, tournamentId, gameToken, router, syncTournamentConnection, watchTournament]);

  useEffect(() => {
    return () => {
      socketRef.current?.disconnect();
      socketRef.current = null;
    };
  }, [tournamentId]);

  function sendAction(action: unknown) {
    if (!socketRef.current || actionPending || gameFinished) return;
    // legalActions means the server says it is our turn — do not let a
    // latched showdown overlay block the bet/fold emit.
    if (handResult && !legalActions) return;
    setActionPending(true);
    setLegalActions(null);
    setHandResult(null);
    setShowHandResult(false);
    socketRef.current.emit(ClientEvents.ACTION, action);
  }

  function readySeating() {
    if (!socketRef.current || hostActionLoading || gameFinished) return;
    setHostActionLoading(true);
    socketRef.current.emit(ClientEvents.READY_SEATING);
    window.setTimeout(() => setHostActionLoading(false), 800);
  }

  function dealNextHand() {
    if (!socketRef.current || dealNextPending || gameFinished) return;
    setDealNextPending(true);
    socketRef.current.emit(ClientEvents.START_NEXT_HAND);
  }

  function showFoldWinCards() {
    if (!socketRef.current || showCardsPending || gameFinished) return;
    setShowCardsPending(true);
    socketRef.current.emit(ClientEvents.SHOW_CARDS);
  }

  function muckShowdownCards() {
    if (!socketRef.current || showCardsPending || gameFinished) return;
    setShowCardsPending(true);
    socketRef.current.emit(ClientEvents.MUCK_CARDS);
  }

  function pauseBlindTimer() {
    if (!socketRef.current || timerActionLoading) return;
    setTimerActionLoading(true);
    socketRef.current.emit(ClientEvents.PAUSE_BLIND_TIMER);
    setTimeout(() => setTimerActionLoading(false), 300);
  }

  function resumeBlindTimer() {
    if (!socketRef.current || timerActionLoading) return;
    setTimerActionLoading(true);
    socketRef.current.emit(ClientEvents.RESUME_BLIND_TIMER);
    setTimeout(() => setTimerActionLoading(false), 300);
  }

  function advanceBlindToLevel(targetLevelIndex: number) {
    if (!socketRef.current || timerActionLoading) return;
    setTimerActionLoading(true);
    socketRef.current.emit(ClientEvents.ADVANCE_BLIND_LEVEL, {
      targetLevelIndex,
    });
    setTimeout(() => setTimerActionLoading(false), 300);
  }

  function pauseActionTimer() {
    if (!socketRef.current || timerActionLoading) return;
    setTimerActionLoading(true);
    socketRef.current.emit(ClientEvents.PAUSE_ACTION_TIMER);
    setTimeout(() => setTimerActionLoading(false), 300);
  }

  function resumeActionTimer() {
    if (!socketRef.current || timerActionLoading) return;
    setTimerActionLoading(true);
    socketRef.current.emit(ClientEvents.RESUME_ACTION_TIMER);
    setTimeout(() => setTimerActionLoading(false), 300);
  }

  function resetActionTimer() {
    if (!socketRef.current || timerActionLoading) return;
    setTimerActionLoading(true);
    socketRef.current.emit(ClientEvents.RESET_ACTION_TIMER);
    setTimeout(() => setTimerActionLoading(false), 300);
  }

  function disableActionTimer() {
    if (!socketRef.current || timerActionLoading) return;
    setTimerActionLoading(true);
    socketRef.current.emit(ClientEvents.DISABLE_ACTION_TIMER);
    setTimeout(() => setTimerActionLoading(false), 300);
  }

  function skipPlayer(seatId: number) {
    socketRef.current?.emit(ClientEvents.SKIP_PLAYER, { seatId });
  }

  function unskipPlayer(seatId: number) {
    socketRef.current?.emit(ClientEvents.UNSKIP_PLAYER, { seatId });
  }

  async function playAnotherGame() {
    setHostActionLoading(true);
    // Open only — Randomize seats & dealer starts this tourney (new shuffle).
    const res = await fetch(`/api/tournaments/${tournamentId}`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action: "open" }),
    });
    if (res.ok) {
      // GAME_STARTED broadcast will resync all players at the table.
    }
    setHostActionLoading(false);
  }

  async function closePokerNight() {
    setHostActionLoading(true);
    const res = await fetch(`/api/tournaments/${tournamentId}`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action: "close" }),
    });
    if (res.ok) {
      const data = await res.json().catch(() => ({}));
      const preview =
        typeof data?.recap?.previewHtml === "string"
          ? data.recap.previewHtml
          : null;
      if (preview) {
        const { storeRecapPreviewHtml } = await import("@/lib/recapPreview");
        storeRecapPreviewHtml(tournamentId, preview);
      }
      router.push(`/tournament/${tournamentId}/results`);
    }
    setHostActionLoading(false);
  }

  // After a tournament ends the live room is gone; still show results on reload.
  if (gameFinished && !tableState) {
    const isHostOnly =
      session?.user?.id === gameFinished.hostUserId;
    return (
      <div className="min-h-screen flex flex-col">
        <div className="p-4">
          <DashboardLink />
        </div>
        <div className="flex-1 flex items-start justify-center p-4">
          <GameEndSidebar
            tournamentId={tournamentId}
            result={gameFinished}
            isHost={isHostOnly}
            actionLoading={hostActionLoading}
            onPlayAnother={playAnotherGame}
            onCloseNight={closePokerNight}
          />
        </div>
      </div>
    );
  }

  if (!tableState) {
    return (
      <div className="min-h-screen flex flex-col">
        <div className="p-4">
          <DashboardLink />
        </div>
        <div className="flex-1 flex flex-col items-center justify-center gap-4">
          <p className="text-slate-400">
            {connected ? "Loading table..." : "Connecting to game server..."}
          </p>
        </div>
      </div>
    );
  }

  const mySeat = tableState.seats.find((s) => s.userId === session?.user?.id);
  const isHost =
    session?.user?.id ===
    (gameFinished?.hostUserId ??
      blindTimer?.hostUserId ??
      hostUserId ??
      undefined);
  // Phase may reach hand-complete during an all-in runout — wait for board reveal.
  const handCompletePhase =
    tableState.phase === "hand-complete" && !gameFinished;
  const seatingReady = tableState.seatingReady === true;
  const seatedWithChips = tableState.seats.filter(
    (seat) => seat.userId && seat.chipCount > 0
  ).length;
  const awaitingFirstDeal =
    !gameFinished &&
    tableState.phase === "waiting" &&
    tableState.handNumber === 0 &&
    seatingReady;
  const awaitingHostReady =
    !gameFinished &&
    tableState.phase === "waiting" &&
    tableState.handNumber === 0 &&
    !seatingReady;
  // Do not require handResult — reconnect/away sync can miss or clear it.
  const awaitingNextHand = isAwaitingNextHand({
    phase: tableState.phase,
    gameFinished: Boolean(gameFinished),
    boardRevealing,
  });
  const nextDealerSeat = tableState.nextDealerSeat ?? null;
  const nextDealer = tableState.seats.find(
    (s) => s.seatId === nextDealerSeat
  );
  const nextDealerSkipped = nextDealer?.skipped === true;
  const nextDealerAway = nextDealer?.away === true;
  const nextDealerUnavailable = nextDealerSkipped || nextDealerAway;
  const canDealNext = canDealNextHand({
    awaitingNextHand,
    awaitingFirstDeal,
    mySeatId: mySeat?.seatId,
    nextDealerSeat,
    isHost: Boolean(isHost),
    nextDealerUnavailable,
  });
  const viewerIsNextDealer = isViewerNextDealer({
    mySeatId: mySeat?.seatId,
    nextDealerSeat,
  });
  const showDealBar = shouldShowDealNextBar({
    awaitingNextHand,
    awaitingFirstDeal,
    nextDealerSeat,
    isHost: Boolean(isHost),
  });
  const canShowFoldWinCards =
    awaitingNextHand &&
    mySeat !== undefined &&
    Boolean(
      handResult?.winners.some(
        (w) => w.wonByFold === true && w.seatId === mySeat.seatId
      )
    ) &&
    !shownCards.some((s) => s.seatId === mySeat.seatId);
  const canShowOrMuck =
    awaitingNextHand &&
    mySeat !== undefined &&
    Boolean(handResult?.canShowOrMuckSeatIds?.includes(mySeat.seatId)) &&
    !shownCards.some((s) => s.seatId === mySeat.seatId) &&
    !handResult?.muckedSeatIds?.includes(mySeat.seatId);
  const showRevealControls = canShowFoldWinCards || canShowOrMuck;
  const isBetting =
    !gameFinished &&
    !handCompletePhase &&
    tableState.phase !== "showdown" &&
    tableState.phase !== "waiting";
  const actorSeat = tableState.seats.find(
    (s) => s.seatId === tableState.currentActorSeat
  );
  const actorName = actorSeat?.displayName ?? null;
  const awayBanner = formatAwayBanner(awayDisplayNames(tableState.seats));
  const waitingLabel = formatActorWaitingLabel({
    isViewerActor: Boolean(
      mySeat && mySeat.seatId === tableState.currentActorSeat
    ),
    actorName,
    actorAway: actorSeat?.away === true,
    actorSkipped: actorSeat?.skipped === true,
  });
  // Pre-start: never show Away / I'm back — first sit is present.
  const iAmSatOut =
    Boolean(mySeat?.skipped) && !gameFinished && !awaitingHostReady;
  // Deal CTA lives on the felt (with the win banner); footer only for
  // betting / fold-win reveal / host ready / away return.
  const showFooter =
    isBetting ||
    showRevealControls ||
    awaitingHostReady ||
    iAmSatOut;
  const footerPad = showFooter ? Math.max(footerH, 52) + 8 : 0;

  return (
    <ZoomMirrorProvider
      tournamentId={tournamentId}
      seats={tableState.seats}
      socket={gameSocket}
      onSpeakingUserIds={setSpeakingUserIds}
    >
    <div
      className="table-play-shell p-2 sm:p-3 flex flex-col min-h-0"
      style={{
        ...(showFooter ? { paddingBottom: footerPad } : {}),
        ["--table-footer-h" as string]: showFooter
          ? `${Math.max(footerH, 52)}px`
          : "0px",
        ["--table-font-scale" as string]: String(
          TABLE_FONT_SCALE_VALUES[fontScale]
        ),
        fontSize: `calc(1rem * var(--table-font-scale, 1))`,
      }}
      onPointerDownCapture={unlockTableSounds}
    >
      <div className="flex items-center gap-2 mb-1 shrink-0">
        <p className="flex-1 text-center text-amber-400/60 text-[10px] sm:text-xs min-w-0 truncate">
          {LEDGER_DISCLAIMER}
          <span className="text-slate-500">
            {" "}
            {tableState.handNumber > 0
              ? `· Hand #${tableState.handNumber} · `
              : "· "}
            {tableState.smallBlind}/{tableState.bigBlind}
          </span>
          {gameFinished ? (
            <span className="text-amber-400"> · Tournament over</span>
          ) : null}
        </p>
        {isHost && !gameFinished && (
          <HostMenu
            disabledReason={
              tableState.seats.filter((seat) => seat.chipCount > 0).length < 2
                ? "At least two players need chips"
                : tableState.phase !== "waiting" &&
                    tableState.phase !== "hand-complete"
                  ? "Finish this hand first"
                  : null
            }
            onChop={() => {
              setChopError("");
              setChopOpen(true);
            }}
          />
        )}
        <DashboardLink openInNewTab={!gameFinished} />
        <TableSettingsGearButton onClick={() => setSettingsOpen(true)} />
      </div>
      <TableSettingsModal
        open={settingsOpen}
        onClose={() => setSettingsOpen(false)}
        soundEnabled={soundEnabled}
        onToggleSound={toggleSound}
        fontScale={fontScale}
        onFontScaleChange={(scale) => {
          setTableFontScale(scale);
          setFontScaleState(scale);
        }}
        turnAlert={turnAlert}
        onTurnAlertChange={(id) => {
          setTurnAlertId(id);
          setTurnAlertState(id);
        }}
      />
      {/* Controls only — video lives in the sidebar so the table keeps height. */}
      <ZoomMirrorToolbar />
      {tableState && !connected && (
        <p className="text-center text-amber-300 text-xs mb-1 shrink-0">
          Connection lost — reconnecting…
        </p>
      )}

      <div className="flex-1 flex flex-col lg:flex-row gap-2 sm:gap-3 items-stretch justify-center max-w-7xl mx-auto w-full min-h-0 overflow-visible">
        {gameFinished && (
          <GameEndSidebar
            tournamentId={tournamentId}
            result={gameFinished}
            isHost={session?.user?.id === gameFinished.hostUserId}
            actionLoading={hostActionLoading}
            onPlayAnother={playAnotherGame}
            onCloseNight={closePokerNight}
            seatAvatars={tableState?.seats}
          />
        )}

        <div className="flex-1 flex flex-col min-w-0 min-h-0 overflow-visible">
          {blindTimer && !gameFinished && (
            <BlindTimerBar
              timer={blindTimer}
              myUserId={session?.user?.id ?? ""}
              onPause={pauseBlindTimer}
              onResume={resumeBlindTimer}
              onAdvanceToLevel={advanceBlindToLevel}
              actionLoading={timerActionLoading}
            />
          )}
          <BlindsUpToast event={blindsUpEvent} />
          {isHost && !gameFinished && isBetting && (
            <ActionTimerControls
              actionTimerSeconds={tableState.actionTimerSeconds ?? 60}
              actionTimerPaused={tableState.actionTimerPaused === true}
              actionDeadlineAt={tableState.actionDeadlineAt ?? null}
              actionTimerPausedRemainingMs={
                tableState.actionTimerPausedRemainingMs ?? null
              }
              serverNow={tableState.serverNow ?? null}
              onPause={pauseActionTimer}
              onResume={resumeActionTimer}
              onReset={resetActionTimer}
              onDisable={disableActionTimer}
              actionLoading={timerActionLoading}
            />
          )}
          {/* Desktop: [ Faces | Table | Action Log ]. Phone: table → log → faces strip. */}
          <div className="flex-1 flex flex-col lg:flex-row gap-2 sm:gap-3 items-stretch min-h-0 overflow-hidden">
            <ZoomMirrorFacesFrame />

            <div className="order-first lg:order-none flex-[1.4] flex items-center justify-center min-w-0 min-h-0 overflow-visible max-lg:min-h-[52dvh] max-lg:flex-[1.7]">
              <div
                ref={tableAlignRef}
                className="relative w-full h-full max-w-3xl max-h-full pb-5 sm:pb-8 overflow-visible"
              >
                <PokerTable
                  seats={tableState.seats}
                  board={tableState.board}
                  pots={tableState.pots}
                  totalPot={tableState.totalPot}
                  uncalledAmount={tableState.uncalledAmount ?? 0}
                  myUserId={session?.user?.id ?? ""}
                  viewerSeatId={viewerSeatId}
                  myCards={myCards}
                  shownCards={shownCards}
                  dealerSeat={tableState.dealerSeat}
                  currentActorSeat={tableState.currentActorSeat}
                  phase={tableState.phase}
                  animateDeal={animateDeal}
                  onBoardRevealChange={handleBoardRevealChange}
                  onVisibleBoardChange={handleVisibleBoardChange}
                  isHost={Boolean(isHost)}
                  actionDeadlineAt={tableState.actionDeadlineAt ?? null}
                  serverNow={tableState.serverNow ?? null}
                  actionTimerPaused={tableState.actionTimerPaused === true}
                  actionTimerPausedRemainingMs={
                    tableState.actionTimerPausedRemainingMs ?? null
                  }
                  speakingUserIds={speakingUserIds}
                  winningSeatIds={
                    showHandResult && handResult
                      ? [
                          ...new Set(
                            handResult.winners.map((w) => w.seatId)
                          ),
                        ]
                      : []
                  }
                  suppressOutBadges={
                    boardRevealing || Boolean(handResult && !showHandResult)
                  }
                  onSkipPlayer={skipPlayer}
                  onUnskipPlayer={unskipPlayer}
                />
                <ActionReadoutOverlay readout={actionReadout} />
                {showHandResult && handResult && (
                  <HandWinnerChipBurst
                    result={handResult}
                    seats={tableState.seats}
                    myUserId={session?.user?.id ?? ""}
                    viewerSeatId={viewerSeatId}
                  />
                )}
                {showHandResult && handResult && (
                  <HandResultOverlay
                    result={handResult}
                    shownCards={shownCards}
                    dealSlot={
                      showDealBar ? (
                        <DealNextHandBar
                          dealerName={nextDealer?.displayName ?? "the host"}
                          canDeal={canDealNext}
                          pending={dealNextPending}
                          onDeal={dealNextHand}
                          isViewerDealer={viewerIsNextDealer}
                          dealerAway={
                            Boolean(isHost) &&
                            (nextDealerUnavailable || nextDealerSeat == null) &&
                            !viewerIsNextDealer
                          }
                          embedded
                        />
                      ) : null
                    }
                  />
                )}
                {showDealBar && !(showHandResult && handResult) ? (
                  <DealNextHandBar
                    dealerName={nextDealer?.displayName ?? "the host"}
                    canDeal={canDealNext}
                    pending={dealNextPending}
                    onDeal={dealNextHand}
                    isViewerDealer={viewerIsNextDealer}
                    dealerAway={
                      Boolean(isHost) &&
                      (nextDealerUnavailable || nextDealerSeat == null) &&
                      !viewerIsNextDealer
                    }
                  />
                ) : null}
              </div>
            </div>

            <ActionLogPanel
              actionLog={actionLog}
              currentActorSeat={tableState.currentActorSeat}
              handNumber={tableState.handNumber}
              visibleBoard={visibleBoard}
              hideAwards={boardRevealing}
              zoomJoinUrl={zoomJoinUrl}
              zoomMeetingNumber={zoomMeetingNumber}
            />
          </div>
        </div>
      </div>

      {showFooter && (
        <div
          ref={footerRef}
          className="fixed bottom-0 inset-x-0 z-40 border-t border-slate-700/50 bg-slate-950/97 backdrop-blur-[2px] shadow-[0_-6px_20px_rgba(0,0,0,0.4)]"
        >
          <div
            ref={footerContentRef}
            className="max-w-7xl mx-auto px-2 py-1 safe-area-pb"
          >
            {awayBanner && awaitingNextHand ? (
              <p className="text-center text-amber-300 text-xs font-medium mb-1">
                {awayBanner}
              </p>
            ) : null}
            {awaitingHostReady && (
              <div className="w-full max-w-2xl mx-auto flex flex-nowrap items-center justify-center gap-2 px-1 py-0.5">
                {isHost && seatedWithChips >= 2 ? (
                  <>
                    <p className="text-xs text-slate-300 text-center min-w-0 truncate">
                      Everyone seated? This starts the tournament; then the
                      button deals.
                    </p>
                    <button
                      type="button"
                      onClick={readySeating}
                      disabled={hostActionLoading}
                      className="px-3 py-1 bg-amber-600 hover:bg-amber-500 rounded-md font-semibold text-xs whitespace-nowrap disabled:opacity-50 shrink-0"
                    >
                      {hostActionLoading
                        ? "Randomizing…"
                        : "Randomize seats & dealer"}
                    </button>
                  </>
                ) : (
                  <p className="text-xs text-slate-400 text-center truncate">
                    {seatedWithChips < 2
                      ? "Waiting for more players — you can sit alone until friends join."
                      : "Waiting for the host to randomize seats and dealer…"}
                  </p>
                )}
              </div>
            )}
            {showRevealControls ? (
              <ShowCardsControl
                pending={showCardsPending}
                onShow={showFoldWinCards}
                onMuck={canShowOrMuck ? muckShowdownCards : undefined}
                mode={canShowOrMuck ? "showdown" : "fold-win"}
              />
            ) : null}
            {iAmSatOut && mySeat ? (
              <div className="flex items-center justify-center gap-3 py-1.5">
                <p className="text-sm text-slate-300">
                  You&apos;re away — hands auto check/fold until you return.
                </p>
                <button
                  type="button"
                  onClick={() => unskipPlayer(mySeat.seatId)}
                  className="h-8 px-4 rounded-full bg-emerald-600 hover:bg-emerald-500 text-sm font-semibold text-white"
                >
                  I&apos;m back
                </button>
              </div>
            ) : null}
            {isBetting && !iAmSatOut && (
              <ActionPanel
                legal={legalActions}
                onAction={sendAction}
                disabled={actionPending}
                waitingLabel={waitingLabel}
                awayBanner={awayBanner}
                totalPot={tableState.totalPot}
                bigBlind={tableState.bigBlind}
                actionDeadlineAt={
                  mySeat &&
                  mySeat.seatId === tableState.currentActorSeat &&
                  !tableState.actionTimerPaused
                    ? (tableState.actionDeadlineAt ?? null)
                    : null
                }
                serverNow={tableState.serverNow ?? null}
              />
            )}
          </div>
        </div>
      )}
      {isBetting &&
      !iAmSatOut &&
      mySeat &&
      mySeat.seatId === tableState.currentActorSeat &&
      !tableState.actionTimerPaused ? (
        <ActionTimerNudge
          actionDeadlineAt={tableState.actionDeadlineAt ?? null}
          serverNow={tableState.serverNow ?? null}
          soundEnabled={soundEnabled}
        />
      ) : null}
      <ChopDialog
        open={chopOpen && !gameFinished}
        tournamentId={tournamentId}
        seats={tableState.seats}
        submitting={chopSubmitting}
        serverError={chopError}
        onClose={() => {
          if (chopSubmitting) return;
          setChopOpen(false);
          setChopError("");
        }}
        onConfirm={(shares) => {
          if (!socketRef.current || chopSubmitting) return;
          setChopSubmitting(true);
          setChopError("");
          socketRef.current.emit(ClientEvents.CHOP_TOURNAMENT, {
            shares,
            confirm: true,
          });
        }}
      />
    </div>
    </ZoomMirrorProvider>
  );
}
