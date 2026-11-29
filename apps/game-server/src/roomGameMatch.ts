/**
 * True when an in-memory room belongs to the current RUNNING game.
 * A prior finished (or racing) room must not be reused — each tourney in a
 * night needs a fresh seat shuffle + dealer pick.
 */
export function roomMatchesRunningGame(
  room: { gameNumber: number; gameId: string },
  runningGame: { gameNumber: number; id: string }
): boolean {
  return (
    room.gameNumber === runningGame.gameNumber && room.gameId === runningGame.id
  );
}
