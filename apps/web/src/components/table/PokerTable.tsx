"use client";

import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { motion } from "framer-motion";
import { MiniCardBack, PlayingCard } from "./PlayingCard";
import {
  getBoardRevealSchedule,
  getBoardRevealTotalMs,
  HOLE_CARD_DELAY_SEC,
  shouldAnimateBoardReveal,
} from "./tableAnimation";
import { getAvatarUrl } from "@/lib/utils";
import { lastActionTone } from "@/lib/lastActionStyle";
import {
  getViewerSortedSeatIndex,
  layoutSeatsForViewer,
  seatAnchorTransformFromY,
} from "./tableLayout";
import type { SeatPublic, ShownHand } from "@poker/protocol";
import {
  actionTimerDisplaySeconds,
  actionTimerRemainingSeconds,
  hostSeatControl,
} from "@poker/protocol";
import { useServerSyncedNow } from "@/hooks/useServerSyncedNow";
import {
  opponentHolePresentation,
  seatVisualKind,
  showSeatHoleCards,
} from "./seatVisualState";

function emptyBoard(): (string | undefined)[] {
  return [undefined, undefined, undefined, undefined, undefined];
}

function padBoard(board: string[]): (string | undefined)[] {
  const slots = emptyBoard();
  for (let i = 0; i < Math.min(5, board.length); i++) {
    slots[i] = board[i];
  }
  return slots;
}

interface PlayerSeatProps {
  seat: SeatPublic;
  isMe: boolean;
  myCards?: string[];
  showCards?: boolean;
  position: { x: number; y: number };
  visualIndex: number;
  seatCount: number;
  compact?: boolean;
  isActive: boolean;
  animateDeal?: boolean;
  revealHoleCards?: boolean;
  isHost?: boolean;
  actionSecondsLeft?: number | null;
  /** Zoom active-speaker match (name-based). Emerald ring — amber stays for “to act”. */
  isSpeaking?: boolean;
  /** Between-hands showdown winner highlight (emerald). */
  isWinner?: boolean;
  /** Hide Out badges until all-in runout / board reveal finishes. */
  suppressOutBadge?: boolean;
  onSkip?: (seatId: number) => void;
  onUnskip?: (seatId: number) => void;
}

export function PlayerSeat({
  seat,
  isMe,
  myCards,
  showCards,
  position,
  visualIndex: _visualIndex,
  seatCount,
  compact = false,
  isActive,
  animateDeal = true,
  revealHoleCards = false,
  isHost = false,
  actionSecondsLeft = null,
  isSpeaking = false,
  isWinner = false,
  suppressOutBadge = false,
  onSkip,
  onUnskip,
}: PlayerSeatProps) {
  const [menuOpen, setMenuOpen] = useState(false);
  const menuRef = useRef<HTMLDivElement>(null);
  const menuPortalRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!menuOpen) return;
    function onDoc(e: MouseEvent) {
      const target = e.target as Node;
      if (
        menuRef.current?.contains(target) ||
        menuPortalRef.current?.contains(target)
      ) {
        return;
      }
      setMenuOpen(false);
    }
    function onKey(e: KeyboardEvent) {
      if (e.key === "Escape") setMenuOpen(false);
    }
    document.addEventListener("mousedown", onDoc);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("mousedown", onDoc);
      document.removeEventListener("keydown", onKey);
    };
  }, [menuOpen]);

  const visualKind = seatVisualKind(seat);
  const isEliminated = visualKind === "out";
  const isOut = isEliminated && !suppressOutBadge;
  const isNextTourny = visualKind === "next";
  const isFolded = visualKind === "folded";
  const isInactiveSeat = isEliminated || isNextTourny;
  const holeCards = myCards ?? [];
  // Busted / folded / next-tourney seats watch with no cards.
  const cardsToShow =
    !showSeatHoleCards(seat)
      ? []
      : isMe && holeCards.length > 0
        ? holeCards
        : showCards && holeCards.length > 0
          ? holeCards
          : [undefined, undefined];

  // Out / Next beat Away. Folded is a separate hand-state (not Away).
  // Host sit-out and disconnect both surface as Away.
  // Delay Out label until all-in runout / winner UI is ready.
  const statusBadge =
    isOut
      ? "out"
      : visualKind === "next"
        ? "next"
        : visualKind === "away"
          ? "away"
          : null;

  const actionTone = seat.lastAction
    ? isFolded
      ? { text: "text-slate-400", ring: "bg-slate-900/55 border-slate-600/35" }
      : lastActionTone(seat.lastAction)
    : null;
  const hostControl = isHost && !isMe ? hostSeatControl(seat) : null;
  const [menuPos, setMenuPos] = useState<{
    top: number;
    left: number;
    openUp: boolean;
  } | null>(null);

  useLayoutEffect(() => {
    if (!menuOpen || !hostControl) {
      setMenuPos(null);
      return;
    }
    const el = menuRef.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    const openUp = rect.top > window.innerHeight * 0.55;
    setMenuPos({
      top: openUp ? rect.top - 4 : rect.bottom + 4,
      left: Math.min(rect.left, window.innerWidth - 160),
      openUp,
    });
  }, [menuOpen, hostControl]);

  // Hero: pod above, hole cards on the felt bottom pin (must not cover the board).
  // Opponents: mid-hand backs sit beside the avatar (never over the face — F3);
  // only fan a full row at showdown. Still faceDown / undefined until reveal.
  const opponentHoles = isMe
    ? null
    : opponentHolePresentation({
        folded: seat.folded,
        eliminated: seat.eliminated,
        awaitingNextTournament: seat.awaitingNextTournament,
        revealHoleCards,
        showCards: !!showCards,
      });
  const showOpponentFan = opponentHoles === "fan-reveal";
  const cardsBelowPod = isMe || (showOpponentFan && position.y < 48);
  const cardScale = isMe
    ? compact
      ? "scale-[0.62] origin-bottom"
      : "scale-[0.9] sm:scale-100 origin-bottom"
    : seatCount >= 6
      ? `scale-[0.55] ${cardsBelowPod ? "origin-top" : "origin-bottom"}`
      : `scale-[0.68] ${cardsBelowPod ? "origin-top" : "origin-bottom"}`;

  // Folded seats drop hole-card backs (fan + tucked) so they don't look still-in.
  // Waiting-to-act seats keep live backs; Away-in-hand keeps cards too.
  const holeCardRow =
    cardsToShow.length === 0 ? null : (
      <div
        className={`flex gap-0.5 sm:gap-1 relative z-20 ${cardScale} ${
          isMe ? "-mt-0.5 mb-0" : cardsBelowPod ? "mt-[-0.35rem]" : "mb-[-0.35rem]"
        }`}
        data-seat-cards="live"
      >
        {cardsToShow.map((card, i) => (
          <PlayingCard
            key={i}
            card={card}
            faceDown={!card || (!isMe && !showCards)}
            delay={i * HOLE_CARD_DELAY_SEC}
            animateDeal={animateDeal}
          />
        ))}
      </div>
    );

  // Mid-hand opponent indicator: true mini backs left of the avatar (not a
  // scaled PlayingCard — scale + Framer rotateY still covered the face). Clear
  // of the circle so avatarUrl stays the seat face; still face-down only.
  const tuckedOpponentCards =
    opponentHoles === "tucked-backs" && cardsToShow.length > 0 ? (
      <div
        className="pointer-events-none absolute right-full top-1/2 z-0 mr-2 flex -translate-y-1/2 -rotate-[8deg] gap-px"
        aria-hidden
        data-seat-cards="live"
        data-seat-cards-placement="beside-avatar"
      >
        {cardsToShow.map((_, i) => (
          <MiniCardBack key={i} className={i === 1 ? "-ml-0.5" : undefined} />
        ))}
      </div>
    ) : null;

  const nameClass =
    isFolded || isInactiveSeat ? "text-slate-500" : "text-slate-100";
  const chipClass = isFolded || isNextTourny ? "text-slate-500" : "text-amber-400";

  // Bigger default avatars; scale down when the table is crowded.
  const avatarClass =
    seatCount >= 8
      ? compact
        ? "w-7 h-7 sm:w-8 sm:h-8"
        : "w-8 h-8 sm:w-9 sm:h-9"
      : seatCount >= 6
        ? compact
          ? "w-8 h-8 sm:w-9 sm:h-9"
          : "w-9 h-9 sm:w-10 sm:h-10"
        : compact
          ? "w-9 h-9 sm:w-10 sm:h-10"
          : "w-10 h-10 sm:w-11 sm:h-11";

  const timerBadge =
    isActive && actionSecondsLeft != null && actionSecondsLeft > 0 ? (
      <span
        className={`absolute -top-2.5 right-0 z-30 px-1.5 py-0.5 rounded-md text-[10px] font-mono font-bold shadow-md ${
          actionSecondsLeft <= 10
            ? "bg-red-600 text-white"
            : "bg-slate-900 text-amber-300 border border-amber-500/40"
        }`}
        aria-label={`${actionSecondsLeft} seconds left`}
      >
        {actionSecondsLeft}s
      </span>
    ) : null;

  const seatPod = (
      <div className="relative">
        {timerBadge}
      <div
        className={`relative z-10 flex items-center gap-1.5 rounded-full pl-0.5 pr-2.5 py-0.5 border shadow-[0_4px_14px_rgba(0,0,0,0.45)] ${
          isActive && !isFolded && !isInactiveSeat
            ? "bg-slate-950/95 border-amber-400 ring-2 ring-amber-400/55"
            : isWinner && !isFolded && !isInactiveSeat
              ? "bg-slate-950/95 border-emerald-400 ring-2 ring-emerald-400/50"
              : isFolded || isInactiveSeat
                ? "bg-slate-950/55 border-slate-700/70 shadow-none"
                : isSpeaking
                  ? "bg-slate-950/92 border-emerald-400/80 ring-1 ring-emerald-400/40"
                  : "bg-slate-950/88 border-slate-600/90"
        }`}
      >
        {isActive && !isFolded && !isInactiveSeat ? (
          <motion.span
            className="pointer-events-none absolute inset-0 rounded-full border border-amber-300/70"
            animate={{ opacity: [0.95, 0.35, 0.95] }}
            transition={{ repeat: Infinity, duration: 1.15 }}
            aria-hidden
          />
        ) : null}

        <div className="relative isolate shrink-0 overflow-visible">
          {/* Backs paint first / under; avatar z-10 stays the seat face mid-hand. */}
          {tuckedOpponentCards}
          <img
            src={getAvatarUrl(seat.displayName, seat.avatarUrl)}
            alt=""
            className={`relative z-10 ${avatarClass} rounded-full border-2 bg-slate-800 object-cover ${
              isFolded || isInactiveSeat
                ? "border-slate-600 grayscale"
                : statusBadge
                  ? "border-slate-400 grayscale"
                  : isSpeaking
                    ? "border-emerald-400"
                    : isWinner
                      ? "border-emerald-400"
                      : isActive
                        ? "border-amber-300"
                        : "border-slate-500"
            }`}
          />
          {statusBadge === "out" ? (
            <span className="absolute -bottom-1 left-1/2 -translate-x-1/2 z-20 px-1 py-px rounded text-[8px] font-bold text-slate-950 whitespace-nowrap bg-slate-300">
              Out
            </span>
          ) : statusBadge === "next" ? (
            <span className="absolute -bottom-1 left-1/2 -translate-x-1/2 z-20 px-1 py-px rounded text-[8px] font-bold text-slate-950 whitespace-nowrap bg-amber-400/90">
              Next
            </span>
          ) : statusBadge === "away" ? (
            <span className="absolute -bottom-1 left-1/2 -translate-x-1/2 z-20 px-1 py-px rounded text-[8px] font-bold text-white whitespace-nowrap bg-slate-600">
              Away
            </span>
          ) : null}
          {seat.isDealer ? (
            <span className="absolute -top-1 -right-1 w-3.5 h-3.5 sm:w-4 sm:h-4 bg-slate-100 text-slate-900 text-[8px] sm:text-[9px] font-bold rounded-full flex items-center justify-center z-20 shadow border border-amber-500/70">
              D
            </span>
          ) : null}
          {seat.isSmallBlind && !seat.isDealer ? (
            <span className="absolute -top-1 -left-1 w-3.5 h-3.5 sm:w-4 sm:h-4 bg-slate-700 text-sky-200 text-[7px] sm:text-[8px] font-bold rounded-full flex items-center justify-center z-20 border border-sky-400/50">
              SB
            </span>
          ) : null}
          {seat.isBigBlind ? (
            <span className="absolute -bottom-0.5 -right-1 w-3.5 h-3.5 sm:w-4 sm:h-4 bg-slate-700 text-amber-200 text-[7px] sm:text-[8px] font-bold rounded-full flex items-center justify-center z-20 border border-amber-400/50">
              BB
            </span>
          ) : null}
        </div>

        <div className="relative min-w-0 leading-tight" ref={menuRef}>
          {hostControl ? (
            <button
              type="button"
              onClick={() => setMenuOpen((o) => !o)}
              className={`block text-[11px] sm:text-xs font-semibold max-w-[5.5rem] sm:max-w-[6.5rem] truncate underline-offset-2 hover:underline ${nameClass} ${
                isFolded || isInactiveSeat ? "" : "hover:text-amber-200"
              }`}
              aria-haspopup="menu"
              aria-expanded={menuOpen}
              title="Seat options"
            >
              {seat.displayName}
            </button>
          ) : (
            <p
              className={`text-[11px] sm:text-xs font-semibold max-w-[5.5rem] sm:max-w-[6.5rem] truncate ${nameClass}`}
            >
              {seat.displayName}
            </p>
          )}
          {isOut ? (
            <p className="text-[11px] sm:text-xs text-slate-400 font-semibold">
              Out
            </p>
          ) : isNextTourny ? (
            <p className="text-[11px] sm:text-xs text-amber-400/90 font-semibold">
              Next game
            </p>
          ) : (
            <p
              className={`text-[11px] sm:text-xs font-mono tabular-nums font-semibold ${chipClass}`}
            >
              {seat.chipCount.toLocaleString()}
              {seat.allIn ? (
                <span
                  className={`font-sans text-[9px] ml-0.5 ${
                    isFolded ? "text-slate-500" : "text-amber-300/90"
                  }`}
                >
                  all-in
                </span>
              ) : null}
            </p>
          )}
          {menuOpen && hostControl && menuPos
            ? createPortal(
                <div
                  ref={menuPortalRef}
                  role="menu"
                  className="fixed z-[200] min-w-[9.5rem] rounded-md border border-slate-600 bg-slate-950 py-1 shadow-2xl"
                  style={{
                    top: menuPos.openUp ? undefined : menuPos.top,
                    bottom: menuPos.openUp
                      ? window.innerHeight - menuPos.top
                      : undefined,
                    left: Math.max(8, menuPos.left),
                  }}
                >
                  <button
                    type="button"
                    role="menuitem"
                    className="w-full px-3 py-2 text-left text-sm text-slate-100 hover:bg-slate-800 whitespace-nowrap"
                    onClick={() => {
                      if (hostControl === "back") onUnskip?.(seat.seatId);
                      else onSkip?.(seat.seatId);
                      setMenuOpen(false);
                    }}
                  >
                    {hostControl === "back" ? "Mark Back" : "Mark Away"}
                  </button>
                </div>,
                document.body
              )
            : null}
        </div>
      </div>
      </div>
  );

  const actionLabel =
    seat.lastAction && actionTone ? (
      <motion.p
        key={seat.lastAction}
        initial={{ opacity: 0.4, scale: 0.96 }}
        animate={{ opacity: 1, scale: 1 }}
        className={`mb-0.5 px-1.5 py-0.5 rounded border text-[10px] sm:text-[11px] font-semibold max-w-[7.5rem] truncate shadow-sm ${actionTone.text} ${actionTone.ring}`}
      >
        {seat.lastAction}
      </motion.p>
    ) : null;

  const betChip =
    seat.betThisRound > 0 ? (
      <p className="mb-0.5 px-1.5 py-0.5 rounded-full bg-slate-950/70 border border-emerald-700/40 text-[10px] sm:text-[11px] text-emerald-300 font-mono tabular-nums shadow-sm">
        {seat.betThisRound.toLocaleString()}
      </p>
    ) : null;

  return (
    <motion.div
      key={`${seat.seatId}-${visualKind}`}
      className={`absolute flex flex-col items-center${
        revealHoleCards || isMe ? " z-20" : " z-10"
      }${isFolded || isInactiveSeat ? " grayscale" : ""}`}
      style={{
        left: `${position.x}%`,
        top: `${position.y}%`,
        transform: seatAnchorTransformFromY(position.y, isMe, compact),
      }}
      animate={{
        // Folded = out of hand (grey + no cards). Away = still in hand, badge only.
        opacity: isInactiveSeat
          ? 0.5
          : isFolded
            ? 0.32
            : statusBadge
              ? 0.55
              : 1,
      }}
      data-seat-visual={visualKind}
      aria-label={
        isOut
          ? `${seat.displayName}, out`
          : isNextTourny
            ? `${seat.displayName}, next tournament`
            : isFolded
              ? `${seat.displayName}, folded`
              : statusBadge
                ? `${seat.displayName}, away`
                : undefined
      }
    >
      {isMe || showOpponentFan ? (
        cardsBelowPod ? (
          <>
            {actionLabel}
            {isMe ? betChip : null}
            {seatPod}
            {holeCardRow}
            {!isMe && seat.betThisRound > 0 ? (
              <p className="mt-0.5 px-1.5 py-0.5 rounded-full bg-slate-950/70 border border-emerald-700/40 text-[10px] sm:text-[11px] text-emerald-300 font-mono tabular-nums shadow-sm">
                {seat.betThisRound.toLocaleString()}
              </p>
            ) : null}
          </>
        ) : (
          <>
            {actionLabel}
            {betChip}
            {holeCardRow}
            {seatPod}
          </>
        )
      ) : (
        <>
          {actionLabel}
          {betChip}
          {seatPod}
        </>
      )}
    </motion.div>
  );
}

interface PokerTableProps {
  seats: SeatPublic[];
  board: string[];
  pots: { amount: number; eligibleSeatIds: number[] }[];
  totalPot: number;
  uncalledAmount?: number;
  myUserId: string;
  myCards: string[];
  shownCards: ShownHand[];
  viewerSeatId?: number | null;
  dealerSeat: number;
  currentActorSeat: number | null;
  phase: string;
  animateDeal?: boolean;
  onBoardRevealChange?: (revealing: boolean) => void;
  onVisibleBoardChange?: (board: (string | undefined)[]) => void;
  isHost?: boolean;
  actionDeadlineAt?: number | null;
  /** Server wall-clock from TABLE_STATE; corrects client clock skew. */
  serverNow?: number | null;
  actionTimerPaused?: boolean;
  actionTimerPausedRemainingMs?: number | null;
  speakingUserIds?: string[];
  /** Seat ids that won the last hand (showdown / fold-win highlight). */
  winningSeatIds?: number[];
  /** Hide Out badges until board reveal / winner UI is ready. */
  suppressOutBadges?: boolean;
  onSkipPlayer?: (seatId: number) => void;
  onUnskipPlayer?: (seatId: number) => void;
}

export function PokerTable({
  seats,
  board,
  pots,
  totalPot,
  uncalledAmount = 0,
  myUserId,
  myCards,
  shownCards,
  viewerSeatId = null,
  dealerSeat: _dealerSeat,
  currentActorSeat,
  phase,
  animateDeal = true,
  onBoardRevealChange,
  onVisibleBoardChange,
  isHost = false,
  actionDeadlineAt = null,
  serverNow = null,
  actionTimerPaused = false,
  actionTimerPausedRemainingMs = null,
  speakingUserIds = [],
  winningSeatIds = [],
  suppressOutBadges = false,
  onSkipPlayer,
  onUnskipPlayer,
}: PokerTableProps) {
  const sortedSeats = [...seats].sort((a, b) => a.seatId - b.seatId);
  const viewerSeatIndex = getViewerSortedSeatIndex(
    sortedSeats,
    myUserId,
    viewerSeatId
  );
  const [visibleBoard, setVisibleBoard] =
    useState<(string | undefined)[]>(emptyBoard);
  const prevBoardRef = useRef<string[]>([]);
  /** True after this mount has observed an empty board prop (in-hand). */
  const sawEmptyBoardRef = useRef(false);
  const timersRef = useRef<ReturnType<typeof setTimeout>[]>([]);
  const [compactSeats, setCompactSeats] = useState(false);
  const seatPositions = layoutSeatsForViewer(
    sortedSeats.length,
    viewerSeatIndex,
    compactSeats
  );

  useEffect(() => {
    if (typeof window === "undefined") return;
    const mq = window.matchMedia("(max-width: 640px)");
    const apply = () => setCompactSeats(mq.matches);
    apply();
    mq.addEventListener("change", apply);
    return () => mq.removeEventListener("change", apply);
  }, []);

  useEffect(() => {
    onVisibleBoardChange?.(visibleBoard);
  }, [visibleBoard, onVisibleBoardChange]);

  useLayoutEffect(() => {
    for (const t of timersRef.current) clearTimeout(t);
    timersRef.current = [];

    const prev = prevBoardRef.current;
    const next = board;

    if (next.length === 0) {
      sawEmptyBoardRef.current = true;
      setVisibleBoard(emptyBoard());
      prevBoardRef.current = [];
      onBoardRevealChange?.(false);
      return;
    }

    // Hole-card animateDeal is unrelated: mid-hand TABLE_STATE sets it false,
    // which used to snap all-in runouts (0→5 / 3→5) all at once.
    if (
      !shouldAnimateBoardReveal(
        prev.length,
        next.length,
        sawEmptyBoardRef.current
      )
    ) {
      setVisibleBoard(padBoard(next));
      prevBoardRef.current = next;
      onBoardRevealChange?.(false);
      return;
    }

    const scheduleReveal = (fn: () => void, ms: number) => {
      const t = setTimeout(fn, ms);
      timersRef.current.push(t);
    };

    setVisibleBoard(prev.length === 0 ? emptyBoard() : padBoard(prev));

    const totalMs = getBoardRevealTotalMs(prev.length, next);
    onBoardRevealChange?.(totalMs > 0);

    const schedule = getBoardRevealSchedule(prev.length, next);
    for (const { slot, delayMs } of schedule) {
      scheduleReveal(() => {
        setVisibleBoard((slots) => {
          const updated = [...slots];
          updated[slot] = next[slot];
          return updated;
        });
      }, delayMs);
    }

    scheduleReveal(() => {
      setVisibleBoard(padBoard(next));
      prevBoardRef.current = next;
      onBoardRevealChange?.(false);
    }, totalMs);
  }, [board, onBoardRevealChange]);

  useEffect(() => {
    return () => {
      for (const t of timersRef.current) clearTimeout(t);
    };
  }, []);

  const timerActive =
    currentActorSeat !== null &&
    (!!actionDeadlineAt || actionTimerPaused);
  const syncedNowMs = useServerSyncedNow(serverNow, timerActive && !actionTimerPaused);

  const actionSecondsLeft =
    currentActorSeat === null
      ? null
      : actionTimerDisplaySeconds(
          actionTimerRemainingSeconds({
            deadlineAt: actionDeadlineAt,
            nowMs: syncedNowMs,
            paused: actionTimerPaused,
            pausedRemainingMs: actionTimerPausedRemainingMs,
          })
        );

  return (
    <div className="relative w-full h-full max-h-full mx-auto aspect-[4/3] max-sm:aspect-auto overflow-visible">
      {/* Soft wood floor wash behind the oval */}
      <div
        className="absolute -inset-3 sm:-inset-4 rounded-[42%] opacity-70 pointer-events-none"
        style={{
          background:
            "radial-gradient(ellipse at 50% 55%, rgba(68, 42, 24, 0.35), transparent 68%)",
        }}
        aria-hidden
      />
      <div
        className="absolute inset-0 rounded-[50%] bg-gradient-to-b from-felt-light via-felt to-felt-dark pointer-events-none border-[7px] sm:border-8 border-[#6b4a2a]"
        style={{
          boxShadow:
            "0 14px 42px rgba(0,0,0,0.6), inset 0 1px 0 rgba(255,255,255,0.08), inset 0 0 0 2px rgba(180,130,70,0.35)",
        }}
      />
      <div
        className="absolute inset-0 rounded-[50%] opacity-40 pointer-events-none"
        style={{
          backgroundImage:
            "radial-gradient(ellipse at 50% 32%, rgba(255,255,255,0.11), transparent 52%)",
        }}
      />

      <div className="absolute inset-[8%] rounded-[50%] border border-emerald-950/35 pointer-events-none" />

      <div className="absolute top-[44%] sm:top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2 flex flex-col items-center z-10 pointer-events-none">
        <div className="flex gap-1 sm:gap-1.5 mb-1.5 sm:mb-2 min-h-[3.25rem] sm:min-h-[4.5rem]">
          {[0, 1, 2, 3, 4].map((slot) => (
            <PlayingCard
              key={slot}
              card={visibleBoard[slot]}
              faceDown={!visibleBoard[slot]}
              variant="community"
            />
          ))}
        </div>

        <motion.div
          key={totalPot}
          initial={{ scale: 1.12 }}
          animate={{ scale: 1 }}
          className="table-chrome table-chrome-amber rounded-full px-3.5 py-1 text-amber-300 font-mono text-xs sm:text-sm tabular-nums font-semibold tracking-tight shadow-[0_4px_16px_rgba(0,0,0,0.35)]"
        >
          Pot {totalPot.toLocaleString()}
        </motion.div>

        {/* Main/Side only for real multi-pots; Uncalled only when engine reports it. */}
        {pots.length > 1 || uncalledAmount > 0 ? (
          <div className="flex gap-1.5 mt-1 flex-wrap justify-center max-w-[15rem]">
            {pots.map((pot, i) => (
              <span
                key={i}
                className="text-[10px] bg-slate-950/45 px-1.5 py-0.5 rounded text-slate-300 font-mono"
              >
                {pots.length > 1
                  ? `${i === 0 ? "Main" : `Side ${i}`}: `
                  : ""}
                {pot.amount.toLocaleString()}
              </span>
            ))}
            {uncalledAmount > 0 ? (
              <span className="text-[10px] bg-slate-950/45 px-1.5 py-0.5 rounded text-amber-300/90 font-mono">
                Uncalled: {uncalledAmount.toLocaleString()}
              </span>
            ) : null}
          </div>
        ) : null}

        <p className="text-[10px] text-slate-400/90 mt-1 capitalize tracking-wide">
          {phase.replace(/-/g, " ")}
        </p>
      </div>

      {sortedSeats.map((seat, i) => {
        const pos = seatPositions[i] ?? {
          x: 50,
          y: 50,
          visualIndex: i,
          isViewer: false,
        };
        const shown = shownCards.find((s) => s.seatId === seat.seatId);
        const isMe = seat.userId === myUserId;
        const holeCardsForSeat = isMe
          ? myCards.length > 0
            ? myCards
            : (shown?.holeCards ?? [])
          : (shown?.holeCards ?? []);
        const showHoleCards =
          isMe ? holeCardsForSeat.length > 0 : !!shown;
        return (
          <PlayerSeat
            key={seat.seatId}
            seat={seat}
            isMe={isMe}
            myCards={holeCardsForSeat}
            showCards={showHoleCards}
            revealHoleCards={showHoleCards && holeCardsForSeat.length > 0}
            position={{ x: pos.x, y: pos.y }}
            visualIndex={pos.visualIndex}
            seatCount={sortedSeats.length}
            compact={compactSeats}
            isActive={seat.seatId === currentActorSeat}
            animateDeal={animateDeal}
            isHost={isHost}
            isSpeaking={(speakingUserIds ?? []).includes(seat.userId)}
            isWinner={winningSeatIds.includes(seat.seatId)}
            suppressOutBadge={suppressOutBadges}
            actionSecondsLeft={
              seat.seatId === currentActorSeat ? actionSecondsLeft : null
            }
            onSkip={onSkipPlayer}
            onUnskip={onUnskipPlayer}
          />
        );
      })}
    </div>
  );
}
