"use client";

/**
 * Visual QA surface for live-table polish (seat pods + single-row action bar).
 * Not linked from product chrome — open /dev/table-polish locally.
 */

import { useLayoutEffect, useMemo, useRef, useState } from "react";
import { PokerTable } from "@/components/table/PokerTable";
import { ActionPanel } from "@/components/table/ActionPanel";
import { ActionLogPanel } from "@/components/table/ActionLogPanel";
import { HandResultOverlay } from "@/components/table/HandResultOverlay";
import { DealNextHandBar } from "@/components/table/DealNextHandBar";
import { tableHeroAlignOffsets } from "@/lib/tableHeroAlign";
import type {
  HandResult,
  LegalActions,
  SeatPublic,
  ShownHand,
} from "@poker/protocol";

const ME = "hero-user";

function mockSeats(count: number): SeatPublic[] {
  const names = [
    "You",
    "Alex",
    "Blake",
    "Casey",
    "Drew",
    "Eden",
    "Finley",
  ];
  return Array.from({ length: count }, (_, i) => {
    const isMe = i === 0;
    return {
      seatId: i,
      userId: isMe ? ME : `u-${i}`,
      displayName: names[i] ?? `P${i}`,
      avatarUrl: null,
      chipCount: 5000 - i * 250,
      betThisRound: i === 2 ? 150 : i === 0 ? 50 : 0,
      totalBet: i === 2 ? 150 : i === 0 ? 50 : 0,
      folded: i === 5,
      allIn: false,
      eliminated: false,
      awaitingNextTournament: false,
      // Seat 4 Away-in-hand (still has cards); seat 5 folded (no cards, grey).
      away: i === 4,
      skipped: i === 4,
      skipReason: i === 4 ? "host" : null,
      isDealer: i === 0,
      isSmallBlind: i === 1,
      isBigBlind: i === 2,
      lastAction: i === 2 ? "Raise 150" : i === 5 ? "Fold" : i === 1 ? "Call 50" : null,
    } satisfies SeatPublic;
  });
}

const raiseLegal: LegalActions = {
  canFold: true,
  canCheck: false,
  canCall: true,
  callAmount: 100,
  canBet: false,
  minBet: 0,
  canRaise: true,
  minRaise: 100,
  minRaiseTo: 200,
  maxRaise: 5050,
  canAllIn: true,
  allInAmount: 4950,
};

export default function TablePolishPreviewPage() {
  const [seatCount, setSeatCount] = useState(7);
  const [preview, setPreview] = useState<"betting" | "showdown">("betting");
  const tableAlignRef = useRef<HTMLDivElement>(null);
  const footerContentRef = useRef<HTMLDivElement>(null);
  const footerRef = useRef<HTMLDivElement>(null);
  const seats = useMemo(() => mockSeats(seatCount), [seatCount]);
  const showdownShown: ShownHand[] = [
    {
      seatId: 0,
      holeCards: ["5s", "8c"],
      // Engine best-five: pair grouped first, then kickers by rank.
      bestHand: ["5s", "5d", "Jc", "9c", "8c"],
    },
    {
      seatId: 2,
      holeCards: ["Kh", "7h"],
      bestHand: ["Kh", "Kd", "7h", "7c", "Ah"],
    },
  ];
  const showdownResult: HandResult = {
    handNumber: 12,
    totalAwarded: 900,
    winners: [
      {
        seatId: 0,
        displayName: "Sanjay",
        avatarUrl: null,
        amount: 400,
        potIndex: 0,
        handName: "Pair, 5's",
      },
    ],
    shownCards: showdownShown,
  };
  const shownCards: ShownHand[] =
    preview === "showdown" ? showdownShown : [];
  const heroCards = preview === "showdown" ? ["5s", "8c"] : ["2c", "2d"];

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
  }, [preview, seatCount]);

  const [log] = useState(() => [
    {
      id: 1,
      seatId: -1,
      displayName: "",
      avatarUrl: null,
      action: "Hand #11",
      street: "hand",
      handNumber: 11,
    },
    {
      id: 2,
      seatId: 1,
      displayName: "Alex",
      avatarUrl: null,
      action: "SB 25",
      street: "preflop",
      handNumber: 11,
    },
    {
      id: 3,
      seatId: 2,
      displayName: "Blake",
      avatarUrl: null,
      action: "BB 50",
      street: "preflop",
      handNumber: 11,
    },
    {
      id: 4,
      seatId: 0,
      displayName: "You",
      avatarUrl: null,
      action: "Raise 150",
      street: "preflop",
      handNumber: 11,
    },
    {
      id: 5,
      seatId: 1,
      displayName: "Alex",
      avatarUrl: null,
      action: "Fold",
      street: "preflop",
      handNumber: 11,
    },
    {
      id: 6,
      seatId: 2,
      displayName: "Blake",
      avatarUrl: null,
      action: "Call 100",
      street: "preflop",
      handNumber: 11,
    },
    {
      id: 7,
      seatId: -2,
      displayName: "",
      avatarUrl: null,
      action: "Flop",
      street: "flop",
      handNumber: 11,
      cards: ["Qh", "9c", "2d"],
    },
    {
      id: 8,
      seatId: 2,
      displayName: "Blake",
      avatarUrl: null,
      action: "Check",
      street: "flop",
      handNumber: 11,
    },
    {
      id: 9,
      seatId: 0,
      displayName: "You",
      avatarUrl: null,
      action: "Bet 200",
      street: "flop",
      handNumber: 11,
    },
    {
      id: 10,
      seatId: 2,
      displayName: "Blake",
      avatarUrl: null,
      action: "Fold",
      street: "flop",
      handNumber: 11,
    },
    {
      id: 11,
      seatId: 0,
      displayName: "You",
      avatarUrl: null,
      action: "Wins 450",
      street: "showdown",
      handNumber: 11,
    },
    {
      id: 12,
      seatId: -1,
      displayName: "",
      avatarUrl: null,
      action: "Hand #12",
      street: "hand",
      handNumber: 12,
    },
    {
      id: 13,
      seatId: 1,
      displayName: "Alex",
      avatarUrl: null,
      action: "SB 25",
      street: "preflop",
      handNumber: 12,
    },
    {
      id: 14,
      seatId: 2,
      displayName: "Blake",
      avatarUrl: null,
      action: "BB 50",
      street: "preflop",
      handNumber: 12,
    },
    {
      id: 15,
      seatId: 0,
      displayName: "You",
      avatarUrl: null,
      action: "Call 50",
      street: "preflop",
      handNumber: 12,
    },
    {
      id: 16,
      seatId: -2,
      displayName: "",
      avatarUrl: null,
      action: "Flop",
      street: "flop",
      handNumber: 12,
      cards: ["Ah", "Kd", "7c"],
    },
    {
      id: 17,
      seatId: 1,
      displayName: "Alex",
      avatarUrl: null,
      action: "Check",
      street: "flop",
      handNumber: 12,
    },
    {
      id: 18,
      seatId: 2,
      displayName: "Blake",
      avatarUrl: null,
      action: "Bet 75",
      street: "flop",
      handNumber: 12,
    },
  ]);

  return (
    <div className="table-play-shell p-2 sm:p-3 flex flex-col min-h-0">
      <div className="flex items-center gap-2 mb-1 shrink-0 text-xs text-slate-400">
        <span className="text-slate-200 font-semibold">Table polish preview</span>
        <label className="flex items-center gap-1">
          Seats
          <select
            className="bg-slate-800 border border-slate-600 rounded px-1 py-0.5"
            value={seatCount}
            onChange={(e) => setSeatCount(Number(e.target.value))}
          >
            {[2, 3, 4, 5, 6, 7].map((n) => (
              <option key={n} value={n}>
                {n}
              </option>
            ))}
          </select>
        </label>
        <label className="flex items-center gap-1">
          Preview
          <select
            className="bg-slate-800 border border-slate-600 rounded px-1 py-0.5"
            value={preview}
            onChange={(e) =>
              setPreview(e.target.value as "betting" | "showdown")
            }
          >
            <option value="betting">Betting</option>
            <option value="showdown">Showdown</option>
          </select>
        </label>
        <span className="text-slate-500 truncate">
          Dev-only mock — not a live table
        </span>
      </div>

      <div className="flex-1 flex flex-col lg:flex-row gap-2 sm:gap-3 items-stretch justify-center max-w-7xl mx-auto w-full min-h-0 overflow-visible pb-[3.25rem]">
        <div className="flex-1 flex flex-col min-w-0 min-h-0 overflow-visible">
          <div className="flex-1 flex flex-col lg:flex-row gap-2 sm:gap-3 items-stretch min-h-0 overflow-hidden">
            <div className="flex-[1.4] flex items-center justify-center min-w-0 min-h-0 overflow-visible max-lg:min-h-[52dvh] max-lg:flex-[1.7]">
              <div
                ref={tableAlignRef}
                className="relative w-full h-full max-w-3xl max-h-full pb-5 sm:pb-8 overflow-visible"
              >
                <PokerTable
                  seats={seats}
                  board={
                    preview === "showdown"
                      ? ["5d", "2h", "9c", "Jc", "3d"]
                      : ["Ah", "Kd", "7c", "Ts"]
                  }
                  pots={[
                    {
                      amount: preview === "showdown" ? 400 : 450,
                      eligibleSeatIds: seats.map((s) => s.seatId),
                    },
                  ]}
                  totalPot={preview === "showdown" ? 400 : 450}
                  myUserId={ME}
                  myCards={heroCards}
                  shownCards={shownCards}
                  viewerSeatId={0}
                  dealerSeat={0}
                  currentActorSeat={preview === "showdown" ? null : 0}
                  phase={preview === "showdown" ? "hand-complete" : "turn"}
                  animateDeal={false}
                  actionDeadlineAt={
                    preview === "showdown" ? null : Date.now() + 18000
                  }
                  serverNow={Date.now()}
                  winningSeatIds={preview === "showdown" ? [0] : []}
                />
                {preview === "showdown" ? (
                  <HandResultOverlay
                    result={showdownResult}
                    shownCards={showdownShown}
                    dealSlot={
                      <DealNextHandBar
                        dealerName="You"
                        canDeal
                        pending={false}
                        onDeal={() => undefined}
                        isViewerDealer
                        embedded
                      />
                    }
                  />
                ) : null}
              </div>
            </div>
            <ActionLogPanel
              actionLog={log}
              currentActorSeat={preview === "showdown" ? null : 0}
              handNumber={12}
              visibleBoard={
                preview === "showdown"
                  ? ["Ah", "Kd", "7c", "2s", "9h"]
                  : ["Ah", "Kd", "7c", "Ts", undefined]
              }
              hideAwards={false}
            />
          </div>
        </div>
      </div>

      {preview !== "showdown" ? (
        <div
          ref={footerRef}
          className="fixed bottom-0 inset-x-0 z-40 border-t border-slate-700/50 bg-slate-950/97 shadow-[0_-6px_20px_rgba(0,0,0,0.4)]"
        >
          <div
            ref={footerContentRef}
            className="max-w-7xl mx-auto px-2 py-1 safe-area-pb"
          >
            <ActionPanel
              legal={raiseLegal}
              onAction={() => undefined}
              totalPot={450}
              bigBlind={50}
              actionDeadlineAt={Date.now() + 18000}
              serverNow={Date.now()}
            />
          </div>
        </div>
      ) : null}
    </div>
  );
}
