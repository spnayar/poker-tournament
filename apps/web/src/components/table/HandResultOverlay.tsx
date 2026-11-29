"use client";

import { useEffect, useMemo, useState } from "react";
import { motion, AnimatePresence } from "framer-motion";
import { PlayingCard } from "./PlayingCard";
import {
  getSeatPositionForViewer,
  getViewerSortedSeatIndex,
} from "./tableLayout";
import {
  aggregateWinners,
  winnerDetail,
  winnerHeadline,
} from "./handResultDisplay";
import { getAvatarUrl } from "@/lib/utils";
import type { HandResult, SeatPublic, ShownHand } from "@poker/protocol";

/** Chip fly duration before the burst clears (overlay stays longer). */
const CHIP_BURST_MS = 2200;
/** Soft entrance for the winner panel. */
const WINNER_ENTER_MS = 350;

interface HandResultOverlayProps {
  result: HandResult;
  shownCards: ShownHand[];
}

function ChipBurst({
  targetX,
  targetY,
  delay,
}: {
  targetX: number;
  targetY: number;
  delay: number;
}) {
  return (
    <motion.div
      className="absolute w-4 h-4 sm:w-5 sm:h-5 rounded-full bg-gradient-to-br from-amber-300 to-amber-600 border border-amber-200 shadow-lg z-30 pointer-events-none"
      initial={{ left: "50%", top: "50%", x: "-50%", y: "-50%", scale: 0, opacity: 0 }}
      animate={{
        left: `${targetX}%`,
        top: `${targetY}%`,
        x: "-50%",
        y: "-50%",
        scale: [0, 1.2, 1],
        opacity: [0, 1, 1],
      }}
      transition={{ delay, duration: 0.9, ease: "easeOut" }}
    />
  );
}

/** Chip fly animation over the table (does not block the felt). */
export function HandWinnerChipBurst({
  result,
  seats,
  myUserId,
  viewerSeatId = null,
}: {
  result: HandResult;
  seats: SeatPublic[];
  myUserId: string;
  viewerSeatId?: number | null;
}) {
  const [phase, setPhase] = useState<"chips" | "done">("chips");
  const winners = useMemo(() => aggregateWinners(result, []), [result]);
  const primary = winners[0];

  const sortedSeats = [...seats].sort((a, b) => a.seatId - b.seatId);
  const viewerSeatIndex = getViewerSortedSeatIndex(
    sortedSeats,
    myUserId,
    viewerSeatId
  );
  const winnerSortedIndex = sortedSeats.findIndex(
    (s) => s.seatId === primary?.seatId
  );
  const targetPos =
    primary && winnerSortedIndex >= 0
      ? getSeatPositionForViewer(
          winnerSortedIndex,
          sortedSeats.length,
          viewerSeatIndex
        )
      : { x: 50, y: 50 };

  useEffect(() => {
    const t = setTimeout(() => setPhase("done"), CHIP_BURST_MS);
    return () => clearTimeout(t);
  }, [result]);

  if (!primary || phase === "done") return null;

  return (
    <>
      {[0, 0.12, 0.24, 0.36, 0.48].map((d, i) => (
        <ChipBurst
          key={i}
          targetX={targetPos.x}
          targetY={targetPos.y}
          delay={d}
        />
      ))}
    </>
  );
}

/**
 * Centered winner panel over the table. Stays up for the whole between-hands
 * window (parent unmounts on Deal / next hand) so the room can read who won
 * and what they showed.
 */
export function HandResultOverlay({
  result,
  shownCards,
}: HandResultOverlayProps) {
  const winners = useMemo(
    () => aggregateWinners(result, shownCards),
    [result, shownCards]
  );
  const primary = winners[0];

  if (!primary) return null;

  const holeCards = primary.holeCards ?? [];
  const multi = winners.length > 1;
  const detail = winnerDetail(primary);

  return (
    <AnimatePresence>
      <motion.div
        key={`winner-${result.handNumber ?? primary.seatId}-${primary.amount}`}
        className="pointer-events-none absolute inset-0 z-40 flex items-center justify-center p-2 sm:p-3"
        initial={{ opacity: 0, y: 10 }}
        animate={{ opacity: 1, y: 0 }}
        exit={{ opacity: 0, y: 6 }}
        transition={{ duration: WINNER_ENTER_MS / 1000, ease: "easeOut" }}
        role="status"
        aria-live="polite"
        aria-atomic="true"
      >
        <div className="table-chrome table-chrome-amber w-full max-w-[17.5rem] sm:max-w-sm rounded-lg px-3 py-2.5 sm:px-4 sm:py-3 shadow-[0_12px_40px_rgba(0,0,0,0.55)]">
          <div className="flex items-start gap-2.5 sm:gap-3">
            <img
              src={getAvatarUrl(primary.displayName, primary.avatarUrl)}
              alt=""
              className="w-11 h-11 sm:w-12 sm:h-12 rounded-full border-2 border-amber-400 shadow-md shrink-0"
            />

            <div className="flex-1 min-w-0 text-left">
              <h2 className="text-base sm:text-lg font-bold text-slate-50 leading-tight">
                {winnerHeadline(primary, multi)}
              </h2>
              <p className="text-amber-300 text-sm sm:text-base font-semibold font-mono tabular-nums mt-0.5">
                +{primary.amount.toLocaleString()} chips
              </p>
              <p
                className={`text-sm sm:text-[0.95rem] leading-snug mt-1 ${
                  primary.wonByFold && holeCards.length === 0
                    ? "text-slate-300"
                    : "text-emerald-300 font-medium"
                }`}
              >
                {detail}
              </p>
            </div>
          </div>

          {holeCards.length > 0 ? (
            <div className="mt-2.5 flex justify-center">
              <div className="flex gap-1.5 sm:gap-2">
                {holeCards.slice(0, 2).map((card, i) => (
                  <PlayingCard
                    key={`${card}-${i}`}
                    card={card}
                    delay={0}
                    animateDeal={false}
                  />
                ))}
              </div>
            </div>
          ) : null}

          {multi ? (
            <div className="border-t border-slate-700/80 pt-2 mt-2.5 space-y-1">
              {winners.slice(1).map((w) => {
                const otherHoles = w.holeCards?.slice(0, 2) ?? [];
                return (
                  <div
                    key={w.seatId}
                    className="flex items-center justify-between gap-2 text-xs"
                  >
                    <div className="min-w-0 flex-1">
                      <p className="text-slate-200 font-medium truncate">
                        {w.displayName}
                        <span className="text-amber-300/90 font-mono tabular-nums">
                          {" "}
                          +{w.amount.toLocaleString()}
                        </span>
                      </p>
                      <p className="text-slate-400 truncate">
                        {winnerDetail(w)}
                      </p>
                    </div>
                    {otherHoles.length > 0 ? (
                      <div className="shrink-0 flex gap-0.5 scale-[0.55] origin-right">
                        {otherHoles.map((card, i) => (
                          <PlayingCard
                            key={`${w.seatId}-${card}-${i}`}
                            card={card}
                            delay={0}
                            animateDeal={false}
                          />
                        ))}
                      </div>
                    ) : null}
                  </div>
                );
              })}
            </div>
          ) : null}
        </div>
      </motion.div>
    </AnimatePresence>
  );
}
