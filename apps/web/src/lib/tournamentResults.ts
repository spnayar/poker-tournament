import { normalizeGamePayouts } from "@poker/protocol";

export type TournamentResultRow = {
  userId: string;
  finishPosition: number;
  payoutCents: number;
  user: { displayName: string; avatarUrl: string | null };
};

export type TournamentResultsPlayer = {
  userId: string;
  user: {
    displayName: string;
    avatarUrl: string | null;
  };
};

export type TournamentResultsGame = {
  id: string;
  gameNumber: number;
  status: string;
  prizePoolCents: number;
  chopped?: boolean;
  results: TournamentResultRow[];
};

export type GameStanding = {
  userId: string;
  displayName: string;
  avatarUrl: string | null;
  finishPosition: number;
  payoutCents: number;
  netCents: number;
};

/** Places + payout/net for one finished tournament session. */
export function buildGameStandings(
  game: TournamentResultsGame,
  players: TournamentResultsPlayer[],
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

/** Finished games to show, optionally focusing a specific game number first. */
export function selectFinishedGamesForDisplay(
  games: TournamentResultsGame[],
  focusGameNumber: number | null
): {
  finishedGames: TournamentResultsGame[];
  latestGame: TournamentResultsGame | undefined;
  gamesForStandings: TournamentResultsGame[];
} {
  const finishedGames = games.filter((g) => g.status === "FINISHED");
  const latestGame =
    focusGameNumber != null && Number.isFinite(focusGameNumber)
      ? finishedGames.find((g) => g.gameNumber === focusGameNumber) ??
        finishedGames[0]
      : finishedGames[0];
  const gamesForStandings =
    finishedGames.length > 0
      ? finishedGames
      : latestGame
        ? [latestGame]
        : [];
  return { finishedGames, latestGame, gamesForStandings };
}
