/** Stored codes are 4–8 characters. New codes are 8; older 4-character codes stay valid. */
export const JOIN_CODE_MIN_LENGTH = 4;
export const JOIN_CODE_MAX_LENGTH = 8;

export function normalizeJoinCode(raw: string | null | undefined): string | null {
  const code = (raw ?? "").trim().toUpperCase().replace(/[^A-Z0-9]/g, "");
  if (code.length < JOIN_CODE_MIN_LENGTH || code.length > JOIN_CODE_MAX_LENGTH) {
    return null;
  }
  return code;
}

export function joinCodeFormatError(): string {
  return `Join code must be ${JOIN_CODE_MIN_LENGTH}–${JOIN_CODE_MAX_LENGTH} characters`;
}

export function joinPath(code: string): string {
  return `/join/${encodeURIComponent(code)}`;
}

export type JoinNightState = {
  status: "LOBBY" | "RUNNING" | "FINISHED" | string;
  hasRunningGame: boolean;
  alreadyJoined: boolean;
  isFull: boolean;
  /** Table is open but host has not locked seats yet — new players may still join. */
  preDealJoinOpen?: boolean;
};

export type JoinNightDecision =
  | {
      ok: true;
      alreadyJoined: boolean;
      destination: "lobby" | "table" | "results";
    }
  | { ok: false; error: string; status: number };

export function decideJoinNight(state: JoinNightState): JoinNightDecision {
  if (state.alreadyJoined) {
    if (state.status === "FINISHED") {
      return { ok: true, alreadyJoined: true, destination: "results" };
    }
    if (state.hasRunningGame) {
      return { ok: true, alreadyJoined: true, destination: "table" };
    }
    return { ok: true, alreadyJoined: true, destination: "lobby" };
  }

  if (state.status === "FINISHED") {
    return { ok: false, error: "This game night has ended", status: 400 };
  }
  if (state.isFull) {
    return { ok: false, error: "Game night is full", status: 400 };
  }

  // Mid-tournament: sit at the table with no chips; next tourney auto-seats.
  // Pre-deal / open table: sit with a stack. Otherwise lobby.
  if (state.hasRunningGame) {
    return { ok: true, alreadyJoined: false, destination: "table" };
  }

  return {
    ok: true,
    alreadyJoined: false,
    destination: "lobby",
  };
}

export function tournamentPath(
  id: string,
  destination: "lobby" | "table" | "results"
): string {
  if (destination === "table") return `/tournament/${id}/table`;
  if (destination === "results") return `/tournament/${id}/results`;
  return `/tournament/${id}`;
}

/** Where a member already in the night should go from the dashboard. */
export function resumeNightDestination(opts: {
  status: string;
  hasRunningGame: boolean;
}): "lobby" | "table" | "results" {
  const decision = decideJoinNight({
    status: opts.status,
    hasRunningGame: opts.hasRunningGame,
    alreadyJoined: true,
    isFull: false,
  });
  return decision.ok ? decision.destination : "lobby";
}

export function resumeNightCtaLabel(
  destination: "lobby" | "table" | "results"
): string {
  if (destination === "table") return "Return to table";
  if (destination === "results") return "View results";
  return "Return to lobby";
}

export function isLiveGameNight(status: string): boolean {
  return status === "LOBBY" || status === "RUNNING";
}

export type JoinPreview = {
  name: string;
  hostDisplayName: string;
  buyInCents: number;
  status: string;
  joinCode: string;
  playerCount: number;
  maxPlayers: number;
};

/** Public join preview must never include hole cards, emails, or other players' private fields. */
export function publicJoinPreview(opts: {
  name: string;
  hostDisplayName: string;
  buyInCents: number;
  status: string;
  joinCode: string;
  playerCount: number;
  maxPlayers: number;
}): JoinPreview {
  return {
    name: opts.name,
    hostDisplayName: opts.hostDisplayName,
    buyInCents: opts.buyInCents,
    status: opts.status,
    joinCode: opts.joinCode,
    playerCount: opts.playerCount,
    maxPlayers: opts.maxPlayers,
  };
}
