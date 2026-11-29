"use client";

import { useSession } from "next-auth/react";
import { useRouter, useParams, useSearchParams } from "next/navigation";
import { useEffect, useState, useCallback, Suspense } from "react";
import Link from "next/link";
import { formatCents, getAvatarUrl, LEDGER_DISCLAIMER } from "@/lib/utils";
import { BrandLockup } from "@/components/BrandMark";
import type { NightLedgerEntry, SettleTransfer } from "@poker/protocol";
import { normalizeGamePayouts } from "@poker/protocol";
import { useTournamentGameWatch } from "@/hooks/useTournamentGameWatch";
import { formatSessionLabel, formatSessionLabelShort } from "@/lib/labels";
import {
  formatSettleUpMethod,
  SETTLE_UP_DISCLAIMER,
  type SettleUpMethod,
} from "@/lib/settleUp";
import { RecapEmailPreview } from "@/components/RecapEmailPreview";
import {
  hasNightHighlights,
  NightHighlightsPanel,
} from "@/components/NightHighlightsPanel";
import type { NightRecapStats } from "@/lib/nightRecap";
import {
  clearRecapPreviewHtml,
  readRecapPreviewHtml,
  storeRecapPreviewHtml,
} from "@/lib/recapPreview";

interface GameResult {
  userId: string;
  finishPosition: number;
  payoutCents: number;
  user: { displayName: string; avatarUrl: string | null };
}

interface TournamentPlayer {
  userId: string;
  user: {
    displayName: string;
    avatarUrl: string | null;
    settleUpMethods?: SettleUpMethod[];
  };
}

interface Game {
  id: string;
  gameNumber: number;
  status: string;
  prizePoolCents: number;
  chopped?: boolean;
  results: GameResult[];
}

interface Tournament {
  id: string;
  name: string;
  status: string;
  buyInCents: number;
  hostUserId: string;
  players: TournamentPlayer[];
  games: Game[];
}

interface GameStanding {
  userId: string;
  displayName: string;
  avatarUrl: string | null;
  finishPosition: number;
  payoutCents: number;
  netCents: number;
}

function buildGameStandings(
  game: Game,
  players: TournamentPlayer[],
  buyInCents: number
): GameStanding[] {
  const rosterUserIds = players.map((p) => p.userId);
  const normalized = normalizeGamePayouts(
    game.prizePoolCents,
    game.results.map((r) => ({
      userId: r.userId,
      finishPosition: r.finishPosition,
      payoutCents: r.payoutCents,
    })),
    rosterUserIds
  );
  const payoutByUser = new Map(normalized.map((r) => [r.userId, r.payoutCents]));
  const positionByUser = new Map(
    game.results.map((r) => [r.userId, r.finishPosition])
  );

  return players
    .map((p) => {
      const payoutCents = payoutByUser.get(p.userId) ?? 0;
      const finishPosition =
        positionByUser.get(p.userId) ?? players.length;
      return {
        userId: p.userId,
        displayName: p.user.displayName,
        avatarUrl: p.user.avatarUrl,
        finishPosition,
        payoutCents,
        netCents: payoutCents - buyInCents,
      };
    })
    .sort((a, b) => a.finishPosition - b.finishPosition);
}

function ResultsContent() {
  const { data: session, status } = useSession();
  const router = useRouter();
  const params = useParams();
  const searchParams = useSearchParams();
  const id = params.id as string;
  const justFinishedGame = searchParams.get("game");

  const [tournament, setTournament] = useState<Tournament | null>(null);
  const [ledger, setLedger] = useState<NightLedgerEntry[]>([]);
  const [settleTransfers, setSettleTransfers] = useState<SettleTransfer[]>([]);
  const [settleUpByUserId, setSettleUpByUserId] = useState<
    Record<string, SettleUpMethod[]>
  >({});
  const [actionLoading, setActionLoading] = useState(false);
  const [recapPreviewHtml, setRecapPreviewHtml] = useState<string | null>(null);
  const [nightHighlights, setNightHighlights] =
    useState<NightRecapStats | null>(null);

  const waitingForNextGame =
    status === "authenticated" &&
    tournament !== null &&
    tournament.status !== "FINISHED" &&
    !tournament.games.some((g) => g.status === "RUNNING");

  useTournamentGameWatch(id, session?.user?.gameToken, waitingForNextGame);

  const load = useCallback(async () => {
    const res = await fetch(`/api/tournaments/${id}`);
    const data = await res.json();
    if (res.ok) {
      setTournament(data.tournament);
      setLedger(data.ledger ?? []);
      setSettleTransfers(data.settleTransfers ?? []);
      setSettleUpByUserId(data.settleUpByUserId ?? {});
      setNightHighlights(data.nightHighlights ?? null);
      if (
        data.tournament.status !== "FINISHED" &&
        !justFinishedGame &&
        !data.runningGame
      ) {
        router.replace(`/tournament/${id}`);
      }
    }
  }, [id, justFinishedGame, router]);

  useEffect(() => {
    if (status === "unauthenticated") router.push("/login");
  }, [status, router]);

  useEffect(() => {
    if (status === "authenticated") load();
  }, [status, load]);

  useEffect(() => {
    setRecapPreviewHtml(readRecapPreviewHtml(id));
  }, [id]);

  async function startAnother() {
    setActionLoading(true);
    // Open only — host Randomize seats & dealer on the table for a fresh shuffle.
    const res = await fetch(`/api/tournaments/${id}`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action: "open" }),
    });
    if (res.ok) router.push(`/tournament/${id}/table`);
    setActionLoading(false);
  }

  async function closeNight() {
    setActionLoading(true);
    const res = await fetch(`/api/tournaments/${id}`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action: "close" }),
    });
    const data = await res.json().catch(() => ({}));
    if (res.ok) {
      const preview =
        typeof data?.recap?.previewHtml === "string"
          ? data.recap.previewHtml
          : null;
      if (preview) {
        storeRecapPreviewHtml(id, preview);
        setRecapPreviewHtml(preview);
      }
      await load();
      router.replace(`/tournament/${id}/results`);
    }
    setActionLoading(false);
  }

  if (!tournament) {
    return (
      <div className="min-h-screen flex items-center justify-center">
        <p className="text-slate-400">Loading results...</p>
      </div>
    );
  }

  const isHost = session?.user?.id === tournament.hostUserId;
  const finishedGames = tournament.games.filter((g) => g.status === "FINISHED");
  const latestGame = justFinishedGame
    ? finishedGames.find((g) => g.gameNumber === parseInt(justFinishedGame, 10))
    : finishedGames[0];
  const isClosed = tournament.status === "FINISHED";
  const gameStandings =
    latestGame && tournament.players.length > 0
      ? buildGameStandings(
          latestGame,
          tournament.players,
          tournament.buyInCents
        )
      : [];

  return (
    <div className="min-h-screen p-6 max-w-lg mx-auto">
      <div className="flex justify-center mb-6">
        <BrandLockup />
      </div>
      <h1 className="text-3xl font-bold text-center mb-2">
        {isClosed
          ? "Game Night Complete"
          : latestGame
            ? `${formatSessionLabel(latestGame.gameNumber)} Complete`
            : "Tournament Complete"}
      </h1>
      <p className="text-center text-slate-400 mb-1">{tournament.name}</p>
      <p className="text-center text-amber-400/80 text-xs mb-8">
        {LEDGER_DISCLAIMER}
      </p>

      {latestGame && gameStandings.length > 0 && (
        <div className="bg-slate-900 rounded-xl p-4 border border-slate-800 mb-6">
          <h2 className="text-sm font-semibold text-slate-400 mb-3">
            {formatSessionLabelShort(latestGame.gameNumber)}
            {latestGame.chopped ? " chopped" : ""} — all players
          </h2>
          <p className="text-xs text-slate-500 mb-3">
            {formatCents(tournament.buyInCents)} buy-in · net first, payout labeled
            {latestGame.chopped ? " · no sole winner" : ""}
          </p>
          <div className="space-y-2">
            {gameStandings.map((r) => {
              const chopped = Boolean(latestGame.chopped);
              const highlightWinner = !chopped && r.finishPosition === 1;
              return (
                <div
                  key={r.userId}
                  className={`flex items-center gap-3 p-3 rounded-lg border ${
                    highlightWinner
                      ? "bg-amber-500/10 border-amber-500/30"
                      : "bg-slate-900 border-slate-800"
                  }`}
                >
                  <span className="text-lg font-bold text-slate-500 w-8">
                    {chopped ? "·" : `#${r.finishPosition}`}
                  </span>
                  <img
                    src={getAvatarUrl(r.displayName, r.avatarUrl)}
                    alt=""
                    className="w-10 h-10 rounded-full"
                  />
                  <div className="flex-1 min-w-0">
                    <p className="font-semibold truncate">{r.displayName}</p>
                    <p className="text-xs text-slate-500">
                      {chopped ? "Chop share" : "Payout"}{" "}
                      {formatCents(r.payoutCents)}
                    </p>
                  </div>
                  <p
                    className={`font-mono font-semibold shrink-0 ${
                      r.netCents >= 0 ? "text-emerald-400" : "text-red-400"
                    }`}
                  >
                    {r.netCents >= 0 ? "+" : ""}
                    {formatCents(r.netCents)}
                  </p>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {ledger.length > 0 && (
        <div className="bg-slate-900 rounded-xl p-4 border border-slate-800 mb-6">
          <h2 className="text-sm font-semibold text-slate-400 mb-3">
            Night settlement
          </h2>
          <p className="text-xs text-slate-500 mb-3">
            Net ledger across all {finishedGames.length} game
            {finishedGames.length === 1 ? "" : "s"} (
            {formatCents(tournament.buyInCents)} buy-in each).{" "}
            {SETTLE_UP_DISCLAIMER}
          </p>
          <div className="space-y-2">
            {ledger.map((row) => {
              const methods = settleUpByUserId[row.userId] ?? [];
              return (
                <div
                  key={row.userId}
                  className="py-2 border-b border-slate-800 last:border-0"
                >
                  <div className="flex justify-between items-center">
                    <div>
                      <p className="font-medium">{row.displayName}</p>
                      <p className="text-xs text-slate-500">
                        Paid {formatCents(row.totalBuyInCents)} · Won{" "}
                        {formatCents(row.totalPayoutCents)}
                      </p>
                    </div>
                    <p
                      className={`font-mono font-semibold ${
                        row.netCents >= 0 ? "text-emerald-400" : "text-red-400"
                      }`}
                    >
                      {row.netCents >= 0 ? "+" : ""}
                      {formatCents(row.netCents)}
                    </p>
                  </div>
                  {row.netCents > 0 && (
                    <p className="text-xs text-amber-400/90 mt-1">
                      {methods.length > 0
                        ? `How to pay ${row.displayName}: ${methods.map(formatSettleUpMethod).join(" · ")}`
                        : `${row.displayName} hasn't set a settle-up method yet`}
                    </p>
                  )}
                </div>
              );
            })}
          </div>
          {settleTransfers.length > 0 && (
            <div className="mt-4 pt-3 border-t border-slate-800">
              <h3 className="text-xs font-semibold text-slate-500 mb-2">
                Suggested pay-outs
              </h3>
              <ul className="space-y-1 text-sm text-slate-300">
                {settleTransfers.map((t) => (
                  <li key={`${t.fromUserId}-${t.toUserId}-${t.amountCents}`}>
                    <span className="font-medium text-slate-100">
                      {t.fromDisplayName}
                    </span>{" "}
                    →{" "}
                    <span className="font-medium text-slate-100">
                      {t.toDisplayName}
                    </span>{" "}
                    <span className="font-mono text-amber-400">
                      {formatCents(t.amountCents)}
                    </span>
                  </li>
                ))}
              </ul>
            </div>
          )}
        </div>
      )}

      {hasNightHighlights(nightHighlights) && nightHighlights && (
        <NightHighlightsPanel stats={nightHighlights} />
      )}

      {finishedGames.length > 1 && (
        <div className="bg-slate-900 rounded-xl p-4 border border-slate-800 mb-6">
          <h2 className="text-sm font-semibold text-slate-400 mb-3">
            All tournaments tonight
          </h2>
          <div className="space-y-2 text-sm">
            {finishedGames.map((game) => {
              if (game.chopped) {
                return (
                  <div
                    key={game.id}
                    className="flex justify-between py-1 border-b border-slate-800 last:border-0"
                  >
                    <span>{formatSessionLabelShort(game.gameNumber)}</span>
                    <span className="text-slate-400">chopped</span>
                  </div>
                );
              }
              const winner = game.results.find((r) => r.finishPosition === 1);
              return (
                <div
                  key={game.id}
                  className="flex justify-between py-1 border-b border-slate-800 last:border-0"
                >
                  <span>{formatSessionLabelShort(game.gameNumber)}</span>
                  <span className="text-slate-400">
                    {winner?.user.displayName} · net{" "}
                    {formatCents(
                      (winner?.payoutCents ?? 0) - tournament.buyInCents
                    )}{" "}
                    (payout {formatCents(winner?.payoutCents ?? 0)})
                  </span>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {!isClosed && isHost && (
        <div className="flex flex-col gap-3 mb-4">
          <button
            onClick={startAnother}
            disabled={actionLoading}
            className="w-full py-3 bg-amber-600 hover:bg-amber-500 rounded-lg font-semibold disabled:opacity-50"
          >
            Play Another Tournament
          </button>
          <button
            onClick={closeNight}
            disabled={actionLoading}
            className="w-full py-3 bg-slate-800 hover:bg-slate-700 border border-slate-700 rounded-lg font-medium disabled:opacity-50"
          >
            End Game Night
          </button>
        </div>
      )}

      {!isClosed && !isHost && (
        <p className="text-center text-slate-400 text-sm mb-4">
          Waiting for the host to start another tournament or end the game night… you&apos;ll
          join the table automatically.
        </p>
      )}

      {isClosed && recapPreviewHtml && (
        <RecapEmailPreview
          html={recapPreviewHtml}
          onDismiss={() => {
            clearRecapPreviewHtml(id);
            setRecapPreviewHtml(null);
          }}
        />
      )}

      <Link
        href={isClosed ? "/dashboard" : `/tournament/${id}`}
        className="block text-center py-3 bg-emerald-600 hover:bg-emerald-500 rounded-lg font-semibold"
      >
        {isClosed ? "Back to Dashboard" : "Back to Lobby"}
      </Link>
    </div>
  );
}

export default function ResultsPage() {
  return (
    <Suspense
      fallback={
        <div className="min-h-screen flex items-center justify-center">
          <p className="text-slate-400">Loading...</p>
        </div>
      }
    >
      <ResultsContent />
    </Suspense>
  );
}
