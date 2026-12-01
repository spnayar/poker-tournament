"use client";

import { motion } from "framer-motion";
import {
  formatRankDisplay,
  suitFaceColorClass,
  suitSymbol as suitGlyph,
} from "@/lib/cardDisplay";
import {
  COMMUNITY_FLIP_DURATION_SEC,
  HOLE_CARD_DEAL_DURATION_SEC,
} from "./tableAnimation";

const CARD_CLASS =
  "w-11 h-[3.85rem] sm:w-14 sm:h-20 rounded-md sm:rounded-lg shadow-md sm:shadow-lg flex flex-col items-center justify-center select-none";

interface PlayingCardProps {
  card?: string;
  faceDown?: boolean;
  className?: string;
  delay?: number;
  animateDeal?: boolean;
  variant?: "hole" | "community";
}

/** Bold filled suit icons — clearer than unicode at hole/community sizes. */
function SuitMark({
  suit,
  className = "",
}: {
  suit: string;
  className?: string;
}) {
  const label = suitGlyph(suit);
  const svgClass = `block shrink-0 ${className}`;

  switch (suit) {
    case "h":
      return (
        <svg viewBox="0 0 24 24" className={svgClass} aria-hidden focusable="false">
          <path
            fill="currentColor"
            d="M12 21.35l-1.45-1.32C5.4 15.36 2 12.28 2 8.5 2 5.42 4.42 3 7.5 3c1.74 0 3.41.81 4.5 2.09C13.09 3.81 14.76 3 16.5 3 19.58 3 22 5.42 22 8.5c0 3.78-3.4 6.86-8.55 11.54L12 21.35z"
          />
        </svg>
      );
    case "d":
      return (
        <svg viewBox="0 0 24 24" className={svgClass} aria-hidden focusable="false">
          <path fill="currentColor" d="M12 2.2L21.8 12 12 21.8 2.2 12z" />
        </svg>
      );
    case "s":
      return (
        <svg viewBox="0 0 24 24" className={svgClass} aria-hidden focusable="false">
          <path
            fill="currentColor"
            d="M12 2C8.2 7.2 4 10.4 4 14.2A4.6 4.6 0 0 0 8.6 18.8c1.1 0 2-.4 2.7-1V21.5h1.4V17.8c.7.6 1.6 1 2.7 1A4.6 4.6 0 0 0 20 14.2C20 10.4 15.8 7.2 12 2z"
          />
        </svg>
      );
    case "c":
      // Wider classic club (three fat lobes + stem) — prior path looked skinny/chick-like.
      return (
        <svg viewBox="0 0 24 24" className={svgClass} aria-hidden focusable="false">
          <path
            fill="currentColor"
            d="M12 2.2c-2.35 0-4.25 1.9-4.25 4.25 0 .55.11 1.08.3 1.56A4.35 4.35 0 0 0 3.4 12.3c0 2.4 1.95 4.35 4.35 4.35.9 0 1.74-.28 2.44-.75V18.6H7.3v1.7h9.4v-1.7h-2.9v-2.7c.7.47 1.54.75 2.44.75 2.4 0 4.35-1.95 4.35-4.35a4.35 4.35 0 0 0-4.65-4.29c.19-.48.3-1.01.3-1.56C16.25 4.1 14.35 2.2 12 2.2z"
          />
        </svg>
      );
    default:
      return (
        <span className={`leading-none font-black ${className}`} aria-hidden>
          {label}
        </span>
      );
  }
}

function CardBack({ className = "" }: { className?: string }) {
  return (
    <div
      className={`${CARD_CLASS} bg-gradient-to-br from-emerald-800 via-slate-800 to-slate-950 border-2 border-emerald-600/70 ${className}`}
    >
      <div className="w-6 h-9 sm:w-8 sm:h-12 rounded border border-amber-400/25" />
    </div>
  );
}

/** Compact face-down back for mid-hand opponent seats — true small size, no scale transform. */
export function MiniCardBack({ className = "" }: { className?: string }) {
  return (
    <div
      className={`w-3 h-4 sm:w-3.5 sm:h-[1.15rem] rounded-[2px] bg-gradient-to-br from-emerald-800 via-slate-800 to-slate-950 border border-emerald-600/70 shadow-sm ${className}`}
      aria-hidden
    />
  );
}

function CardFace({
  card,
  className = "",
}: {
  card: string;
  className?: string;
}) {
  const rank = formatRankDisplay(card[0]!);
  const suit = card[1]!;
  const colorClass = suitFaceColorClass(suit);
  // "10" is two glyphs — tighten on mobile so it still fits w-11 cards.
  const rankSize =
    rank === "10"
      ? "text-sm sm:text-lg tracking-tight"
      : "text-lg sm:text-xl";

  return (
    <div
      className={`${CARD_CLASS} bg-slate-50 border border-slate-300/90 gap-0.5 sm:gap-1 ${className}`}
      aria-label={`${rank} of ${suitGlyph(suit)}`}
    >
      <span
        className={`${rankSize} font-black leading-none tabular-nums ${colorClass}`}
      >
        {rank}
      </span>
      <SuitMark
        suit={suit}
        className={`w-7 h-7 sm:w-9 sm:h-9 ${colorClass}`}
      />
    </div>
  );
}

export function PlayingCard({
  card,
  faceDown = false,
  className = "",
  delay = 0,
  animateDeal = true,
  variant = "hole",
}: PlayingCardProps) {
  const reducedMotion =
    typeof window !== "undefined" &&
    window.matchMedia("(prefers-reduced-motion: reduce)").matches;

  // Hole-card deal is skipped after the first table update; board runouts always flip.
  const skipAnimation =
    reducedMotion || (variant !== "community" && !animateDeal);

  if (variant === "community" && card && !faceDown) {
    if (skipAnimation) {
      return <CardFace card={card} className={className} />;
    }

    return (
      <div
        className={`relative ${className}`}
        style={{
          width: "var(--card-w, 2.75rem)",
          height: "var(--card-h, 3.85rem)",
          perspective: "900px",
        }}
      >
        <motion.div
          key={card}
          className="absolute inset-0"
          style={{ transformStyle: "preserve-3d" }}
          initial={{ rotateY: 180 }}
          animate={{ rotateY: 0 }}
          transition={{
            delay,
            duration: COMMUNITY_FLIP_DURATION_SEC,
            ease: [0.4, 0, 0.2, 1],
          }}
        >
          <div
            className="absolute inset-0"
            style={{ backfaceVisibility: "hidden", transform: "rotateY(180deg)" }}
          >
            <CardBack />
          </div>
          <div
            className="absolute inset-0"
            style={{ backfaceVisibility: "hidden" }}
          >
            <CardFace card={card} />
          </div>
        </motion.div>
      </div>
    );
  }

  if (faceDown || !card) {
    if (variant === "community" && !card) {
      return (
        <div
          className={`w-11 h-[3.85rem] sm:w-14 sm:h-20 ${className}`}
          aria-hidden
        />
      );
    }

    return (
      <motion.div
        initial={skipAnimation ? false : { scale: 0, rotateY: 180 }}
        animate={{ scale: 1, rotateY: 0 }}
        transition={{ delay, duration: HOLE_CARD_DEAL_DURATION_SEC }}
        className={className}
      >
        <CardBack />
      </motion.div>
    );
  }

  return (
    <motion.div
      initial={skipAnimation ? false : { scale: 0, rotateY: 90 }}
      animate={{ scale: 1, rotateY: 0 }}
      transition={{ delay, duration: HOLE_CARD_DEAL_DURATION_SEC }}
      className={className}
    >
      <CardFace card={card} />
    </motion.div>
  );
}

