import { describe, expect, it } from "vitest";
import {
  buildGameStandings,
  selectFinishedGamesForDisplay,
  type TournamentResultsGame,
  type TournamentResultsPlayer,
} from "./tournamentResults";

const players: TournamentResultsPlayer[] = [
  { userId: "a", user: { displayName: "Alice", avatarUrl: null } },
  { userId: "b", user: { displayName: "Bob", avatarUrl: null } },
];

describe("buildGameStandings", () => {
  it("sorts by finish and computes net vs buy-in", () => {
    const game: TournamentResultsGame = {
      id: "g1",
      gameNumber: 1,
      status: "FINISHED",
      prizePoolCents: 4000,
      results: [
        {
          userId: "b",
          finishPosition: 1,
          payoutCents: 4000,
          user: { displayName: "Bob", avatarUrl: null },
        },
        {
          userId: "a",
          finishPosition: 2,
          payoutCents: 0,
          user: { displayName: "Alice", avatarUrl: null },
        },
      ],
    };
    const standings = buildGameStandings(game, players, 2000);
    expect(standings.map((s) => s.userId)).toEqual(["b", "a"]);
    expect(standings[0]!.netCents).toBe(2000);
    expect(standings[1]!.netCents).toBe(-2000);
  });
});

describe("selectFinishedGamesForDisplay", () => {
  const games: TournamentResultsGame[] = [
    {
      id: "g1",
      gameNumber: 1,
      status: "FINISHED",
      prizePoolCents: 2000,
      results: [],
    },
    {
      id: "g2",
      gameNumber: 2,
      status: "FINISHED",
      prizePoolCents: 2000,
      results: [],
    },
    {
      id: "g3",
      gameNumber: 3,
      status: "RUNNING",
      prizePoolCents: 2000,
      results: [],
    },
  ];

  it("lists finished games and focuses a requested number", () => {
    const { finishedGames, latestGame, gamesForStandings } =
      selectFinishedGamesForDisplay(games, 2);
    expect(finishedGames).toHaveLength(2);
    expect(latestGame?.id).toBe("g2");
    expect(gamesForStandings.map((g) => g.id)).toEqual(["g1", "g2"]);
  });

  it("falls back to the first finished game when focus is missing", () => {
    const { latestGame } = selectFinishedGamesForDisplay(games, 99);
    expect(latestGame?.id).toBe("g1");
  });
});
