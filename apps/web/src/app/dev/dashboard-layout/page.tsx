"use client";

/**
 * Visual QA for dashboard two-column layout (stats left / nights right).
 * Not linked from product chrome — open /dev/dashboard-layout locally.
 */

import { PlayStatsPanel } from "@/components/PlayStatsPanel";
import type { PlayerDashboardStats } from "@/lib/playerDashboardStats";

const mockStats: PlayerDashboardStats = {
  career: {
    nightsPlayed: 4,
    sessionsPlayed: 4,
    wins: 1,
    itmCount: 2,
    bestFinish: 1,
    netLedgerCents: -400,
    ledgerRoiPercent: -25,
    handsWon: 42,
    handsDealt: 180,
    flopsSeenPercent: 38,
    biggestPotChips: 12400,
    totalBuyInCents: 1600,
    totalPayoutCents: 1200,
  },
  rivals: {
    biggestNemesis: {
      opponentUserId: "u1",
      displayName: "lukelappin",
      avatarUrl: null,
      nightsTogether: 4,
      sessionsTogether: 4,
      finishesAhead: 1,
      finishesBehind: 3,
      netLedgerEdgeCents: -600,
    },
    easyMoney: null,
  },
  headToHead: [
    {
      opponentUserId: "u1",
      displayName: "lukelappin",
      avatarUrl: null,
      nightsTogether: 4,
      sessionsTogether: 4,
      finishesAhead: 1,
      finishesBehind: 3,
      finishesTied: 0,
      netLedgerEdgeCents: -600,
      myHandsWon: 10,
      theirHandsWon: 18,
    },
    {
      opponentUserId: "u2",
      displayName: "finley",
      avatarUrl: null,
      nightsTogether: 3,
      sessionsTogether: 3,
      finishesAhead: 1,
      finishesBehind: 1,
      finishesTied: 1,
      netLedgerEdgeCents: 0,
      myHandsWon: 8,
      theirHandsWon: 9,
    },
    {
      opponentUserId: "u3",
      displayName: "casey",
      avatarUrl: null,
      nightsTogether: 2,
      sessionsTogether: 2,
      finishesAhead: 0,
      finishesBehind: 0,
      finishesTied: 0,
      netLedgerEdgeCents: 50,
      myHandsWon: 4,
      theirHandsWon: 3,
    },
  ],
};

const nights = [
  "Sun, Nov 15, 2026 Game Night 2",
  "Sat, Nov 14, 2026 Game Night",
  "Fri, Nov 13, 2026",
  "Thu, Nov 5, 2026",
];

export default function DashboardLayoutPreviewPage() {
  return (
    <div className="min-h-screen p-4 sm:p-6 max-w-6xl mx-auto">
      <p className="text-xs text-slate-500 mb-4">
        Dev-only dashboard layout preview — not a live dashboard
      </p>
      <div className="grid lg:grid-cols-2 gap-6 lg:gap-8 items-start">
        <section className="order-2 lg:order-1 min-w-0">
          <PlayStatsPanel playStats={mockStats} ready />
        </section>
        <section className="order-1 lg:order-2 min-w-0 rounded-xl border border-slate-600 bg-slate-800/80 p-4 sm:p-5">
          <div className="flex flex-wrap items-center justify-between gap-2 mb-4">
            <h2 className="text-xl font-semibold">My Game Nights</h2>
            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                className="px-3 sm:px-4 py-2 bg-slate-700 rounded-lg text-sm font-medium"
              >
                Join with Code
              </button>
              <button
                type="button"
                className="px-3 sm:px-4 py-2 bg-emerald-600 rounded-lg text-sm font-medium"
              >
                + Create Game Night
              </button>
            </div>
          </div>
          <div className="space-y-3">
            {nights.map((name) => (
              <div
                key={name}
                className="bg-slate-900 rounded-xl border border-slate-800 p-3.5 sm:p-4"
              >
                <h3 className="font-semibold leading-snug">{name}</h3>
                <p className="text-slate-400 text-sm mt-0.5">
                  Host: Sanjay · $4.00 buy-in · 5,000 chips
                </p>
                <p className="text-slate-400 text-sm mt-1">
                  <span className="inline-block text-xs px-2 py-1 rounded-full bg-slate-700 text-slate-400 mr-2">
                    Closed
                  </span>
                  4/9 players · 1 tournament
                </p>
              </div>
            ))}
          </div>
        </section>
      </div>
    </div>
  );
}
