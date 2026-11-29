"use client";

import { useEffect, useId, useState } from "react";
import type { NightLedgerEntry, SettleTransfer } from "@poker/protocol";
import { TournamentResultsBody } from "@/components/TournamentResultsBody";
import type { NightRecapStats } from "@/lib/nightRecap";
import type { SettleUpMethod } from "@/lib/settleUp";
import type {
  TournamentResultsGame,
  TournamentResultsPlayer,
} from "@/lib/tournamentResults";

type LoadedTournament = {
  id: string;
  name: string;
  status: string;
  buyInCents: number;
  players: TournamentResultsPlayer[];
  games: TournamentResultsGame[];
};

export type TournamentResultsModalProps = {
  open: boolean;
  tournamentId: string | null;
  /** When set, highlight that finished tournament session. */
  focusGameNumber?: number | null;
  onClose: () => void;
};

/**
 * Dashboard My Game Nights → Results: show places / settlement in a dialog
 * without leaving the dashboard.
 */
export function TournamentResultsModal({
  open,
  tournamentId,
  focusGameNumber = null,
  onClose,
}: TournamentResultsModalProps) {
  const titleId = useId();
  const [tournament, setTournament] = useState<LoadedTournament | null>(null);
  const [ledger, setLedger] = useState<NightLedgerEntry[]>([]);
  const [settleTransfers, setSettleTransfers] = useState<SettleTransfer[]>([]);
  const [settleUpByUserId, setSettleUpByUserId] = useState<
    Record<string, SettleUpMethod[]>
  >({});
  const [nightHighlights, setNightHighlights] =
    useState<NightRecapStats | null>(null);
  const [loadError, setLoadError] = useState("");
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    if (!open || !tournamentId) {
      setTournament(null);
      setLedger([]);
      setSettleTransfers([]);
      setSettleUpByUserId({});
      setNightHighlights(null);
      setLoadError("");
      setLoading(false);
      return;
    }

    let cancelled = false;
    setLoading(true);
    setLoadError("");
    setTournament(null);

    fetch(`/api/tournaments/${tournamentId}`)
      .then(async (res) => {
        const data = await res.json().catch(() => ({}));
        if (!res.ok) {
          throw new Error(data.error || "Could not load results");
        }
        if (cancelled) return;
        setTournament(data.tournament as LoadedTournament);
        setLedger(data.ledger ?? []);
        setSettleTransfers(data.settleTransfers ?? []);
        setSettleUpByUserId(data.settleUpByUserId ?? {});
        setNightHighlights(data.nightHighlights ?? null);
      })
      .catch((err: unknown) => {
        if (!cancelled) {
          setLoadError(
            err instanceof Error ? err.message : "Could not load results"
          );
        }
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, [open, tournamentId]);

  useEffect(() => {
    if (!open) return;
    function onKeyDown(event: KeyboardEvent) {
      if (event.key === "Escape") onClose();
    }
    window.addEventListener("keydown", onKeyDown);
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      window.removeEventListener("keydown", onKeyDown);
      document.body.style.overflow = prevOverflow;
    };
  }, [open, onClose]);

  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-[60] flex items-end sm:items-center justify-center p-3 bg-slate-950/75"
      onClick={onClose}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        className="w-full max-w-lg max-h-[85vh] overflow-y-auto rounded-2xl border border-slate-700 bg-slate-950 p-5 shadow-xl"
        onClick={(event) => event.stopPropagation()}
      >
        <div className="flex items-start justify-between gap-3 mb-3">
          <h2 id={titleId} className="sr-only">
            Tournament results
          </h2>
          <button
            type="button"
            onClick={onClose}
            className="ml-auto text-sm text-slate-400 hover:text-slate-200"
          >
            Close
          </button>
        </div>

        {loading && (
          <p className="text-center text-slate-400 py-8">Loading results…</p>
        )}

        {loadError && (
          <p className="text-sm text-red-400 mb-3" role="alert">
            {loadError}
          </p>
        )}

        {!loading && tournament && (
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
            compact
          />
        )}
      </div>
    </div>
  );
}
