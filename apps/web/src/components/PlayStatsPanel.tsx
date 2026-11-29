"use client";

import { formatCents, getAvatarUrl, LEDGER_DISCLAIMER } from "@/lib/utils";
import type {
  H2HFinishHeat,
  PlayerDashboardStats,
  RivalHighlight,
} from "@/lib/playerDashboardStats";
import {
  h2hFinishHeat,
  MIN_RIVAL_NIGHTS_TOGETHER,
} from "@/lib/playerDashboardStats";

function formatFinish(place: number): string {
  if (place === 1) return "1st";
  if (place === 2) return "2nd";
  if (place === 3) return "3rd";
  return `${place}th`;
}

function formatChips(n: number): string {
  return n.toLocaleString("en-US");
}

function ledgerSign(cents: number): string {
  const formatted = formatCents(cents);
  return cents > 0 ? `+${formatted}` : formatted;
}

function rivalSupportLine(row: RivalHighlight, kind: "nemesis" | "easy"): string {
  const nights = `${row.nightsTogether} night${row.nightsTogether === 1 ? "" : "s"}`;
  if (kind === "nemesis") {
    return `${nights} · ahead of you ${row.finishesBehind}–${row.finishesAhead} · ${ledgerSign(row.netLedgerEdgeCents)} ledger`;
  }
  return `${nights} · you ahead ${row.finishesAhead}–${row.finishesBehind} · ${ledgerSign(row.netLedgerEdgeCents)} ledger`;
}

function heatLabelClass(heat: H2HFinishHeat): string {
  if (heat.direction === "ahead") return "text-emerald-400";
  if (heat.direction === "behind") return "text-red-400";
  return "text-slate-400";
}

function H2HHeatCue({ heat }: { heat: H2HFinishHeat }) {
  const myPct = Math.round(heat.myShare * 100);
  const theirPct = 100 - myPct;
  const barOpacity =
    heat.direction === "none" || heat.direction === "even"
      ? 0.35
      : 0.45 + heat.intensity * 0.55;

  return (
    <div
      className="shrink-0 flex flex-col items-end gap-1 min-w-[5.5rem]"
      aria-label={heat.ariaLabel}
      title={heat.ariaLabel}
    >
      <span
        className={`text-[11px] font-semibold leading-none tracking-wide ${heatLabelClass(heat)}`}
      >
        {heat.label}
      </span>
      <div
        className="h-1.5 w-[5.5rem] rounded-full overflow-hidden bg-slate-800 flex"
        style={{ opacity: barOpacity }}
        aria-hidden="true"
      >
        <span
          className="h-full bg-emerald-500"
          style={{ width: `${myPct}%` }}
        />
        <span
          className="h-full bg-red-400"
          style={{ width: `${theirPct}%` }}
        />
      </div>
    </div>
  );
}

function RivalCard({
  label,
  hint,
  row,
  kind,
  emptyCopy,
}: {
  label: string;
  hint: string;
  row: RivalHighlight | null;
  kind: "nemesis" | "easy";
  emptyCopy: string;
}) {
  return (
    <div className="rounded-lg border border-slate-800 bg-slate-950/50 px-3 py-3">
      <p className="text-xs font-semibold uppercase tracking-wide text-slate-400">
        {label}
      </p>
      <p className="text-[11px] text-slate-500 mt-0.5">{hint}</p>
      {row ? (
        <div className="mt-3 flex items-center gap-3">
          <img
            src={getAvatarUrl(row.displayName, row.avatarUrl)}
            alt=""
            className="w-10 h-10 rounded-full bg-slate-800 shrink-0"
          />
          <div className="min-w-0">
            <p className="font-medium text-slate-100 truncate">
              {row.displayName}
            </p>
            <p className="text-slate-500 text-xs truncate">
              {rivalSupportLine(row, kind)}
            </p>
          </div>
        </div>
      ) : (
        <p className="mt-3 text-slate-500 text-sm">{emptyCopy}</p>
      )}
    </div>
  );
}

type Props = {
  playStats: PlayerDashboardStats | null;
  /** True after the dashboard fetch finished. */
  ready: boolean;
};

export function PlayStatsPanel({ playStats, ready }: Props) {
  if (!ready) {
    return (
      <section className="mb-8 rounded-xl border border-slate-800 bg-slate-900/60 px-5 py-6">
        <p className="text-slate-500 text-sm">Loading your play stats…</p>
      </section>
    );
  }

  if (!playStats || playStats.career.sessionsPlayed === 0) {
    return (
      <section className="mb-8 rounded-xl border border-dashed border-slate-700 bg-slate-900/40 px-5 py-8 text-center">
        <h2 className="text-lg font-semibold text-slate-100">Your play</h2>
        <p className="mt-2 text-slate-400 text-sm max-w-md mx-auto">
          No finished nights yet. Host or join a game night — your ledger
          results, hands, and head-to-heads will show up here.
        </p>
        <p className="mt-3 text-amber-400/70 text-xs">{LEDGER_DISCLAIMER}</p>
      </section>
    );
  }

  const { career, headToHead, rivals } = playStats;
  const netColor =
    career.netLedgerCents > 0
      ? "text-emerald-400"
      : career.netLedgerCents < 0
        ? "text-red-400"
        : "text-slate-200";
  const rivalEmpty = `Need ${MIN_RIVAL_NIGHTS_TOGETHER}+ shared nights with a clear ledger edge.`;

  return (
    <section className="mb-8 rounded-xl border border-slate-800 bg-slate-900 px-5 py-5 sm:px-6 sm:py-6">
      <div className="flex flex-col gap-1 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h2 className="text-lg font-semibold text-slate-100">Your play</h2>
          <p className="text-slate-400 text-sm mt-0.5">
            {career.nightsPlayed} night{career.nightsPlayed === 1 ? "" : "s"} ·{" "}
            {career.wins} win{career.wins === 1 ? "" : "s"}
            {career.bestFinish != null && (
              <>
                {" "}
                · best finish{" "}
                <span className="text-amber-300 font-mono font-semibold">
                  {formatFinish(career.bestFinish)}
                </span>
              </>
            )}
          </p>
        </div>
        <div className="mt-3 sm:mt-0 sm:text-right">
          <p className={`text-2xl font-semibold font-mono tabular-nums ${netColor}`}>
            {ledgerSign(career.netLedgerCents)}
          </p>
          <p className="text-slate-400 text-xs mt-0.5">
            ledger net
            {career.ledgerRoiPercent != null && (
              <>
                {" "}
                ·{" "}
                <span className="text-amber-300/90 font-mono">
                  {career.ledgerRoiPercent > 0 ? "+" : ""}
                  {career.ledgerRoiPercent}% ROI
                </span>
              </>
            )}
          </p>
        </div>
      </div>

      <dl className="mt-5 grid grid-cols-2 sm:grid-cols-4 gap-x-4 gap-y-4 border-t border-slate-800 pt-4">
        <div>
          <dt className="text-slate-500 text-xs uppercase tracking-wide">
            Hands won
          </dt>
          <dd className="mt-1 font-mono text-slate-100 tabular-nums">
            {career.handsWon}
            {career.handsDealt > 0 && (
              <span className="text-slate-500 text-sm">
                {" "}
                / {career.handsDealt}
              </span>
            )}
          </dd>
        </div>
        <div>
          <dt className="text-slate-500 text-xs uppercase tracking-wide">
            Flops seen
          </dt>
          <dd className="mt-1 font-mono text-slate-100 tabular-nums">
            {career.flopsSeenPercent != null
              ? `${career.flopsSeenPercent}%`
              : "—"}
          </dd>
        </div>
        <div>
          <dt className="text-slate-500 text-xs uppercase tracking-wide">
            Biggest pot
          </dt>
          <dd className="mt-1 font-mono text-amber-300 tabular-nums">
            {career.biggestPotChips != null
              ? `${formatChips(career.biggestPotChips)}`
              : "—"}
          </dd>
        </div>
        <div>
          <dt className="text-slate-500 text-xs uppercase tracking-wide">
            Buy-ins in
          </dt>
          <dd className="mt-1 font-mono text-slate-100 tabular-nums">
            {formatCents(career.totalBuyInCents)}
          </dd>
        </div>
      </dl>

      <p className="mt-3 text-amber-400/70 text-xs">{LEDGER_DISCLAIMER}</p>

      <div className="mt-6 border-t border-slate-800 pt-5">
        <h3 className="text-sm font-semibold text-slate-200">Club rivals</h3>
        <p className="text-slate-500 text-xs mt-0.5 mb-3">
          Ranked by ledger edge across shared nights (tracking only — not cash).
        </p>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <RivalCard
            label="Biggest Nemesis"
            hint="Worst ledger edge vs you"
            row={rivals.biggestNemesis}
            kind="nemesis"
            emptyCopy={rivalEmpty}
          />
          <RivalCard
            label="Easy Money"
            hint="Best ledger edge for you"
            row={rivals.easyMoney}
            kind="easy"
            emptyCopy={rivalEmpty}
          />
        </div>
      </div>

      {headToHead.length > 0 && (
        <div className="mt-6 border-t border-slate-800 pt-5">
          <h3 className="text-sm font-semibold text-slate-200">
            Head-to-head
          </h3>
          <p className="text-slate-500 text-xs mt-0.5 mb-3">
            Who finished ahead more often across nights you shared. Heat is
            finish record only — ledger stays tracking-only elsewhere.
          </p>
          <ul className="divide-y divide-slate-800/80">
            {headToHead.slice(0, 8).map((row) => {
              const heat = h2hFinishHeat(row);
              const aheadLabel =
                row.finishesAhead === row.finishesBehind
                  ? row.finishesAhead + row.finishesBehind === 0
                    ? "no decided finishes"
                    : "even finishes"
                  : row.finishesAhead > row.finishesBehind
                    ? `ahead ${row.finishesAhead}–${row.finishesBehind}`
                    : `behind ${row.finishesBehind}–${row.finishesAhead}`;

              return (
                <li
                  key={row.opponentUserId}
                  className="flex items-center gap-3 py-3 first:pt-0"
                >
                  <img
                    src={getAvatarUrl(row.displayName, row.avatarUrl)}
                    alt=""
                    className="w-9 h-9 rounded-full bg-slate-800 shrink-0"
                  />
                  <div className="min-w-0 flex-1">
                    <p className="font-medium text-slate-100 truncate">
                      {row.displayName}
                    </p>
                    <p className="text-slate-500 text-xs truncate">
                      {row.nightsTogether} night
                      {row.nightsTogether === 1 ? "" : "s"} · {aheadLabel}
                      {row.myHandsWon + row.theirHandsWon > 0 && (
                        <>
                          {" "}
                          · hands {row.myHandsWon}–{row.theirHandsWon}
                        </>
                      )}
                    </p>
                  </div>
                  <H2HHeatCue heat={heat} />
                </li>
              );
            })}
          </ul>
        </div>
      )}
    </section>
  );
}
