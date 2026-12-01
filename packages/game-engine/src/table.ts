import type {
  ActionLogEntry,
  Card,
  HandResult,
  LegalActions,
  PlayerAction,
  PotLayer,
  SeatPublic,
  SkipReason,
  TablePhase,
  TableState,
} from "@poker/protocol";
import { getBlindLevelAt, type BlindLevel } from "@poker/protocol";
import { newShuffledDeck } from "./deck";
import {
  evaluateHand,
  findPotWinners,
  splitPotAmount,
} from "./handEval";
import {
  buildSidePots,
  liveTablePots,
  splitLivePots,
  totalPotAmount,
  uncalledReturnsFromPots,
  type PlayerContribution,
} from "./sidePots";
import {
  cloneTableFunStats,
  compareFiveCardHands,
  emptyTableFunStats,
  type TableFunStats,
} from "./funStats";

type WinnerRow = HandResult["winners"][number];

/** Merge multi-pot awards for the same seat into one showdown win line. */
function coalesceWinnerRows(rows: WinnerRow[]): WinnerRow[] {
  const bySeat = new Map<number, WinnerRow>();
  const order: number[] = [];
  for (const row of rows) {
    const existing = bySeat.get(row.seatId);
    if (existing) {
      existing.amount += row.amount;
      if (row.handName) existing.handName = row.handName;
      if (row.potIndex < existing.potIndex) existing.potIndex = row.potIndex;
    } else {
      bySeat.set(row.seatId, { ...row });
      order.push(row.seatId);
    }
  }
  return order.map((seatId) => bySeat.get(seatId)!);
}

export interface TablePlayer {
  seatId: number;
  userId: string;
  displayName: string;
  avatarUrl: string | null;
  chips: number;
  holeCards: Card[];
  folded: boolean;
  allIn: boolean;
  betThisRound: number;
  totalBet: number;
  hasActed: boolean;
  eliminated: boolean;
  /**
   * Mid-tournament joiner: seated with 0 chips, not dealt this game.
   * Next tournament createRoomFromDb seats them with a full stack.
   */
  awaitingNextTournament: boolean;
  lastAction: string | null;
  /** Sit-out: still dealt/blinds; auto check or fold when action lands. */
  skipped: boolean;
  skipReason: SkipReason | null;
}

export interface TableConfig {
  tournamentId: string;
  startingChips: number;
  blindLevels: BlindLevel[];
}

export interface TableEvent {
  type:
    | "deal"
    | "reveal"
    | "chips"
    | "state"
    | "handResult"
    | "cardsShown"
    | "elimination";
  payload: unknown;
}

export class TableEngine {
  private players: Map<number, TablePlayer> = new Map();
  private deck: Card[] = [];
  private board: Card[] = [];
  private phase: TablePhase = "waiting";
  private dealerSeat = 0;
  private skipNextDealerMove = false;
  /**
   * Host confirmed roster: seats + dealer were randomized. First hand waits for
   * the dealer to deal (no auto-deal on randomize).
   */
  private seatingReady = false;
  private currentActorSeat: number | null = null;
  private smallBlind = 25;
  private bigBlind = 50;
  private blindLevel = 0;
  private handNumber = 0;
  private currentBet = 0;
  private lastRaiseSize = 0;
  private lastFullRaiseTo = 0;
  private bettingComplete = false;
  private eliminationOrder: number[] = [];
  private config: TableConfig;
  private pendingEvents: TableEvent[] = [];
  private actionLog: ActionLogEntry[] = [];
  private actionLogId = 0;
  /** Blind seats posted for the current hand (stable even after folds). */
  private postedSbSeat: number | null = null;
  private postedBbSeat: number | null = null;
  private resolvingSkipped = false;
  /** Last seat to bet/raise (or aggressive all-in) this hand — must show when called. */
  private lastAggressorSeat: number | null = null;
  /** True when this hand ended via all-in runout (no further betting). */
  private pendingAllInRunout = false;
  /** Pot layers from the last showdown / fold-win, kept after bets reset. */
  private lastAwardedPots: PotLayer[] = [];
  /**
   * Last completed hand result (fold-win or showdown). Kept through
   * hand-complete so winners can optionally show cards before the next deal.
   */
  private lastHandResult: HandResult | null = null;
  /** Fun-fact counters for night recap (seat-keyed). */
  private funStats: TableFunStats = emptyTableFunStats();

  constructor(config: TableConfig) {
    this.config = config;
    const first = getBlindLevelAt(config.blindLevels, 0);
    this.smallBlind = first.sb;
    this.bigBlind = first.bb;
  }

  addPlayer(
    seatId: number,
    userId: string,
    displayName: string,
    avatarUrl: string | null,
    chips: number,
    opts?: { awaitingNextTournament?: boolean }
  ): void {
    const awaitingNextTournament = opts?.awaitingNextTournament === true;
    this.players.set(seatId, {
      seatId,
      userId,
      displayName,
      avatarUrl,
      chips: awaitingNextTournament ? 0 : chips,
      holeCards: [],
      folded: false,
      allIn: false,
      betThisRound: 0,
      totalBet: 0,
      hasActed: false,
      eliminated: false,
      awaitingNextTournament,
      lastAction: null,
      skipped: false,
      skipReason: null,
    });
  }

  /** Host remove / leave before the next tournament starts. */
  removePlayer(userId: string): boolean {
    for (const [seatId, player] of this.players) {
      if (player.userId !== userId) continue;
      this.players.delete(seatId);
      if (this.currentActorSeat === seatId) this.currentActorSeat = null;
      this.eliminationOrder = this.eliminationOrder.filter((id) => id !== seatId);
      this.emitState();
      return true;
    }
    return false;
  }

  /**
   * Refresh display name / avatar from the user profile without touching chips
   * or hole cards. Used so live seats stay in sync with profile picks.
   * Returns true when any seated player changed.
   */
  syncPlayerIdentities(
    identities: Iterable<{
      userId: string;
      displayName: string;
      avatarUrl: string | null;
    }>
  ): boolean {
    const byUser = new Map(
      [...identities].map((row) => [row.userId, row] as const)
    );
    let changed = false;
    for (const player of this.players.values()) {
      const next = byUser.get(player.userId);
      if (!next) continue;
      if (player.displayName !== next.displayName) {
        player.displayName = next.displayName;
        changed = true;
      }
      if (player.avatarUrl !== next.avatarUrl) {
        player.avatarUrl = next.avatarUrl;
        changed = true;
      }
    }
    return changed;
  }

  /** First unused seat id in `[0, maxPlayers)`, or null if full. */
  findOpenSeat(maxPlayers: number): number | null {
    const max = Math.max(0, Math.floor(maxPlayers));
    for (let seatId = 0; seatId < max; seatId++) {
      if (!this.players.has(seatId)) return seatId;
    }
    return null;
  }

  hasPlayer(userId: string): boolean {
    for (const p of this.players.values()) {
      if (p.userId === userId) return true;
    }
    return false;
  }

  isSeatingReady(): boolean {
    return this.seatingReady;
  }

  /**
   * Shuffle who sits where. Only before the first hand and before seating is
   * locked by {@link prepareTournamentStart}.
   */
  randomizeSeatOrder(): boolean {
    if (this.phase !== "waiting" || this.handNumber !== 0 || this.seatingReady) {
      return false;
    }
    const seatIds = this.getSeatIds();
    if (seatIds.length < 2) return false;

    const roster = seatIds.map((id) => this.players.get(id)!);
    for (let i = roster.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      const tmp = roster[i]!;
      roster[i] = roster[j]!;
      roster[j] = tmp;
    }

    this.players.clear();
    for (let i = 0; i < seatIds.length; i++) {
      const seatId = seatIds[i]!;
      const player = roster[i]!;
      player.seatId = seatId;
      this.players.set(seatId, player);
    }
    this.emitState();
    return true;
  }

  /**
   * Host ready: randomize seat order + dealer button, lock seating. Does not deal.
   */
  prepareTournamentStart(): boolean {
    if (this.phase !== "waiting" || this.handNumber !== 0) return false;
    if (this.seatingReady) return true;
    const active = this.getActiveSeats();
    if (active.length < 2) return false;
    this.randomizeSeatOrder();
    this.randomizeDealerButton();
    this.seatingReady = true;
    this.emitState();
    return true;
  }

  /** Players still in the tournament (not busted). All-in players count until eliminated. */
  getActivePlayerCount(): number {
    return [...this.players.values()].filter((p) => !p.eliminated).length;
  }

  getSeatIds(): number[] {
    return [...this.players.keys()].sort((a, b) => a - b);
  }

  getHoleCards(seatId: number): Card[] {
    return this.players.get(seatId)?.holeCards ?? [];
  }

  isSkipped(seatId: number): boolean {
    return this.players.get(seatId)?.skipped === true;
  }

  getSkipReason(seatId: number): SkipReason | null {
    return this.players.get(seatId)?.skipReason ?? null;
  }

  /**
   * Mark a player as sitting out (or clear sit-out). When enabling, immediately
   * auto-acts if they are the current actor.
   * Host sits are sticky: a later disconnect/timeout skip will not overwrite them.
   */
  setSkipped(
    seatId: number,
    skipped: boolean,
    reason: SkipReason = "host"
  ): boolean {
    const player = this.players.get(seatId);
    if (!player || player.eliminated) return false;

    if (!skipped) {
      if (!player.skipped && player.skipReason === null) return true;
      player.skipped = false;
      player.skipReason = null;
      this.emitState();
      return true;
    }

    if (player.skipped) {
      if (reason === "host" && player.skipReason !== "host") {
        player.skipReason = "host";
        this.resolveSkippedActors();
        this.emitState();
        return true;
      }
      this.resolveSkippedActors();
      return true;
    }

    player.skipped = true;
    player.skipReason = reason;
    this.resolveSkippedActors();
    this.emitState();
    return true;
  }

  /**
   * While the current actor is skipped, check (if free) or fold until a live
   * actor is found or the betting round/street advances.
   */
  resolveSkippedActors(): void {
    if (this.resolvingSkipped) return;
    this.resolvingSkipped = true;
    try {
      let guard = 0;
      while (guard++ < 64) {
        const seatId = this.currentActorSeat;
        if (seatId === null) break;
        const player = this.players.get(seatId);
        if (!player?.skipped || player.folded || player.allIn || player.eliminated) {
          break;
        }
        const toCall = this.currentBet - player.betThisRound;
        const ok = this.applyAction(
          seatId,
          toCall === 0 ? { type: "check" } : { type: "fold" },
          { sitOut: true, skipReason: player.skipReason }
        );
        if (!ok) break;
      }
    } finally {
      this.resolvingSkipped = false;
    }
  }

  /**
   * Action-timer expiry: check if free, otherwise fold. Does NOT sit the
   * player out — they are dealt back into the next hand normally.
   */
  applyActionTimeout(seatId: number): boolean {
    if (this.currentActorSeat !== seatId) return false;
    const player = this.players.get(seatId);
    if (!player || player.folded || player.allIn || player.eliminated) {
      return false;
    }
    if (player.skipped) {
      this.resolveSkippedActors();
      return true;
    }
    const toCall = this.currentBet - player.betThisRound;
    return this.applyAction(
      seatId,
      toCall === 0 ? { type: "check" } : { type: "fold" },
      { timeout: true }
    );
  }

  toSnapshot(): import("./snapshot.js").TableSnapshot {
    return {
      config: { ...this.config },
      players: [...this.players.values()].map((p) => ({
        ...p,
        holeCards: [...p.holeCards],
      })),
      deck: [...this.deck],
      board: [...this.board],
      phase: this.phase,
      dealerSeat: this.dealerSeat,
      skipNextDealerMove: this.skipNextDealerMove,
      seatingReady: this.seatingReady,
      currentActorSeat: this.currentActorSeat,
      smallBlind: this.smallBlind,
      bigBlind: this.bigBlind,
      blindLevel: this.blindLevel,
      handNumber: this.handNumber,
      currentBet: this.currentBet,
      lastRaiseSize: this.lastRaiseSize,
      lastFullRaiseTo: this.lastFullRaiseTo,
      eliminationOrder: [...this.eliminationOrder],
      actionLog: [...this.actionLog],
      actionLogId: this.actionLogId,
      postedSbSeat: this.postedSbSeat,
      postedBbSeat: this.postedBbSeat,
      lastAwardedPots: this.lastAwardedPots.map((p) => ({
        amount: p.amount,
        eligibleSeatIds: [...p.eligibleSeatIds],
        contributorCount: p.contributorCount,
      })),
      lastHandResult: this.lastHandResult
        ? {
            ...this.lastHandResult,
            winners: this.lastHandResult.winners.map((w) => ({ ...w })),
            shownCards: this.lastHandResult.shownCards.map((s) => ({
              ...s,
              holeCards: [...s.holeCards],
              bestHand: [...s.bestHand],
            })),
          }
        : null,
      funStats: cloneTableFunStats(this.funStats),
    };
  }

  static fromSnapshot(snapshot: import("./snapshot.js").TableSnapshot): TableEngine {
    const table = new TableEngine(snapshot.config);
    table.restoreFromSnapshot(snapshot);
    return table;
  }

  private restoreFromSnapshot(snapshot: import("./snapshot.js").TableSnapshot): void {
    this.players = new Map(
      snapshot.players.map((p) => [
        p.seatId,
        {
          ...p,
          holeCards: [...p.holeCards],
          awaitingNextTournament: p.awaitingNextTournament ?? false,
          skipped: p.skipped ?? false,
          skipReason: p.skipReason ?? (p.skipped ? "host" : null),
        },
      ])
    );
    this.deck = [...snapshot.deck];
    this.board = [...snapshot.board];
    this.phase = snapshot.phase;
    this.dealerSeat = snapshot.dealerSeat;
    this.skipNextDealerMove = snapshot.skipNextDealerMove ?? false;
    this.seatingReady =
      snapshot.seatingReady ??
      (snapshot.handNumber > 0 || snapshot.phase !== "waiting");
    this.currentActorSeat = snapshot.currentActorSeat;
    this.smallBlind = snapshot.smallBlind;
    this.bigBlind = snapshot.bigBlind;
    this.blindLevel = snapshot.blindLevel;
    this.handNumber = snapshot.handNumber;
    this.currentBet = snapshot.currentBet;
    this.lastRaiseSize = snapshot.lastRaiseSize;
    this.lastFullRaiseTo = snapshot.lastFullRaiseTo;
    this.eliminationOrder = [...snapshot.eliminationOrder];
    this.actionLog = [...snapshot.actionLog];
    this.actionLogId = snapshot.actionLogId;
    this.postedSbSeat = snapshot.postedSbSeat ?? null;
    this.postedBbSeat = snapshot.postedBbSeat ?? null;
    this.lastAwardedPots = (snapshot.lastAwardedPots ?? []).map((p) => ({
      amount: p.amount,
      eligibleSeatIds: [...p.eligibleSeatIds],
      contributorCount: p.contributorCount,
    }));
    this.lastHandResult = snapshot.lastHandResult
      ? {
          ...snapshot.lastHandResult,
          winners: snapshot.lastHandResult.winners.map((w) => ({ ...w })),
          shownCards: snapshot.lastHandResult.shownCards.map((s) => ({
            ...s,
            holeCards: [...s.holeCards],
            bestHand: [...s.bestHand],
          })),
        }
      : null;
    this.funStats = snapshot.funStats
      ? cloneTableFunStats(snapshot.funStats)
      : emptyTableFunStats();
    this.pendingEvents = [];
  }

  /** Aggregated fun-fact stats for this table (seat-keyed). */
  getFunStats(): TableFunStats {
    return cloneTableFunStats(this.funStats);
  }

  drainEvents(): TableEvent[] {
    const events = [...this.pendingEvents];
    this.pendingEvents = [];
    return events;
  }

  startHand(): boolean {
    const activeSeats = this.getActiveSeats();
    if (activeSeats.length < 2) return false;
    // Dealing locks seating even if host ready was skipped (unit tests / recovery).
    if (this.handNumber === 0) {
      this.seatingReady = true;
    }

    this.handNumber++;
    this.appendHandHeader();

    this.deck = newShuffledDeck();
    this.board = [];
    this.phase = "dealing";
    this.currentBet = 0;
    this.lastRaiseSize = this.bigBlind;
    this.lastFullRaiseTo = this.bigBlind;
    this.bettingComplete = false;
    this.lastAwardedPots = [];
    this.lastHandResult = null;
    this.lastAggressorSeat = null;
    this.pendingAllInRunout = false;

    for (const p of this.players.values()) {
      if (p.eliminated) {
        // Stay seated as Out watchers — clear leftover cards from the busting hand.
        p.holeCards = [];
        p.folded = false;
        p.allIn = false;
        p.betThisRound = 0;
        p.totalBet = 0;
        p.hasActed = false;
        p.lastAction = null;
        continue;
      }
      if (p.chips > 0) {
        p.holeCards = [];
        p.folded = false;
        p.allIn = false;
        p.betThisRound = 0;
        p.totalBet = 0;
        p.hasActed = false;
        p.lastAction = null;
      }
    }

    if (this.skipNextDealerMove) {
      this.skipNextDealerMove = false;
    } else {
      this.moveDealerButton(activeSeats);
    }
    this.postBlinds(activeSeats);
    this.dealHoleCards(activeSeats);

    this.phase = "preflop";
    this.currentBet = this.bigBlind;
    this.startBettingRound();
    return true;
  }

  private getActiveSeats(): number[] {
    return [...this.players.values()]
      .filter(
        (p) => !p.eliminated && !p.awaitingNextTournament && p.chips > 0
      )
      .map((p) => p.seatId)
      .sort((a, b) => a - b);
  }

  private getHandSeats(): number[] {
    return [...this.players.values()]
      .filter(
        (p) => !p.eliminated && !p.awaitingNextTournament && !p.folded
      )
      .map((p) => p.seatId)
      .sort((a, b) => a - b);
  }

  /** Next active seat clockwise on the table ring (skips empty/busted seats). */
  private nextActiveSeatClockwise(
    fromSeat: number,
    activeSeats: number[]
  ): number {
    if (activeSeats.length === 0) return fromSeat;
    const ring = this.getSeatIds();
    const startIdx = ring.indexOf(fromSeat);
    const begin = startIdx === -1 ? 0 : startIdx;
    for (let i = 1; i <= ring.length; i++) {
      const candidate = ring[(begin + i) % ring.length]!;
      if (activeSeats.includes(candidate)) return candidate;
    }
    return activeSeats[0]!;
  }

  private blindSeatsForDealer(
    dealer: number,
    activeSeats: number[]
  ): { sb: number; bb: number } {
    const sb =
      activeSeats.length === 2
        ? dealer
        : this.nextActiveSeatClockwise(dealer, activeSeats);
    const bb = this.nextActiveSeatClockwise(sb, activeSeats);
    return { sb, bb };
  }

  private moveDealerButton(activeSeats: number[]): void {
    this.dealerSeat = this.nextActiveSeatClockwise(
      this.dealerSeat,
      activeSeats
    );
  }

  /** Pick a random active seat as dealer when a new tournament session begins. */
  randomizeDealerButton(activeSeats?: number[]): void {
    const seats = activeSeats ?? this.getActiveSeats();
    if (seats.length === 0) return;
    const pick = seats[Math.floor(Math.random() * seats.length)]!;
    this.dealerSeat = pick;
    this.skipNextDealerMove = true;
  }

  /** Who should deal the next hand right now (first hand uses the button). */
  getDealSeat(): number | null {
    const activeSeats = this.getActiveSeats();
    if (activeSeats.length < 2) return null;
    if (this.phase === "waiting" && this.handNumber === 0) {
      return this.seatingReady ? this.dealerSeat : null;
    }
    if (this.phase === "hand-complete") {
      return this.getNextDealerSeat();
    }
    return null;
  }

  /**
   * Apply a scheduled blind increase before a new hand.
   * Defaults to +1 level; host jumps pass an explicit structure index.
   */
  applyScheduledBlindIncrease(toLevelIndex?: number): boolean {
    const target = toLevelIndex ?? this.blindLevel + 1;
    if (
      !Number.isInteger(target) ||
      target <= this.blindLevel ||
      target > this.config.blindLevels.length - 1
    ) {
      return false;
    }
    this.blindLevel = target;
    const blinds = getBlindLevelAt(this.config.blindLevels, this.blindLevel);
    this.smallBlind = blinds.sb;
    this.bigBlind = blinds.bb;
    return true;
  }

  /** Who will have the button if the next hand is dealt now. */
  getNextDealerSeat(): number | null {
    const activeSeats = this.getActiveSeats();
    if (activeSeats.length < 2) return null;
    return this.nextActiveSeatClockwise(this.dealerSeat, activeSeats);
  }

  /**
   * Next seat in ascending (clockwise) order within `seatsInOrder`.
   * If `seat` is absent (e.g. just folded), still advances from that seat id
   * on the table ring so action never jumps to the lowest index.
   */
  private seatAfter(seat: number, seatsInOrder: number[]): number {
    if (seatsInOrder.length === 0) return seat;
    const idx = seatsInOrder.indexOf(seat);
    if (idx !== -1) {
      return seatsInOrder[(idx + 1) % seatsInOrder.length]!;
    }
    return this.nextActiveSeatClockwise(seat, seatsInOrder);
  }

  private postBlinds(activeSeats: number[]): void {
    const { sb: sbSeat, bb: bbSeat } = this.blindSeatsForDealer(
      this.dealerSeat,
      activeSeats
    );
    this.postedSbSeat = sbSeat;
    this.postedBbSeat = bbSeat;

    this.postBlind(sbSeat, this.smallBlind, true);
    this.postBlind(bbSeat, this.bigBlind, false);
  }

  private appendHandHeader(): void {
    this.actionLog.push({
      id: this.actionLogId++,
      seatId: -1,
      displayName: "",
      avatarUrl: null,
      action: `Hand #${this.handNumber}`,
      street: "hand",
      handNumber: this.handNumber,
    });
    if (this.actionLog.length > 400) {
      this.actionLog.splice(0, this.actionLog.length - 400);
    }
  }

  private logAction(
    seatId: number,
    action: string,
    cards?: Card[]
  ): void {
    const player = this.players.get(seatId);
    if (!player) return;
    player.lastAction = action;
    this.actionLog.push({
      id: this.actionLogId++,
      seatId,
      displayName: player.displayName,
      avatarUrl: player.avatarUrl,
      action,
      street: this.phase,
      handNumber: this.handNumber,
      ...(cards && cards.length > 0 ? { cards: [...cards] } : {}),
    });
    if (this.actionLog.length > 400) {
      this.actionLog.splice(0, this.actionLog.length - 400);
    }
  }

  private logCommunityCards(
    street: "flop" | "turn" | "river",
    cards: Card[]
  ): void {
    const label = street.charAt(0).toUpperCase() + street.slice(1);
    this.actionLog.push({
      id: this.actionLogId++,
      seatId: -2,
      displayName: "",
      avatarUrl: null,
      action: label,
      street,
      handNumber: this.handNumber,
      cards: [...cards],
    });
    if (this.actionLog.length > 400) {
      this.actionLog.splice(0, this.actionLog.length - 400);
    }
  }

  private postBlind(seatId: number, amount: number, isSb: boolean): void {
    const player = this.players.get(seatId);
    if (!player) return;
    const post = Math.min(amount, player.chips);
    player.chips -= post;
    player.betThisRound += post;
    player.totalBet += post;
    if (player.chips === 0) player.allIn = true;
    this.logAction(seatId, isSb ? `SB ${post}` : `BB ${post}`);
    this.pendingEvents.push({
      type: "chips",
      payload: { fromSeat: seatId, toPot: true, amount: post },
    });
  }

  private dealHoleCards(activeSeats: number[]): void {
    const seatOrder = [...activeSeats];
    for (let round = 0; round < 2; round++) {
      for (const seatId of seatOrder) {
        const player = this.players.get(seatId)!;
        const card = this.deck.pop()!;
        player.holeCards.push(card);
      }
    }
    for (const seatId of seatOrder) {
      this.funStats.handsDealtBySeat[seatId] =
        (this.funStats.handsDealtBySeat[seatId] ?? 0) + 1;
    }
    this.pendingEvents.push({
      type: "deal",
      payload: { seatOrder, cardIndex: 1 },
    });
  }

  private startBettingRound(): void {
    const handSeats = this.getHandSeats();
    const canAct = handSeats.filter((s) => !this.players.get(s)!.allIn);

    if (canAct.length === 0) {
      this.advanceStreet();
      return;
    }

    if (this.phase === "preflop") {
      const bbSeat = this.findBigBlindSeat(handSeats);
      this.currentActorSeat = this.seatAfter(bbSeat, canAct);
    } else {
      const firstActor = this.seatAfter(this.dealerSeat, canAct);
      this.currentActorSeat = firstActor;
      this.currentBet = 0;
      for (const seatId of handSeats) {
        const p = this.players.get(seatId)!;
        p.betThisRound = 0;
        p.hasActed = false;
        // Drop prior-street seat bubbles (e.g. "Call 50") so labels only
        // reflect the current betting round.
        p.lastAction = null;
      }
    }

    this.emitState();
    this.resolveSkippedActors();
  }

  private findBigBlindSeat(_handSeats: number[]): number {
    if (this.postedBbSeat !== null) return this.postedBbSeat;
    const activeSeats = this.getActiveSeats();
    return this.blindSeatsForDealer(this.dealerSeat, activeSeats).bb;
  }

  /** True if some opponent could call or re-raise a new bet/raise. */
  private opponentsCanRespondToRaise(actorSeatId: number): boolean {
    for (const seatId of this.getHandSeats()) {
      if (seatId === actorSeatId) continue;
      const p = this.players.get(seatId)!;
      if (!p.folded && !p.allIn && p.chips > 0) return true;
    }
    return false;
  }

  getLegalActions(seatId: number): LegalActions | null {
    if (
      this.phase === "hand-complete" ||
      this.phase === "waiting" ||
      this.phase === "showdown" ||
      this.phase === "tournament-complete" ||
      this.phase === "dealing"
    ) {
      return null;
    }
    if (this.currentActorSeat !== seatId) return null;
    const player = this.players.get(seatId);
    if (!player || player.folded || player.allIn || player.eliminated) return null;

    const toCall = this.currentBet - player.betThisRound;
    const canCheck = toCall === 0;
    const canCall = toCall > 0 && player.chips > 0;
    const minRaiseTo = this.getMinRaiseTo();
    const canRespond = this.opponentsCanRespondToRaise(seatId);
    const canRaise =
      canRespond &&
      player.chips > toCall &&
      minRaiseTo <= player.chips + player.betThisRound;
    const canBet =
      this.currentBet === 0 && player.chips > 0 && canRespond;

    return {
      canFold: true,
      canCheck,
      canCall,
      callAmount: Math.min(toCall, player.chips),
      canBet,
      minBet: this.bigBlind,
      canRaise,
      minRaise: canRaise ? minRaiseTo - player.betThisRound : 0,
      minRaiseTo: canRaise ? minRaiseTo : 0,
      maxRaise: player.chips + player.betThisRound,
      canAllIn: player.chips > 0,
      allInAmount: player.chips,
    };
  }

  private getMinRaiseTo(): number {
    if (this.currentBet === 0) return this.bigBlind;
    return this.lastFullRaiseTo + this.lastRaiseSize;
  }

  applyAction(
    seatId: number,
    action: PlayerAction,
    options?: {
      sitOut?: boolean;
      skipReason?: SkipReason | null;
      timeout?: boolean;
    }
  ): boolean {
    if (this.currentActorSeat !== seatId) return false;
    const player = this.players.get(seatId);
    if (!player || player.folded || player.allIn) return false;
    if (player.skipped && !options?.sitOut) return false;

    const handSeats = this.getHandSeats();
    const autoLabel = options?.timeout
      ? " (timeout)"
      : options?.sitOut
        ? options.skipReason === "disconnect"
          ? " (away)"
          : " (sit-out)"
        : "";

    switch (action.type) {
      case "fold":
        player.folded = true;
        this.logAction(seatId, `Fold${autoLabel}`);
        break;
      case "check":
        if (this.currentBet - player.betThisRound > 0) return false;
        this.logAction(seatId, `Check${autoLabel}`);
        break;
      case "call": {
        const toCall = Math.min(
          this.currentBet - player.betThisRound,
          player.chips
        );
        this.commitChips(player, toCall);
        this.logAction(
          seatId,
          player.allIn ? `Call ${toCall} (all-in)` : `Call ${toCall}`
        );
        break;
      }
      case "bet": {
        if (this.currentBet > 0) return false;
        if (!this.opponentsCanRespondToRaise(seatId)) return false;
        const betAmount = Math.min(action.amount, player.chips);
        if (betAmount < this.bigBlind && betAmount < player.chips) return false;
        this.commitChips(player, betAmount);
        this.currentBet = player.betThisRound;
        this.lastRaiseSize = betAmount;
        this.lastFullRaiseTo = this.currentBet;
        this.lastAggressorSeat = seatId;
        this.resetActedExcept(seatId, handSeats);
        this.reopenActionForUnmatched(handSeats);
        this.logAction(seatId, `Bet ${betAmount}`);
        break;
      }
      case "raise": {
        if (!this.opponentsCanRespondToRaise(seatId)) return false;
        const raiseTo = action.amount;
        if (raiseTo <= this.currentBet) return false;
        const chipsNeeded = raiseTo - player.betThisRound;
        if (chipsNeeded > player.chips) return false;
        const raiseSize = raiseTo - this.currentBet;
        const isFullRaise = raiseSize >= this.lastRaiseSize;
        this.commitChips(player, chipsNeeded);
        this.currentBet = player.betThisRound;
        this.lastAggressorSeat = seatId;
        if (isFullRaise) {
          this.lastRaiseSize = raiseSize;
          this.lastFullRaiseTo = this.currentBet;
          this.resetActedExcept(seatId, handSeats);
        }
        this.reopenActionForUnmatched(handSeats);
        this.logAction(seatId, `Raise to ${player.betThisRound}`);
        break;
      }
      case "all-in": {
        const amount = player.chips;
        const newTotal = player.betThisRound + amount;
        const betToMatch = this.currentBet;
        const raiseSize = newTotal - betToMatch;
        this.commitChips(player, amount);
        if (newTotal > betToMatch) {
          this.currentBet = Math.max(this.currentBet, player.betThisRound);
          this.lastAggressorSeat = seatId;
          const isFullRaise = raiseSize >= this.lastRaiseSize;
          if (isFullRaise) {
            this.lastRaiseSize = raiseSize;
            this.lastFullRaiseTo = this.currentBet;
            this.resetActedExcept(seatId, handSeats);
          }
          this.reopenActionForUnmatched(handSeats);
          this.logAction(seatId, `All-in ${amount}`);
        } else {
          this.logAction(seatId, `Call ${amount} (all-in)`);
        }
        break;
      }
    }

    player.hasActed = true;
    this.advanceAction();
    return true;
  }

  private commitChips(player: TablePlayer, amount: number): void {
    const actual = Math.min(amount, player.chips);
    player.chips -= actual;
    player.betThisRound += actual;
    player.totalBet += actual;
    if (player.chips === 0) player.allIn = true;
    this.pendingEvents.push({
      type: "chips",
      payload: {
        fromSeat: player.seatId,
        toPot: true,
        amount: actual,
      },
    });
  }

  private resetActedExcept(seatId: number, handSeats: number[]): void {
    for (const s of handSeats) {
      const p = this.players.get(s)!;
      if (s !== seatId && !p.allIn) p.hasActed = false;
    }
  }

  /** Players who have not yet matched the current bet must act again. */
  private reopenActionForUnmatched(handSeats: number[]): void {
    for (const s of handSeats) {
      const p = this.players.get(s)!;
      if (!p.allIn && !p.folded && p.betThisRound < this.currentBet) {
        p.hasActed = false;
      }
    }
  }

  private isBettingRoundComplete(): boolean {
    return this.getHandSeats().every((seatId) => {
      const p = this.players.get(seatId)!;
      if (p.allIn) return true;
      return p.hasActed && p.betThisRound === this.currentBet;
    });
  }

  /** Any non-folded, non-all-in player who still owes a decision or chips. */
  private anyoneNeedsToAct(handSeats: number[]): number | null {
    for (const seatId of handSeats) {
      const p = this.players.get(seatId)!;
      if (p.folded || p.allIn) continue;
      if (!p.hasActed || p.betThisRound < this.currentBet) {
        return seatId;
      }
    }
    return null;
  }

  private findNextActor(
    handSeats: number[],
    canAct: number[],
    lastActor: number | null
  ): number | null {
    if (canAct.length === 0) return null;

    const startSeat =
      lastActor !== null
        ? this.seatAfter(lastActor, handSeats)
        : this.seatAfter(this.dealerSeat, handSeats);

    let seat = startSeat;
    for (let i = 0; i < handSeats.length; i++) {
      if (canAct.includes(seat)) {
        const p = this.players.get(seat)!;
        if (!p.hasActed || p.betThisRound < this.currentBet) {
          return seat;
        }
      }
      seat = this.seatAfter(seat, handSeats);
    }
    return null;
  }

  private advanceAction(): void {
    const handSeats = this.getHandSeats();
    const lastActor = this.currentActorSeat;
    const canAct = handSeats.filter((s) => !this.players.get(s)!.allIn);

    if (handSeats.length === 1) {
      this.awardUncalled(handSeats[0]!);
      return;
    }

    if (canAct.length === 0) {
      if (!this.isBettingRoundComplete()) {
        const fallback = this.anyoneNeedsToAct(handSeats);
        if (fallback !== null) {
          this.currentActorSeat = fallback;
          this.emitState();
          this.resolveSkippedActors();
          return;
        }
      }
      this.advanceStreet();
      return;
    }

    const nextActor = this.findNextActor(handSeats, canAct, lastActor);
    if (nextActor !== null) {
      this.currentActorSeat = nextActor;
      this.emitState();
      this.resolveSkippedActors();
      return;
    }

    if (!this.isBettingRoundComplete()) {
      const fallback = this.anyoneNeedsToAct(handSeats);
      if (fallback !== null) {
        this.currentActorSeat = fallback;
        this.emitState();
        this.resolveSkippedActors();
        return;
      }
    }

    this.advanceStreet();
  }

  private advanceStreet(): void {
    const handSeats = this.getHandSeats();

    if (handSeats.length === 1) {
      this.awardUncalled(handSeats[0]!);
      return;
    }

    if (!this.isBettingRoundComplete()) {
      const canAct = handSeats.filter((s) => !this.players.get(s)!.allIn);
      const nextActor = this.findNextActor(
        handSeats,
        canAct,
        this.currentActorSeat
      );
      if (nextActor !== null) {
        this.currentActorSeat = nextActor;
        this.emitState();
        this.resolveSkippedActors();
        return;
      }
      const fallback = this.anyoneNeedsToAct(handSeats);
      if (fallback !== null) {
        this.currentActorSeat = fallback;
        this.emitState();
        this.resolveSkippedActors();
        return;
      }
    }

    if (!this.isBettingRoundComplete()) {
      return;
    }

    const canBet = handSeats.filter((s) => !this.players.get(s)!.allIn);
    if (canBet.length <= 1 && this.phase !== "river") {
      this.pendingAllInRunout = true;
      this.runout();
      return;
    }

    switch (this.phase) {
      case "preflop":
        this.dealFlop();
        this.phase = "flop";
        break;
      case "flop":
        this.dealTurn();
        this.phase = "turn";
        break;
      case "turn":
        this.dealRiver();
        this.phase = "river";
        break;
      case "river":
        // River all-in / no further betting — flip all contested holes.
        if (canBet.length <= 1) this.pendingAllInRunout = true;
        this.showdown();
        return;
      default:
        return;
    }

    this.startBettingRound();
  }

  private dealFlop(): void {
    this.deck.pop();
    const dealt: Card[] = [];
    for (let i = 0; i < 3; i++) {
      const card = this.deck.pop()!;
      this.board.push(card);
      dealt.push(card);
      this.pendingEvents.push({
        type: "reveal",
        payload: { slot: i, card, street: "flop" },
      });
    }
    this.logCommunityCards("flop", dealt);
    // Still in the hand when flop lands (includes preflop all-ins).
    for (const seatId of this.getHandSeats()) {
      this.funStats.flopsSeenBySeat[seatId] =
        (this.funStats.flopsSeenBySeat[seatId] ?? 0) + 1;
    }
  }

  private dealTurn(): void {
    this.deck.pop();
    const card = this.deck.pop()!;
    this.board.push(card);
    this.pendingEvents.push({
      type: "reveal",
      payload: { slot: 3, card, street: "turn" },
    });
    this.logCommunityCards("turn", [card]);
  }

  private dealRiver(): void {
    this.deck.pop();
    const card = this.deck.pop()!;
    this.board.push(card);
    this.pendingEvents.push({
      type: "reveal",
      payload: { slot: 4, card, street: "river" },
    });
    this.logCommunityCards("river", [card]);
  }

  private runout(): void {
    this.pendingAllInRunout = true;
    while (this.board.length < 5) {
      if (this.board.length === 0) this.dealFlop();
      else if (this.board.length === 3) this.dealTurn();
      else if (this.board.length === 4) this.dealRiver();
    }
    this.showdown();
  }

  private showdown(): void {
    this.phase = "showdown";
    const rawPots = this.computePots();
    // Uncalled single-contributor layers are chip returns, not "Wins" / side pots.
    for (const ret of uncalledReturnsFromPots(rawPots)) {
      const player = this.players.get(ret.seatId);
      if (!player) continue;
      player.chips += ret.amount;
      this.pendingEvents.push({
        type: "chips",
        payload: {
          fromSeat: null,
          toSeat: ret.seatId,
          toPot: false,
          amount: ret.amount,
        },
      });
    }
    const { pots } = splitLivePots(rawPots);
    this.lastAwardedPots = pots.map((p) => ({
      amount: p.amount,
      eligibleSeatIds: [...p.eligibleSeatIds],
      contributorCount: p.contributorCount,
    }));
    const allInRunout = this.pendingAllInRunout;
    this.pendingAllInRunout = false;
    const result = this.resolvePots(pots, allInRunout);
    this.phase = "hand-complete";
    this.lastHandResult = result;
    this.currentActorSeat = null;
    const eliminated = this.checkEliminations();
    this.recordHandStats(result, eliminated);
    this.pendingEvents.push({ type: "handResult", payload: result });
    this.emitState();
  }

  /** Max totalBet among players other than `excludeSeatId`. */
  private getMaxOtherContribution(excludeSeatId: number): number {
    let max = 0;
    for (const p of this.players.values()) {
      if (p.seatId === excludeSeatId) continue;
      if (p.totalBet > max) max = p.totalBet;
    }
    return max;
  }

  /** Return uncalled excess to the winner before pot resolution. */
  private returnUncalledToWinner(winnerSeat: number): number {
    const winner = this.players.get(winnerSeat)!;
    const maxOther = this.getMaxOtherContribution(winnerSeat);
    const excess = winner.totalBet - maxOther;
    if (excess <= 0) return 0;

    winner.chips += excess;
    winner.totalBet -= excess;
    winner.betThisRound = Math.min(winner.betThisRound, winner.totalBet);
    this.pendingEvents.push({
      type: "chips",
      payload: {
        fromSeat: null,
        toSeat: winnerSeat,
        toPot: false,
        amount: excess,
      },
    });
    return excess;
  }

  private awardUncalled(winnerSeat: number): void {
    const winner = this.players.get(winnerSeat)!;
    this.returnUncalledToWinner(winnerSeat);
    const pots = this.computePots();
    this.lastAwardedPots = pots.map((p) => ({
      amount: p.amount,
      eligibleSeatIds: [...p.eligibleSeatIds],
      contributorCount: p.contributorCount,
    }));
    const total = totalPotAmount(pots);
    winner.chips += total;
    this.logAction(winnerSeat, `Wins ${total}`);
    const wonByFold = this.actionLog.some(
      (entry) => entry.handNumber === this.handNumber && entry.action === "Fold"
    );
    const result: HandResult = {
      handNumber: this.handNumber,
      winners: [
        {
          seatId: winnerSeat,
          displayName: winner.displayName,
          avatarUrl: winner.avatarUrl,
          amount: total,
          potIndex: 0,
          wonByFold,
        },
      ],
      shownCards: [],
      totalAwarded: total,
    };
    this.phase = "hand-complete";
    this.lastHandResult = result;
    this.currentActorSeat = null;
    this.resetHandBets();
    const eliminated = this.checkEliminations();
    this.recordHandStats(result, eliminated);
    this.pendingEvents.push({ type: "handResult", payload: result });
    this.emitState();
  }

  /** Last completed hand result (available during hand-complete). */
  getLastHandResult(): HandResult | null {
    if (!this.lastHandResult) return null;
    return {
      ...this.lastHandResult,
      winners: this.lastHandResult.winners.map((w) => ({ ...w })),
      shownCards: this.lastHandResult.shownCards.map((s) => ({
        ...s,
        holeCards: [...s.holeCards],
        bestHand: [...s.bestHand],
      })),
      mustShowSeatIds: this.lastHandResult.mustShowSeatIds
        ? [...this.lastHandResult.mustShowSeatIds]
        : undefined,
      canShowOrMuckSeatIds: this.lastHandResult.canShowOrMuckSeatIds
        ? [...this.lastHandResult.canShowOrMuckSeatIds]
        : undefined,
      muckedSeatIds: this.lastHandResult.muckedSeatIds
        ? [...this.lastHandResult.muckedSeatIds]
        : undefined,
      allInRunout: this.lastHandResult.allInRunout,
    };
  }

  /**
   * True when this seat may optionally reveal: fold-win winner, or showdown
   * seat listed in canShowOrMuckSeatIds who has not shown/mucked yet.
   */
  canShowCards(seatId: number): boolean {
    if (this.phase !== "hand-complete") return false;
    const result = this.lastHandResult;
    if (!result) return false;
    if (result.shownCards.some((s) => s.seatId === seatId)) return false;
    if (result.muckedSeatIds?.includes(seatId)) return false;
    const player = this.players.get(seatId);
    if (!player || player.holeCards.length < 2) return false;

    const foldWinner = result.winners.find(
      (w) => w.seatId === seatId && w.wonByFold === true
    );
    if (foldWinner) return true;

    return (result.canShowOrMuckSeatIds ?? []).includes(seatId);
  }

  canMuckCards(seatId: number): boolean {
    if (this.phase !== "hand-complete") return false;
    const result = this.lastHandResult;
    if (!result) return false;
    if (result.allInRunout) return false;
    if (result.shownCards.some((s) => s.seatId === seatId)) return false;
    if (result.muckedSeatIds?.includes(seatId)) return false;
    if ((result.mustShowSeatIds ?? []).includes(seatId)) return false;
    return (result.canShowOrMuckSeatIds ?? []).includes(seatId);
  }

  /**
   * Optional reveal (fold-win or showdown). Non-blocking: does not change
   * phase or prevent dealing the next hand.
   */
  showCards(seatId: number): boolean {
    if (!this.canShowCards(seatId)) return false;
    const player = this.players.get(seatId)!;
    const holeCards = [...player.holeCards];

    let bestHand = holeCards;
    if (this.board.length >= 3) {
      bestHand = evaluateHand(seatId, holeCards, this.board).cards;
    }

    const shown = {
      seatId,
      holeCards,
      bestHand,
    };

    const result = this.lastHandResult!;
    this.lastHandResult = {
      ...result,
      shownCards: [
        ...result.shownCards.filter((s) => s.seatId !== seatId),
        shown,
      ],
      canShowOrMuckSeatIds: (result.canShowOrMuckSeatIds ?? []).filter(
        (id) => id !== seatId
      ),
    };

    // Public after optional show — include hole cards on the action log entry.
    this.logAction(seatId, "Shows", holeCards);
    this.pendingEvents.push({ type: "cardsShown", payload: shown });
    this.emitState();
    return true;
  }

  /** Showdown optional muck — cards stay private. */
  muckCards(seatId: number): boolean {
    if (!this.canMuckCards(seatId)) return false;
    const result = this.lastHandResult!;
    this.lastHandResult = {
      ...result,
      muckedSeatIds: [...(result.muckedSeatIds ?? []), seatId],
      canShowOrMuckSeatIds: (result.canShowOrMuckSeatIds ?? []).filter(
        (id) => id !== seatId
      ),
    };
    this.logAction(seatId, "Mucks");
    this.emitState();
    return true;
  }

  private computePots(winnerSeat?: number): PotLayer[] {
    const soleWinner =
      winnerSeat ??
      (this.getHandSeats().length === 1 ? this.getHandSeats()[0] : undefined);
    const maxOther =
      soleWinner !== undefined
        ? this.getMaxOtherContribution(soleWinner)
        : null;

    const contributions: PlayerContribution[] = [...this.players.values()]
      .filter((p) => p.totalBet > 0)
      .map((p) => {
        let contribution = p.totalBet;
        if (soleWinner !== undefined && p.seatId === soleWinner && maxOther !== null) {
          contribution = Math.min(contribution, maxOther);
        }
        return {
          seatId: p.seatId,
          contribution,
          folded: p.folded,
          allIn: p.allIn,
        };
      });
    return buildSidePots(contributions);
  }

  /** Live contributions including all-in flags for table pot chrome. */
  private liveContributions(): PlayerContribution[] {
    return [...this.players.values()]
      .filter((p) => p.totalBet > 0)
      .map((p) => ({
        seatId: p.seatId,
        contribution: p.totalBet,
        folded: p.folded,
        allIn: p.allIn,
      }));
  }

  private resolvePots(pots: PotLayer[], allInRunout: boolean): HandResult {
    const awardRows: HandResult["winners"] = [];
    const contestedSeatIds = new Set<number>();
    const evalBySeat = new Map<
      number,
      ReturnType<typeof evaluateHand>
    >();

    for (let potIndex = 0; potIndex < pots.length; potIndex++) {
      const pot = pots[potIndex]!;
      const eligible = pot.eligibleSeatIds.map((seatId) => {
        contestedSeatIds.add(seatId);
        let ev = evalBySeat.get(seatId);
        if (!ev) {
          const player = this.players.get(seatId)!;
          ev = evaluateHand(seatId, player.holeCards, this.board);
          evalBySeat.set(seatId, ev);
        }
        return ev;
      });

      const { winners: potWinners, handName } = findPotWinners(eligible);
      const splits = splitPotAmount(pot.amount, potWinners.length);

      potWinners.forEach((w, i) => {
        const player = this.players.get(w.seatId)!;
        player.chips += splits[i]!;
        awardRows.push({
          seatId: w.seatId,
          displayName: player.displayName,
          avatarUrl: player.avatarUrl,
          amount: splits[i]!,
          potIndex,
          handName,
          wonByFold: false,
        });
        this.pendingEvents.push({
          type: "chips",
          payload: {
            fromSeat: null,
            toSeat: w.seatId,
            toPot: false,
            amount: splits[i]!,
          },
        });
      });
    }

    const contested = [...contestedSeatIds].sort((a, b) => a - b);
    let mustShowSeatIds: number[] = [];
    let canShowOrMuckSeatIds: number[] = [];
    const shownCards: HandResult["shownCards"] = [];

    if (allInRunout || contested.length <= 1) {
      // All-in / uncontested: flip every contested hand.
      mustShowSeatIds = contested;
      for (const seatId of contested) {
        const player = this.players.get(seatId)!;
        const ev = evalBySeat.get(seatId)!;
        shownCards.push({
          seatId,
          holeCards: [...player.holeCards],
          bestHand: ev.cards,
        });
      }
    } else {
      // Called player (last aggressor still in) must show; others Show/Muck.
      const aggressor =
        this.lastAggressorSeat !== null &&
        contestedSeatIds.has(this.lastAggressorSeat)
          ? this.lastAggressorSeat
          : null;
      if (aggressor !== null) {
        mustShowSeatIds = [aggressor];
        canShowOrMuckSeatIds = contested.filter((id) => id !== aggressor);
      } else {
        // Checked down — everyone may show or muck (no forced show).
        canShowOrMuckSeatIds = contested;
      }
      for (const seatId of mustShowSeatIds) {
        const player = this.players.get(seatId)!;
        const ev = evalBySeat.get(seatId)!;
        shownCards.push({
          seatId,
          holeCards: [...player.holeCards],
          bestHand: ev.cards,
        });
        this.logAction(seatId, "Shows", player.holeCards);
      }
    }

    // One Wins line per seat even when they take multiple real side pots.
    const winners = coalesceWinnerRows(awardRows);
    for (const w of winners) {
      const winLabel = w.handName
        ? `Wins ${w.amount} (${w.handName})`
        : `Wins ${w.amount}`;
      this.logAction(w.seatId, winLabel);
    }

    this.resetHandBets();
    const totalAwarded = winners.reduce((sum, w) => sum + w.amount, 0);
    return {
      handNumber: this.handNumber,
      winners,
      shownCards,
      totalAwarded,
      allInRunout,
      mustShowSeatIds,
      canShowOrMuckSeatIds,
      muckedSeatIds: [],
    };
  }

  private resetHandBets(): void {
    for (const p of this.players.values()) {
      p.betThisRound = 0;
      p.totalBet = 0;
      // Hand resolved — clear all-in chrome so busted seats aren't "0 all-in".
      p.allIn = false;
    }
  }

  /** Mark busted players eliminated; returns newly eliminated seat ids. */
  private checkEliminations(): number[] {
    const newlyEliminated: number[] = [];
    for (const p of this.players.values()) {
      // Mid-join sitters wait for the next tourney — not busted this game.
      if (p.awaitingNextTournament) continue;
      if (!p.eliminated && p.chips === 0) {
        p.eliminated = true;
        p.allIn = false;
        p.skipped = false;
        p.skipReason = null;
        this.eliminationOrder.push(p.seatId);
        newlyEliminated.push(p.seatId);
        this.pendingEvents.push({
          type: "elimination",
          payload: { seatId: p.seatId, userId: p.userId },
        });
      }
    }
    return newlyEliminated;
  }

  /**
   * Seats that took the largest chip share this hand (primary winners).
   * Side-pot secondaries do not count as a "hand won".
   */
  private primaryHandWinnerSeats(result: HandResult): number[] {
    if (result.winners.length === 0) return [];
    const amountBySeat = new Map<number, number>();
    for (const w of result.winners) {
      amountBySeat.set(
        w.seatId,
        (amountBySeat.get(w.seatId) ?? 0) + w.amount
      );
    }
    let maxAmount = -1;
    for (const amount of amountBySeat.values()) {
      if (amount > maxAmount) maxAmount = amount;
    }
    return [...amountBySeat.entries()]
      .filter(([, amount]) => amount === maxAmount)
      .map(([seatId]) => seatId)
      .sort((a, b) => a - b);
  }

  /**
   * Update fun-fact counters after a hand resolves.
   * Best-hand uses showdown five-card hands only (public at showdown).
   */
  private recordHandStats(
    result: HandResult,
    newlyEliminated: number[]
  ): void {
    const primarySeats = this.primaryHandWinnerSeats(result);
    // Split pots split the win (0.5 each for a 2-way chop) so pie charts sum
    // to hands dealt.
    const share = primarySeats.length > 0 ? 1 / primarySeats.length : 0;
    for (const seatId of primarySeats) {
      this.funStats.handsWonBySeat[seatId] =
        (this.funStats.handsWonBySeat[seatId] ?? 0) + share;
    }

    const handNumber = result.handNumber ?? this.handNumber;
    if (
      result.totalAwarded > 0 &&
      result.totalAwarded > (this.funStats.largestPot?.amountChips ?? 0)
    ) {
      this.funStats.largestPot = {
        amountChips: result.totalAwarded,
        winnerSeatIds: primarySeats,
        handNumber,
      };
    }

    for (const w of result.winners) {
      if (w.wonByFold) continue;
      if (!w.handName) continue;
      const shown = result.shownCards.find((s) => s.seatId === w.seatId);
      if (!shown || shown.bestHand.length !== 5) continue;
      const candidate = shown.bestHand;
      if (
        !this.funStats.bestHand ||
        compareFiveCardHands(candidate, this.funStats.bestHand.cards) > 0
      ) {
        this.funStats.bestHand = {
          seatId: w.seatId,
          handName: w.handName,
          cards: [...candidate],
          handNumber,
        };
      }
    }

    for (const elimSeat of newlyEliminated) {
      const knocker = this.attributeKnockout(elimSeat, result);
      if (knocker === null) continue;
      this.funStats.knockoutsBySeat[knocker] =
        (this.funStats.knockoutsBySeat[knocker] ?? 0) + 1;
    }
  }

  /** Credit knockout to the winner who took the most chips that hand. */
  private attributeKnockout(
    elimSeat: number,
    result: HandResult
  ): number | null {
    const amounts = new Map<number, number>();
    for (const w of result.winners) {
      if (w.seatId === elimSeat) continue;
      amounts.set(w.seatId, (amounts.get(w.seatId) ?? 0) + w.amount);
    }
    if (amounts.size === 0) return null;
    let bestSeat = -1;
    let bestAmt = -1;
    for (const [seatId, amount] of amounts) {
      if (amount > bestAmt || (amount === bestAmt && seatId < bestSeat)) {
        bestAmt = amount;
        bestSeat = seatId;
      }
    }
    return bestSeat >= 0 ? bestSeat : null;
  }

  isTournamentComplete(): boolean {
    return this.getActivePlayerCount() <= 1;
  }

  getWinner(): TablePlayer | null {
    const active = [...this.players.values()].filter(
      (p) => !p.eliminated && p.chips > 0
    );
    return active.length === 1 ? active[0]! : null;
  }

  getEliminationOrder(): number[] {
    return [...this.eliminationOrder];
  }

  getFinishPosition(seatId: number): number {
    const winner = this.getWinner();
    if (winner?.seatId === seatId) return 1;
    const idx = this.eliminationOrder.indexOf(seatId);
    if (idx === -1) return 0;
    return this.eliminationOrder.length - idx + 1;
  }

  updateChips(seatId: number, chips: number): void {
    const p = this.players.get(seatId);
    if (p) p.chips = chips;
  }

  getPublicState(): TableState {
    const seats = this.buildPublicSeats();
    const reviewingHand =
      this.phase === "hand-complete" || this.phase === "showdown";
    // Hand-complete: show awarded contested layers. Live: collapse unless a
    // real all-in side-pot structure exists (no fake Main/Side/Uncalled).
    const live =
      reviewingHand && this.lastAwardedPots.length > 0
        ? {
            ...splitLivePots(this.lastAwardedPots),
            totalPot: totalPotAmount(this.lastAwardedPots),
          }
        : liveTablePots(this.liveContributions());
    const awaitingNextHand = reviewingHand;
    const awaitingFirstDeal =
      this.phase === "waiting" && this.handNumber === 0 && this.seatingReady;
    return {
      tournamentId: this.config.tournamentId,
      phase: this.phase,
      board: [...this.board],
      pots: live.pots,
      totalPot: live.totalPot,
      uncalledAmount: live.uncalledAmount,
      seats,
      dealerSeat: this.dealerSeat,
      currentActorSeat: this.currentActorSeat,
      nextDealerSeat: awaitingNextHand
        ? this.getNextDealerSeat()
        : awaitingFirstDeal
          ? this.dealerSeat
          : null,
      seatingReady: this.seatingReady,
      smallBlind: this.smallBlind,
      bigBlind: this.bigBlind,
      blindLevel: this.blindLevel + 1,
      handNumber: this.handNumber,
      actionLog: [...this.actionLog],
    };
  }

  private getDisplayBlindRoles(): {
    dealer: number;
    sb: number;
    bb: number;
  } {
    const activeSeats = this.getActiveSeats();

    if (this.phase === "hand-complete" && activeSeats.length >= 2) {
      const nextDealer = this.getNextDealerSeat() ?? this.dealerSeat;
      const { sb, bb } = this.blindSeatsForDealer(nextDealer, activeSeats);
      return { dealer: nextDealer, sb, bb };
    }

    if (
      this.postedSbSeat !== null &&
      this.postedBbSeat !== null &&
      this.phase !== "waiting"
    ) {
      return {
        dealer: this.dealerSeat,
        sb: this.postedSbSeat,
        bb: this.postedBbSeat,
      };
    }

    const basis = activeSeats.length >= 2 ? activeSeats : this.getSeatIds();
    const { sb, bb } = this.blindSeatsForDealer(this.dealerSeat, basis);
    return { dealer: this.dealerSeat, sb, bb };
  }

  private buildPublicSeats(): SeatPublic[] {
    const { dealer: dealerSeat, sb: sbSeat, bb: bbSeat } =
      this.getDisplayBlindRoles();

    // Busted / mid-join sitters stay seated watching (no deal/blinds/action).
    return [...this.players.values()].map((p) => ({
      seatId: p.seatId,
      userId: p.userId,
      displayName: p.displayName,
      avatarUrl: p.avatarUrl,
      chipCount: p.chips,
      betThisRound: p.betThisRound,
      totalBet: p.totalBet,
      folded: p.folded,
      allIn: p.allIn,
      eliminated: p.eliminated,
      awaitingNextTournament: p.awaitingNextTournament,
      skipped: p.skipped,
      isDealer:
        !p.eliminated &&
        !p.awaitingNextTournament &&
        p.seatId === dealerSeat,
      isSmallBlind:
        !p.eliminated &&
        !p.awaitingNextTournament &&
        p.seatId === sbSeat,
      isBigBlind:
        !p.eliminated &&
        !p.awaitingNextTournament &&
        p.seatId === bbSeat,
      lastAction: p.lastAction,
      away: false,
      skipReason: p.skipReason,
    }));
  }

  private emitState(): void {
    this.pendingEvents.push({
      type: "state",
      payload: this.getPublicState(),
    });
  }
}
