"use client";

import { useSession } from "next-auth/react";
import { useRouter, useParams, useSearchParams } from "next/navigation";
import { useEffect, useState, useCallback, Suspense } from "react";
import Link from "next/link";
import type { NightLedgerEntry, SettleTransfer } from "@poker/protocol";
import { BrandLockup } from "@/components/BrandMark";
import { RecapEmailPreview } from "@/components/RecapEmailPreview";
import { TournamentResultsBody } from "@/components/TournamentResultsBody";
import { useTournamentGameWatch } from "@/hooks/useTournamentGameWatch";
import type { NightRecapStats } from "@/lib/nightRecap";
import {
  clearRecapPreviewHtml,
  readRecapPreviewHtml,
  storeRecapPreviewHtml,
} from "@/lib/recapPreview";
import type { SettleUpMethod } from "@/lib/settleUp";
import type {
  TournamentResultsGame,
  TournamentResultsPlayer,
} from "@/lib/tournamentResults";

interface Tournament {
  id: string;
  name: string;
  status: string;
  buyInCents: number;
  hostUserId: string;
  players: TournamentResultsPlayer[];
  games: TournamentResultsGame[];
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
      const hasFinishedGames = (data.tournament.games ?? []).some(
        (g: { status: string }) => g.status === "FINISHED"
      );
      // Stay on results whenever there is something to show (closed night,
      // just-finished hand, or any completed tournament). Only bounce empty
      // mid-night opens back to the lobby.
      if (
        data.tournament.status !== "FINISHED" &&
        !justFinishedGame &&
        !data.runningGame &&
        !hasFinishedGames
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
  const isClosed = tournament.status === "FINISHED";
  const focusGameNumber = justFinishedGame
    ? parseInt(justFinishedGame, 10)
    : null;

  return (
    <div className="min-h-screen p-6 max-w-lg mx-auto">
      <div className="flex justify-center mb-6">
        <BrandLockup />
      </div>

      <TournamentResultsBody
        name={tournament.name}
        status={tournament.status}
        buyInCents={tournament.buyInCents}
        players={tournament.players}
        games={tournament.games}
        focusGameNumber={focusGameNumber}
        ledger={ledger}
        settleTransfers={settleTransfers}
        settleUpByUserId={settleUpByUserId}
        nightHighlights={nightHighlights}
      />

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
