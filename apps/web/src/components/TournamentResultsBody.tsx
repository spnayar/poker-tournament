import type { NightLedgerEntry, SettleTransfer } from "@poker/protocol";
import {
  hasNightHighlights,
  NightHighlightsPanel,
} from "@/components/NightHighlightsPanel";
import type { NightRecapStats } from "@/lib/nightRecap";
import {
  formatSettleUpMethod,
  SETTLE_UP_DISCLAIMER,
  type SettleUpMethod,
} from "@/lib/settleUp";
import { formatSessionLabel, formatSessionLabelShort } from "@/lib/labels";
import {
  buildGameStandings,
  selectFinishedGamesForDisplay,
  type TournamentResultsGame,
  type TournamentResultsPlayer,
} from "@/lib/tournamentResults";
import { formatCents, getAvatarUrl, LEDGER_DISCLAIMER } from "@/lib/utils";

export type TournamentResultsBodyProps = {
  name: string;
  status: string;
  buyInCents: number;
  players: TournamentResultsPlayer[];
  games: TournamentResultsGame[];
  focusGameNumber?: number | null;
  ledger?: NightLedgerEntry[];
  settleTransfers?: SettleTransfer[];
  settleUpByUserId?: Record<string, SettleUpMethod[]>;
  nightHighlights?: NightRecapStats | null;
  /** Compact chrome for dialogs (no page-sized title stack). */
  compact?: boolean;
};

/**
 * Read-only tournament + night results: per-session places, night settlement,
 * and highlights. Used by the full results page and the dashboard modal.
 */
export function TournamentResultsBody({
  name,
  status,
  buyInCents,
  players,
  games,
  focusGameNumber = null,
  ledger = [],
  settleTransfers = [],
  settleUpByUserId = {},
  nightHighlights = null,
  compact = false,
}: TournamentResultsBodyProps) {
  const isClosed = status === "FINISHED";
  const { finishedGames, latestGame, gamesForStandings } =
    selectFinishedGamesForDisplay(games, focusGameNumber);

  const title = isClosed
    ? "Game Night Complete"
    : latestGame
      ? `${formatSessionLabel(latestGame.gameNumber)} Complete`
      : "Tournament Complete";

  return (
    <div>
      <h2
        className={
          compact
            ? "text-lg font-semibold text-center mb-1"
            : "text-3xl font-bold text-center mb-2"
        }
      >
        {title}
      </h2>
      <p
        className={
          compact
            ? "text-center text-slate-400 text-sm mb-1"
            : "text-center text-slate-400 mb-1"
        }
      >
        {name}
      </p>
      <p
        className={
          compact
            ? "text-center text-amber-400/80 text-xs mb-4"
            : "text-center text-amber-400/80 text-xs mb-8"
        }
      >
        {LEDGER_DISCLAIMER}
      </p>

      {gamesForStandings.length === 0 && (
        <p className="text-center text-slate-400 text-sm mb-4">
          No finished tournaments yet.
        </p>
      )}

      {gamesForStandings.map((game) => {
        const gameStandings =
          players.length > 0
            ? buildGameStandings(game, players, buyInCents)
            : [];
        if (gameStandings.length === 0) return null;
        const focused =
          latestGame != null && game.gameNumber === latestGame.gameNumber;
        return (
          <div
            key={game.id}
            id={`tournament-${game.gameNumber}`}
            className={`bg-slate-900 rounded-xl p-4 border mb-4 ${
              focused ? "border-amber-500/35" : "border-slate-800"
            }`}
          >
            <h3 className="text-sm font-semibold text-slate-400 mb-3">
              {formatSessionLabelShort(game.gameNumber)}
              {game.chopped ? " chopped" : ""} — all players
            </h3>
            <p className="text-xs text-slate-500 mb-3">
              {formatCents(buyInCents)} buy-in · net first, payout labeled
              {game.chopped ? " · no sole winner" : ""}
            </p>
            <div className="space-y-2">
              {gameStandings.map((r) => {
                const chopped = Boolean(game.chopped);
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
        );
      })}

      {ledger.length > 0 && (
        <div className="bg-slate-900 rounded-xl p-4 border border-slate-800 mb-4">
          <h3 className="text-sm font-semibold text-slate-400 mb-3">
            Night settlement
          </h3>
          <p className="text-xs text-slate-500 mb-3">
            Net ledger across all {finishedGames.length} game
            {finishedGames.length === 1 ? "" : "s"} (
            {formatCents(buyInCents)} buy-in each). {SETTLE_UP_DISCLAIMER}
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
              <h4 className="text-xs font-semibold text-slate-500 mb-2">
                Suggested pay-outs
              </h4>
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
    </div>
  );
}
