import { describe, it, expect, vi } from "vitest";
import { buildBlindLevels, shouldResumeOnReconnect } from "@poker/protocol";
import { TableEngine } from "./table";

function testTableConfig(startingChips = 5000) {
  return {
    tournamentId: "test",
    startingChips,
    blindLevels: buildBlindLevels(startingChips, "turbo"),
  };
}

describe("TableEngine", () => {
  function createThreePlayerTable() {
    const table = new TableEngine(testTableConfig());
    table.addPlayer(0, "u1", "Alice", null, 1000);
    table.addPlayer(1, "u2", "Bob", null, 500);
    table.addPlayer(2, "u3", "Carol", null, 1000);
    return table;
  }

  it("deals hole cards only accessible per seat", () => {
    const table = createThreePlayerTable();
    table.startHand();

    const aliceCards = table.getHoleCards(0);
    const bobCards = table.getHoleCards(1);

    expect(aliceCards).toHaveLength(2);
    expect(bobCards).toHaveLength(2);
    expect(aliceCards).not.toEqual(bobCards);
  });

  it("public state never includes hole cards", () => {
    const table = createThreePlayerTable();
    table.startHand();
    const state = table.getPublicState();
    const json = JSON.stringify(state);
    expect(json).not.toMatch(/"[2-9TJQKA][cdhs]"/);
    expect(state.seats.every((s) => !("holeCards" in s))).toBe(true);

    const dealEvents = table.drainEvents().filter((e) => e.type === "deal");
    expect(dealEvents.length).toBeGreaterThan(0);
    for (const event of dealEvents) {
      expect(JSON.stringify(event.payload)).not.toMatch(/"[2-9TJQKA][cdhs]"/);
    }
  });

  it("assigns action when only one player can still bet preflop", () => {
    const table = new TableEngine(testTableConfig());
    table.addPlayer(0, "u1", "Alice", null, 100);
    table.addPlayer(1, "u2", "Bob", null, 1000);
    table.startHand();

    const state = table.getPublicState();
    expect(state.phase).toBe("preflop");
    expect(state.currentActorSeat).not.toBeNull();
  });

  it("computes side pots after short all-in", () => {
    const table = new TableEngine(testTableConfig());
    table.addPlayer(0, "u1", "Alice", null, 1200);
    table.addPlayer(1, "u2", "Bob", null, 500);
    table.addPlayer(2, "u3", "Carol", null, 1200);
    table.startHand();

    const pots = table.getPublicState().pots;
    expect(pots.length).toBeGreaterThanOrEqual(1);
  });

  it("mid-tournament sitter gets no chips/deal and is not eliminated", () => {
    const table = new TableEngine(testTableConfig());
    table.addPlayer(0, "u1", "Alice", null, 1000);
    table.addPlayer(1, "u2", "Bob", null, 1000);
    table.startHand();

    table.addPlayer(2, "u3", "Late", null, 1000, {
      awaitingNextTournament: true,
    });
    const late = table.getPublicState().seats.find((s) => s.userId === "u3");
    expect(late?.chipCount).toBe(0);
    expect(late?.awaitingNextTournament).toBe(true);
    expect(late?.eliminated).toBe(false);

    const actor = table.getPublicState().currentActorSeat!;
    table.applyAction(actor, { type: "fold" });
    expect(table.getPublicState().phase).toBe("hand-complete");

    const after = table.getPublicState().seats.find((s) => s.userId === "u3");
    expect(after?.awaitingNextTournament).toBe(true);
    expect(after?.eliminated).toBe(false);
    expect(table.removePlayer("u3")).toBe(true);
    expect(table.hasPlayer("u3")).toBe(false);
  });

  it("HU short stack all-in from blind proceeds to showdown, not fold win", () => {
    const table = new TableEngine(testTableConfig());
    table.addPlayer(0, "u1", "Short", null, 25);
    table.addPlayer(1, "u2", "Big", null, 1000);
    table.startHand();

    expect(table.getPublicState().currentActorSeat).toBe(1);
    const ok = table.applyAction(1, { type: "call" });
    expect(ok).toBe(true);

    const state = table.getPublicState();
    expect(state.phase).toBe("hand-complete");

    const events = table.drainEvents();
    const handResult = events.find((e) => e.type === "handResult");
    expect(handResult).toBeDefined();
    const result = handResult!.payload as import("@poker/protocol").HandResult;
    expect(result.winners[0]!.wonByFold).toBe(false);
    expect(table.getPublicState().board.length).toBe(5);

    const log = table.getPublicState().actionLog;
    const flop = log.find((e) => e.seatId === -2 && e.street === "flop");
    const turn = log.find((e) => e.seatId === -2 && e.street === "turn");
    const river = log.find((e) => e.seatId === -2 && e.street === "river");
    expect(flop?.cards).toHaveLength(3);
    expect(turn?.cards).toHaveLength(1);
    expect(river?.cards).toHaveLength(1);
  });

  it("retains action log entries across multiple hands", () => {
    const table = new TableEngine(testTableConfig());
    table.addPlayer(0, "u1", "Alice", null, 1000);
    table.addPlayer(1, "u2", "Bob", null, 1000);
    table.startHand();

    const actor1 = table.getPublicState().currentActorSeat!;
    table.applyAction(actor1, { type: "fold" });
    expect(table.getPublicState().phase).toBe("hand-complete");

    table.startHand();
    const log = table.getPublicState().actionLog;
    const handHeaders = log.filter((e) => e.seatId < 0);
    expect(handHeaders).toHaveLength(2);
    expect(handHeaders[0]!.action).toBe("Hand #1");
    expect(handHeaders[1]!.action).toBe("Hand #2");
    expect(log.some((e) => e.action === "Fold" && e.handNumber === 1)).toBe(true);
    expect(log.some((e) => e.action.startsWith("SB") && e.handNumber === 2)).toBe(
      true
    );
  });

  it("HU opponent gets action after all-in raise preflop", () => {
    const table = new TableEngine(testTableConfig());
    table.addPlayer(0, "u1", "Alice", null, 1000);
    table.addPlayer(1, "u2", "Bob", null, 500);
    table.startHand();

    const firstActor = table.getPublicState().currentActorSeat!;
    expect(table.applyAction(firstActor, { type: "all-in" })).toBe(true);

    const state = table.getPublicState();
    expect(state.phase).toBe("preflop");
    expect(state.board).toHaveLength(0);

    const callerSeat = state.seats.find(
      (s) => s.seatId !== firstActor && !s.folded
    )!.seatId;
    expect(state.currentActorSeat).toBe(callerSeat);

    const legal = table.getLegalActions(callerSeat);
    expect(legal).not.toBeNull();
    expect(legal!.canCall).toBe(true);
    expect(legal!.canFold).toBe(true);
  });

  it("clears lastAction seat labels when a new street starts", () => {
    const table = new TableEngine(testTableConfig());
    table.addPlayer(0, "u1", "Alice", null, 1000);
    table.addPlayer(1, "u2", "Bob", null, 1000);
    table.addPlayer(2, "u3", "Carol", null, 1000);
    table.startHand();

    const foldSeat = table.getPublicState().currentActorSeat!;
    expect(table.applyAction(foldSeat, { type: "fold" })).toBe(true);

    let actor = table.getPublicState().currentActorSeat!;
    expect(table.applyAction(actor, { type: "call" })).toBe(true);
    actor = table.getPublicState().currentActorSeat!;
    expect(table.applyAction(actor, { type: "check" })).toBe(true);

    const preflopEnd = table.getPublicState();
    expect(preflopEnd.phase).toBe("flop");
    expect(preflopEnd.board).toHaveLength(3);

    const folded = preflopEnd.seats.find((s) => s.seatId === foldSeat)!;
    expect(folded.folded).toBe(true);
    expect(folded.lastAction).toMatch(/^Fold/);

    for (const seat of preflopEnd.seats.filter((s) => !s.folded)) {
      expect(seat.lastAction).toBeNull();
    }

    actor = table.getPublicState().currentActorSeat!;
    expect(table.applyAction(actor, { type: "check" })).toBe(true);
    const afterFlopCheck = table.getPublicState();
    expect(
      afterFlopCheck.seats.find((s) => s.seatId === actor)!.lastAction
    ).toBe("Check");
  });

  it("HU opponent gets action after all-in on flop", () => {
    const table = new TableEngine(testTableConfig());
    table.addPlayer(0, "u1", "Alice", null, 1000);
    table.addPlayer(1, "u2", "Bob", null, 500);
    table.startHand();

    let actor = table.getPublicState().currentActorSeat!;
    table.applyAction(actor, { type: "call" });
    actor = table.getPublicState().currentActorSeat!;
    table.applyAction(actor, { type: "check" });

    expect(table.getPublicState().phase).toBe("flop");
    expect(table.getPublicState().board).toHaveLength(3);

    actor = table.getPublicState().currentActorSeat!;
    table.applyAction(actor, { type: "all-in" });

    const state = table.getPublicState();
    expect(state.phase).toBe("flop");
    expect(state.board).toHaveLength(3);

    const callerSeat = state.seats.find(
      (s) => s.seatId !== actor && !s.folded && !s.allIn
    )!.seatId;
    expect(state.currentActorSeat).toBe(callerSeat);
    expect(table.getLegalActions(callerSeat)?.canCall).toBe(true);
  });

  it("three-way: players behind get action after middle all-in", () => {
    const table = new TableEngine(testTableConfig());
    table.addPlayer(0, "u1", "Alice", null, 1000);
    table.addPlayer(1, "u2", "Bob", null, 500);
    table.addPlayer(2, "u3", "Carol", null, 1000);
    table.startHand();

    const state0 = table.getPublicState();
    const utg = state0.currentActorSeat!;
    expect(table.applyAction(utg, { type: "all-in" })).toBe(true);

    const state = table.getPublicState();
    expect(state.phase).toBe("preflop");
    expect(state.board).toHaveLength(0);
    expect(state.currentActorSeat).not.toBeNull();
    expect(state.currentActorSeat).not.toBe(utg);

    const nextActor = state.currentActorSeat!;
    const legal = table.getLegalActions(nextActor);
    expect(legal).not.toBeNull();
    expect(legal!.canFold).toBe(true);
    expect(legal!.canCall || legal!.canRaise).toBe(true);
  });

  it("raiser gets action after opponent all-in re-raise", () => {
    const table = new TableEngine(testTableConfig());
    table.addPlayer(0, "u1", "Alice", null, 1000);
    table.addPlayer(1, "u2", "Bob", null, 500);
    table.startHand();
    table.applyAction(table.getPublicState().currentActorSeat!, { type: "fold" });
    table.startHand();

    const aliceSeat = 0;
    expect(table.getPublicState().currentActorSeat).toBe(aliceSeat);
    table.applyAction(aliceSeat, { type: "raise", amount: 100 });

    const bobSeat = 1;
    expect(table.getPublicState().currentActorSeat).toBe(bobSeat);
    table.applyAction(bobSeat, { type: "all-in" });

    const state = table.getPublicState();
    expect(state.phase).toBe("preflop");
    expect(state.board).toHaveLength(0);
    expect(state.currentActorSeat).toBe(aliceSeat);
    expect(table.getLegalActions(aliceSeat)?.canCall).toBe(true);
  });

  it("BB preflop raise uses minRaiseTo total, not increment", () => {
    const table = new TableEngine(testTableConfig());
    table.addPlayer(0, "u1", "Alice", null, 1000);
    table.addPlayer(1, "u2", "Bob", null, 1000);
    table.startHand();

    const state0 = table.getPublicState();
    const sbSeat = state0.seats.find((s) => s.isSmallBlind)!.seatId;
    const bbSeat = state0.seats.find((s) => s.isBigBlind)!.seatId;

    expect(table.applyAction(sbSeat, { type: "call" })).toBe(true);
    expect(table.getPublicState().currentActorSeat).toBe(bbSeat);

    const legal = table.getLegalActions(bbSeat);
    expect(legal).not.toBeNull();
    expect(legal!.canRaise).toBe(true);
    expect(legal!.minRaiseTo).toBe(100);
    expect(legal!.minRaise).toBe(50);
  });

  it("BB preflop raise rejects amount below minRaiseTo", () => {
    const table = new TableEngine(testTableConfig());
    table.addPlayer(0, "u1", "Alice", null, 1000);
    table.addPlayer(1, "u2", "Bob", null, 1000);
    table.startHand();

    const state0 = table.getPublicState();
    const sbSeat = state0.seats.find((s) => s.isSmallBlind)!.seatId;
    const bbSeat = state0.seats.find((s) => s.isBigBlind)!.seatId;

    expect(table.applyAction(sbSeat, { type: "call" })).toBe(true);
    expect(table.getPublicState().currentActorSeat).toBe(bbSeat);

    expect(table.applyAction(bbSeat, { type: "raise", amount: 50 })).toBe(
      false
    );
    expect(table.applyAction(bbSeat, { type: "raise", amount: 100 })).toBe(
      true
    );
  });

  it("SB call then BB raise reopens action for SB", () => {
    const table = new TableEngine(testTableConfig());
    table.addPlayer(0, "u1", "Alice", null, 1000);
    table.addPlayer(1, "u2", "Bob", null, 1000);
    table.startHand();

    const state0 = table.getPublicState();
    const sbSeat = state0.seats.find((s) => s.isSmallBlind)!.seatId;
    const bbSeat = state0.seats.find((s) => s.isBigBlind)!.seatId;

    expect(state0.currentActorSeat).toBe(sbSeat);
    expect(table.applyAction(sbSeat, { type: "call" })).toBe(true);

    expect(table.getPublicState().currentActorSeat).toBe(bbSeat);
    expect(table.applyAction(bbSeat, { type: "raise", amount: 100 })).toBe(
      true
    );

    const state = table.getPublicState();
    expect(state.phase).toBe("preflop");
    expect(state.currentActorSeat).toBe(sbSeat);
    expect(table.getLegalActions(sbSeat)?.canCall).toBe(true);
    expect(table.getLegalActions(bbSeat)).toBeNull();
  });

  it("short all-in re-raise reopens action for opponent", () => {
    const table = new TableEngine(testTableConfig());
    table.addPlayer(0, "u1", "Alice", null, 1000);
    table.addPlayer(1, "u2", "Bob", null, 105);
    table.startHand();

    const bobSeat = table.getPublicState().currentActorSeat!;
    table.applyAction(bobSeat, { type: "all-in" });

    const aliceSeat = 0;
    const state = table.getPublicState();
    expect(state.phase).toBe("preflop");
    expect(state.board).toHaveLength(0);
    expect(state.currentActorSeat).toBe(aliceSeat);
    expect(table.getLegalActions(aliceSeat)?.canCall).toBe(true);
  });

  it("rotates dealer and blinds clockwise each hand", () => {
    const table = new TableEngine(testTableConfig());
    table.addPlayer(0, "u1", "Alice", null, 1000);
    table.addPlayer(1, "u2", "Bob", null, 1000);
    table.addPlayer(2, "u3", "Carol", null, 1000);
    table.addPlayer(3, "u4", "Dave", null, 1000);

    const roles: { dealer: number; sb: number; bb: number }[] = [];

    for (let h = 0; h < 4; h++) {
      table.startHand();
      const state = table.getPublicState();
      const sb = state.seats.find((s) => s.isSmallBlind)!;
      const bb = state.seats.find((s) => s.isBigBlind)!;
      roles.push({
        dealer: state.dealerSeat,
        sb: sb.seatId,
        bb: bb.seatId,
      });

      while (table.getPublicState().phase !== "hand-complete") {
        const actor = table.getPublicState().currentActorSeat;
        if (actor === null) break;
        table.applyAction(actor, { type: "fold" });
      }
    }

    expect(roles[0]).toEqual({ dealer: 1, sb: 2, bb: 3 });
    expect(roles[1]).toEqual({ dealer: 2, sb: 3, bb: 0 });
    expect(roles[2]).toEqual({ dealer: 3, sb: 0, bb: 1 });
    expect(roles[3]).toEqual({ dealer: 0, sb: 1, bb: 2 });
    expect(new Set(roles.map((r) => r.dealer)).size).toBe(4);
  });

  it("keeps blind badges on posted seats after a fold", () => {
    const table = new TableEngine(testTableConfig());
    table.addPlayer(0, "u1", "Alice", null, 1000);
    table.addPlayer(1, "u2", "Bob", null, 1000);
    table.addPlayer(2, "u3", "Carol", null, 1000);

    table.startHand();
    const prefold = table.getPublicState();
    const bbSeat = prefold.seats.find((s) => s.isBigBlind)!.seatId;

    table.applyAction(prefold.currentActorSeat!, { type: "fold" });

    const midHand = table.getPublicState();
    expect(midHand.phase).not.toBe("hand-complete");
    expect(midHand.seats.find((s) => s.seatId === bbSeat)?.isBigBlind).toBe(
      true
    );
  });

  it("randomizeDealerButton picks an active seat and first hand keeps it", () => {
    const table = new TableEngine(testTableConfig());
    table.addPlayer(0, "u1", "Alice", null, 1000);
    table.addPlayer(1, "u2", "Bob", null, 1000);
    table.addPlayer(2, "u3", "Carol", null, 1000);

    const randomSpy = vi.spyOn(Math, "random").mockReturnValue(0.6);
    table.randomizeDealerButton();
    expect(table.getPublicState().dealerSeat).toBe(1);

    table.startHand();
    expect(table.getPublicState().dealerSeat).toBe(1);
    randomSpy.mockRestore();
  });

  it("prepareTournamentStart randomizes seats and dealer without dealing", () => {
    const table = new TableEngine(testTableConfig());
    table.addPlayer(0, "u1", "Alice", null, 1000);
    table.addPlayer(1, "u2", "Bob", null, 1000);
    table.addPlayer(2, "u3", "Carol", null, 1000);

    const randomSpy = vi.spyOn(Math, "random").mockReturnValue(0);
    expect(table.prepareTournamentStart()).toBe(true);
    const state = table.getPublicState();
    expect(state.phase).toBe("waiting");
    expect(state.handNumber).toBe(0);
    expect(state.seatingReady).toBe(true);
    expect(state.nextDealerSeat).toBe(state.dealerSeat);
    // random=0 keeps swapping toward the front of Fisher–Yates / dealer pick.
    expect(state.seats.map((s) => s.userId).sort()).toEqual([
      "u1",
      "u2",
      "u3",
    ]);
    expect(table.startHand()).toBe(true);
    expect(table.getPublicState().dealerSeat).toBe(state.dealerSeat);
    randomSpy.mockRestore();
  });

  it("prepareTournamentStart refuses a solo table", () => {
    const table = new TableEngine(testTableConfig());
    table.addPlayer(0, "u1", "Alice", null, 1000);
    expect(table.prepareTournamentStart()).toBe(false);
    expect(table.isSeatingReady()).toBe(false);
  });

  it("each new table prepareTournamentStart picks a fresh seat order and dealer", () => {
    const makeTable = () => {
      const table = new TableEngine(testTableConfig());
      table.addPlayer(0, "u1", "Alice", null, 1000);
      table.addPlayer(1, "u2", "Bob", null, 1000);
      table.addPlayer(2, "u3", "Carol", null, 1000);
      return table;
    };

    const spy = vi.spyOn(Math, "random").mockReturnValue(0);
    const first = makeTable();
    expect(first.prepareTournamentStart()).toBe(true);
    const firstSeats = first.getPublicState().seats.map((s) => s.userId);
    const firstDealer = first.getPublicState().dealerSeat;
    spy.mockRestore();

    // Different RNG → different shuffle/dealer; join order alone must not stick.
    const spy2 = vi.spyOn(Math, "random").mockReturnValue(0.99);
    const second = makeTable();
    expect(second.prepareTournamentStart()).toBe(true);
    const secondSeats = second.getPublicState().seats.map((s) => s.userId);
    const secondDealer = second.getPublicState().dealerSeat;
    spy2.mockRestore();

    expect(secondSeats).not.toEqual(firstSeats);
    expect(secondDealer).not.toBe(firstDealer);
  });

  it("findOpenSeat returns the first empty seat", () => {
    const table = new TableEngine(testTableConfig());
    table.addPlayer(0, "u1", "Alice", null, 1000);
    table.addPlayer(2, "u2", "Bob", null, 1000);
    expect(table.findOpenSeat(9)).toBe(1);
    table.addPlayer(1, "u3", "Carol", null, 1000);
    expect(table.findOpenSeat(3)).toBeNull();
  });

  it("applyScheduledBlindIncrease advances blinds between hands", () => {
    const table = new TableEngine(testTableConfig());
    table.addPlayer(0, "u1", "Alice", null, 1000);
    table.addPlayer(1, "u2", "Bob", null, 1000);

    table.startHand();
    const level1 = table.getPublicState();
    table.applyScheduledBlindIncrease();
    const level2 = table.getPublicState();

    expect(level2.blindLevel).toBe(level1.blindLevel + 1);
    expect(level2.bigBlind).toBeGreaterThan(level1.bigBlind);
  });

  it("applyScheduledBlindIncrease can jump to a chosen structure level", () => {
    const table = new TableEngine(testTableConfig());
    table.addPlayer(0, "u1", "Alice", null, 1000);
    table.addPlayer(1, "u2", "Bob", null, 1000);
    table.startHand();
    const before = table.getPublicState();

    expect(table.applyScheduledBlindIncrease(3)).toBe(true);
    const state = table.getPublicState();
    // Public blindLevel is 1-based display (index 3 → level 4).
    expect(state.blindLevel).toBe(4);
    expect(state.bigBlind).toBeGreaterThan(before.bigBlind);
    expect(table.applyScheduledBlindIncrease(2)).toBe(false);
    expect(table.applyScheduledBlindIncrease(3)).toBe(false);
  });

  it("action after middle raise goes to player after raiser", () => {
    const table = new TableEngine(testTableConfig());
    table.addPlayer(0, "u1", "Alice", null, 1000);
    table.addPlayer(1, "u2", "Bob", null, 1000);
    table.addPlayer(2, "u3", "Carol", null, 1000);

    table.startHand();
    table.applyAction(table.getPublicState().currentActorSeat!, { type: "fold" });
    table.startHand();
    table.applyAction(table.getPublicState().currentActorSeat!, { type: "fold" });
    table.startHand();

    expect(table.getPublicState().dealerSeat).toBe(0);
    expect(table.getPublicState().currentActorSeat).toBe(0);
    table.applyAction(0, { type: "call" });
    expect(table.getPublicState().currentActorSeat).toBe(1);
    table.applyAction(1, { type: "raise", amount: 100 });
    expect(table.getPublicState().currentActorSeat).toBe(2);
  });

  it("next-to-act advances clockwise across seats after a mid-street fold", () => {
    const table = new TableEngine(testTableConfig());
    table.addPlayer(0, "u1", "Alice", null, 1000);
    table.addPlayer(1, "u2", "Bob", null, 1000);
    table.addPlayer(2, "u3", "Carol", null, 1000);
    table.addPlayer(3, "u4", "Dave", null, 1000);

    // Pin BTN 0 / SB 1 / BB 2 / UTG 3.
    const randomSpy = vi.spyOn(Math, "random").mockReturnValue(0);
    table.randomizeDealerButton();
    randomSpy.mockRestore();
    table.startHand();

    expect(table.getPublicState().dealerSeat).toBe(0);
    expect(table.getPublicState().currentActorSeat).toBe(3);
    table.applyAction(3, { type: "call" });
    table.applyAction(0, { type: "call" });
    table.applyAction(1, { type: "call" });
    table.applyAction(2, { type: "check" });
    expect(table.getPublicState().phase).toBe("flop");

    // Postflop first actor is seat after dealer → 1. Bet, then fold mid-ring.
    expect(table.getPublicState().currentActorSeat).toBe(1);
    table.applyAction(1, { type: "bet", amount: 50 });
    expect(table.getPublicState().currentActorSeat).toBe(2);
    table.applyAction(2, { type: "fold" });
    // Must continue clockwise to 3, not jump back to the lowest live seat (0).
    expect(table.getPublicState().currentActorSeat).toBe(3);
    table.applyAction(3, { type: "fold" });
    expect(table.getPublicState().currentActorSeat).toBe(0);
  });

  /**
   * Live-night regression (Sanjay flop evidence):
   * Sanjay bet → siv raise → lcot fold must go to srcoyne before Sanjay
   * re-acts. Pre-#42 seatAfter after fold jumped to the lowest live seat
   * (Sanjay), so the original bettor acted twice before the player between
   * the folder and the bettor.
   */
  it("hand-complete after away fold clears actor and all-in so Deal is unblocked", () => {
    const table = new TableEngine(testTableConfig());
    table.addPlayer(0, "sanjay", "Sanjay", null, 16000);
    table.addPlayer(1, "siv", "sivnayar123", null, 3500);

    // HU: dealer/SB = Sanjay (0), BB = siv (1); preflop actor = Sanjay.
    const randomSpy = vi.spyOn(Math, "random").mockReturnValue(0);
    table.randomizeDealerButton();
    randomSpy.mockRestore();
    table.startHand();
    expect(table.getPublicState().currentActorSeat).toBe(0);

    // Raise so the away seat must fold (not free-check) when action lands.
    table.applyAction(0, { type: "raise", amount: 100 });
    expect(table.getPublicState().currentActorSeat).toBe(1);
    expect(table.setSkipped(1, true, "disconnect")).toBe(true);

    const state = table.getPublicState();
    expect(state.phase).toBe("hand-complete");
    expect(state.currentActorSeat).toBeNull();
    expect(table.getLegalActions(0)).toBeNull();
    expect(table.getLegalActions(1)).toBeNull();
    expect(state.nextDealerSeat).toBe(1);
    expect(
      state.actionLog.some(
        (e) => e.seatId === 1 && e.action.includes("Fold (away)")
      )
    ).toBe(true);
    for (const seat of state.seats) {
      if (seat.chipCount === 0) expect(seat.allIn).toBe(false);
    }
    expect(table.isTournamentComplete()).toBe(false);
    expect(table.startHand()).toBe(true);
  });

  it("eliminates busted all-in seats and still allows the next hand", () => {
    const table = new TableEngine(testTableConfig());
    table.addPlayer(0, "sanjay", "Sanjay", null, 1000);
    table.addPlayer(1, "short", "srcoyne", null, 25);

    table.startHand();
    // SB/BB posts leave short stack all-in; Sanjay calls to showdown/award.
    const actor = table.getPublicState().currentActorSeat!;
    if (table.getLegalActions(actor)?.canCall) {
      table.applyAction(actor, { type: "call" });
    } else if (table.getLegalActions(actor)?.canCheck) {
      table.applyAction(actor, { type: "check" });
    }

    let guard = 0;
    while (
      table.getPublicState().phase !== "hand-complete" &&
      guard++ < 20
    ) {
      const seat = table.getPublicState().currentActorSeat;
      if (seat === null) break;
      const legal = table.getLegalActions(seat);
      if (!legal) break;
      if (legal.canCheck) table.applyAction(seat, { type: "check" });
      else if (legal.canCall) table.applyAction(seat, { type: "call" });
      else table.applyAction(seat, { type: "fold" });
    }

    const state = table.getPublicState();
    expect(state.phase).toBe("hand-complete");
    expect(state.currentActorSeat).toBeNull();
    const busted = state.seats.filter((s) => s.chipCount === 0);
    for (const seat of busted) {
      expect(seat.allIn).toBe(false);
    }
    if (table.isTournamentComplete()) {
      expect(table.getActivePlayerCount()).toBe(1);
    } else {
      expect(table.startHand()).toBe(true);
    }
  });

  it("after flop bet-raise-fold, next seat is clockwise of folder not the bettor", () => {
    const table = new TableEngine(testTableConfig());
    // Seats ascending clockwise: Sanjay → siv → lcot → srcoyne → Sanjay
    table.addPlayer(0, "sanjay", "Sanjay", null, 2000);
    table.addPlayer(1, "siv", "sivnayar123", null, 2000);
    table.addPlayer(2, "lcot", "lcot", null, 2000);
    table.addPlayer(3, "srcoyne", "srcoyne", null, 2000);

    // BTN = srcoyne (3) so flop first-to-act is Sanjay (0).
    const randomSpy = vi.spyOn(Math, "random").mockReturnValue(0.9);
    table.randomizeDealerButton();
    randomSpy.mockRestore();
    expect(table.getPublicState().dealerSeat).toBe(3);
    table.startHand();
    expect(table.getPublicState().dealerSeat).toBe(3);

    // Limp to flop.
    while (table.getPublicState().phase === "preflop") {
      const actor = table.getPublicState().currentActorSeat!;
      const legal = table.getLegalActions(actor)!;
      if (legal.canCheck) table.applyAction(actor, { type: "check" });
      else table.applyAction(actor, { type: "call" });
    }
    expect(table.getPublicState().phase).toBe("flop");
    expect(table.getPublicState().currentActorSeat).toBe(0);

    table.applyAction(0, { type: "bet", amount: 150 });
    expect(table.getPublicState().currentActorSeat).toBe(1);
    table.applyAction(1, { type: "raise", amount: 300 });
    expect(table.getPublicState().currentActorSeat).toBe(2);
    table.applyAction(2, { type: "fold" });

    // Must be srcoyne (3), not Sanjay (0) — the #42 failure mode.
    expect(table.getPublicState().currentActorSeat).toBe(3);
    table.applyAction(3, { type: "call" });
    expect(table.getPublicState().currentActorSeat).toBe(0);
    table.applyAction(0, { type: "call" });
    expect(table.getPublicState().phase).toBe("turn");
  });

  it("next-to-act walks sparse seats clockwise (gaps in seat ids)", () => {
    const table = new TableEngine(testTableConfig());
    table.addPlayer(0, "u1", "Alice", null, 1000);
    table.addPlayer(2, "u2", "Bob", null, 1000);
    table.addPlayer(5, "u3", "Carol", null, 1000);

    const randomSpy = vi.spyOn(Math, "random").mockReturnValue(0.5);
    // activeSeats [0,2,5]; floor(0.5*3)=1 → dealer seat 2.
    table.randomizeDealerButton();
    randomSpy.mockRestore();
    table.startHand();

    // BTN 2 / SB 5 / BB 0; UTG = seat after BB = 2.
    expect(table.getPublicState().dealerSeat).toBe(2);
    expect(table.getPublicState().currentActorSeat).toBe(2);
    table.applyAction(2, { type: "call" });
    expect(table.getPublicState().currentActorSeat).toBe(5);
    table.applyAction(5, { type: "call" });
    expect(table.getPublicState().currentActorSeat).toBe(0);
    table.applyAction(0, { type: "check" });
    expect(table.getPublicState().phase).toBe("flop");
    // Flop: first to act is seat after dealer 2 → 5.
    expect(table.getPublicState().currentActorSeat).toBe(5);
    table.applyAction(5, { type: "bet", amount: 50 });
    expect(table.getPublicState().currentActorSeat).toBe(0);
    table.applyAction(0, { type: "fold" });
    expect(table.getPublicState().currentActorSeat).toBe(2);
  });

  it("showdown: better hand wins after opponent calls all-in", () => {
    const table = new TableEngine(testTableConfig());
    table.addPlayer(0, "u2", "Bob", null, 500);
    table.addPlayer(1, "u1", "Alice", null, 1000);
    table.startHand();
    table.applyAction(table.getPublicState().currentActorSeat!, { type: "fold" });
    table.startHand();

    const snap = table.toSnapshot();
    const bob = snap.players.find((p) => p.seatId === 0)!;
    const alice = snap.players.find((p) => p.seatId === 1)!;
    bob.holeCards = ["Ad", "Ah"];
    alice.holeCards = ["Kd", "Kh"];
    snap.deck = ["2c", "3d", "7h", "8s", "9c", "4h", "5h", "6h", "Jc", "Qc"];

    const rigged = TableEngine.fromSnapshot(snap);
    const bobSeat = 0;
    expect(rigged.getPublicState().currentActorSeat).toBe(bobSeat);
    expect(rigged.applyAction(bobSeat, { type: "all-in" })).toBe(true);
    expect(rigged.getPublicState().currentActorSeat).toBe(1);
    expect(rigged.getLegalActions(1)?.canCall).toBe(true);

    expect(rigged.applyAction(1, { type: "call" })).toBe(true);

    const events = rigged.drainEvents();
    const handResult = events.find((e) => e.type === "handResult");
    expect(handResult).toBeDefined();
    const result = handResult!.payload as import("@poker/protocol").HandResult;
    expect(result.winners[0]!.seatId).toBe(bobSeat);
    expect(result.winners[0]!.wonByFold).toBe(false);
    expect(result.winners[0]!.handName).toContain("Pair");
    expect(result.shownCards).toHaveLength(2);
    const bobShown = result.shownCards.find((s) => s.seatId === bobSeat);
    expect(bobShown?.holeCards).toEqual(["Ad", "Ah"]);
    expect(bobShown?.bestHand.length).toBe(5);

    const finalState = rigged.getPublicState();
    expect(finalState.phase).toBe("hand-complete");
    expect(finalState.seats).toHaveLength(2);
    expect(finalState.seats.some((s) => s.seatId === 1)).toBe(true);
  });

  it("all-in with zero chips does not end tournament before opponent acts", () => {
    const table = new TableEngine(testTableConfig());
    table.addPlayer(0, "u1", "Alice", null, 6190);
    table.addPlayer(1, "u2", "Bob", null, 3061);
    table.startHand();

    let actor = table.getPublicState().currentActorSeat!;
    table.applyAction(actor, { type: "call" });
    actor = table.getPublicState().currentActorSeat!;
    table.applyAction(actor, { type: "check" });

    actor = table.getPublicState().currentActorSeat!;
    table.applyAction(actor, { type: "bet", amount: 849 });
    actor = table.getPublicState().currentActorSeat!;
    table.applyAction(actor, { type: "call" });

    expect(table.getPublicState().phase).toBe("turn");
    const bobSeat = table
      .getPublicState()
      .seats.find((s) => s.displayName === "Bob")!.seatId;
    const aliceSeat = table
      .getPublicState()
      .seats.find((s) => s.displayName === "Alice")!.seatId;

    let turnActor = table.getPublicState().currentActorSeat!;
    if (turnActor !== bobSeat) {
      table.applyAction(turnActor, { type: "check" });
    }
    expect(table.getPublicState().currentActorSeat).toBe(bobSeat);
    table.applyAction(bobSeat, { type: "all-in" });

    const state = table.getPublicState();
    expect(state.phase).toBe("turn");
    expect(table.getActivePlayerCount()).toBe(2);
    expect(table.isTournamentComplete()).toBe(false);

    expect(state.currentActorSeat).toBe(aliceSeat);
    expect(table.getLegalActions(aliceSeat)?.canCall).toBe(true);
    expect(table.getLegalActions(aliceSeat)?.canFold).toBe(true);

    const events = table.drainEvents();
    expect(events.some((e) => e.type === "handResult")).toBe(false);
  });

  it("tournament completes only after busted player is eliminated post-hand", () => {
    const table = new TableEngine(testTableConfig());
    table.addPlayer(0, "u1", "Alice", null, 2000);
    table.addPlayer(1, "u2", "Bob", null, 500);
    table.startHand();

    const bobSeat = table.getPublicState().currentActorSeat!;
    table.applyAction(bobSeat, { type: "all-in" });

    expect(table.isTournamentComplete()).toBe(false);

    const aliceSeat = table.getPublicState().currentActorSeat!;
    table.applyAction(aliceSeat, { type: "call" });

    expect(table.getPublicState().phase).toBe("hand-complete");
    const snap = table.toSnapshot();
    const bob = snap.players.find((p) => p.seatId === bobSeat)!;
    if (bob.chips === 0) {
      expect(bob.eliminated).toBe(true);
      expect(table.isTournamentComplete()).toBe(true);
    } else {
      expect(table.getActivePlayerCount()).toBe(2);
    }
  });

  it("keeps busted players in public seats as eliminated Out watchers without new cards", () => {
    const table = new TableEngine(testTableConfig());
    table.addPlayer(0, "u1", "Alice", null, 5000);
    table.addPlayer(1, "u2", "Bob", null, 200);
    table.addPlayer(2, "u3", "Carol", null, 5000);
    table.startHand();

    const snap = table.toSnapshot();
    const bob = snap.players.find((p) => p.seatId === 1)!;
    bob.chips = 0;
    bob.eliminated = true;
    bob.holeCards = ["2c", "3d"];
    snap.eliminationOrder = [1];
    snap.phase = "hand-complete";
    snap.currentActorSeat = null;
    snap.board = ["Kc", "Kd", "Kh", "9s", "9c"];

    const restored = TableEngine.fromSnapshot(snap);
    const reviewing = restored.getPublicState();
    expect(reviewing.seats).toHaveLength(3);
    expect(reviewing.seats.find((s) => s.seatId === 1)!.eliminated).toBe(true);

    expect(restored.startHand()).toBe(true);
    const next = restored.getPublicState();
    expect(next.seats).toHaveLength(3);
    const bobNext = next.seats.find((s) => s.seatId === 1)!;
    expect(bobNext.eliminated).toBe(true);
    expect(bobNext.chipCount).toBe(0);
    expect(restored.getHoleCards(1)).toEqual([]);
    expect(next.currentActorSeat).not.toBe(1);
    expect(restored.getHoleCards(0)).toHaveLength(2);
    expect(restored.getHoleCards(2)).toHaveLength(2);
    expect(next.seats.filter((s) => !s.eliminated)).toHaveLength(2);
  });

  it("facing sole all-in opponent: call or fold only", () => {
    const table = new TableEngine(testTableConfig());
    table.addPlayer(0, "u1", "Alice", null, 10000);
    table.addPlayer(1, "u2", "Bob", null, 250);
    table.startHand();

    const bobSeat = table.getPublicState().currentActorSeat!;
    expect(table.applyAction(bobSeat, { type: "all-in" })).toBe(true);

    const aliceSeat = table.getPublicState().currentActorSeat!;
    const legal = table.getLegalActions(aliceSeat);
    expect(legal).not.toBeNull();
    expect(legal!.canCall).toBe(true);
    expect(legal!.canFold).toBe(true);
    expect(legal!.canRaise).toBe(false);
    expect(legal!.canBet).toBe(false);
    expect(legal!.minRaiseTo).toBe(0);
  });

  it("no hand result emitted before opponent responds to all-in", () => {
    const table = new TableEngine(testTableConfig());
    table.addPlayer(0, "u1", "Alice", null, 1000);
    table.addPlayer(1, "u2", "Bob", null, 1000);
    table.startHand();

    const sb = table.getPublicState().seats.find((s) => s.isSmallBlind)!.seatId;
    const bb = table.getPublicState().seats.find((s) => s.isBigBlind)!.seatId;
    table.applyAction(sb, { type: "call" });
    table.applyAction(bb, { type: "all-in" });

    const state = table.getPublicState();
    expect(state.phase).toBe("preflop");
    expect(state.currentActorSeat).toBe(sb);
    expect(state.phase).not.toBe("hand-complete");

    const events = table.drainEvents();
    expect(events.some((e) => e.type === "handResult")).toBe(false);
    expect(table.getLegalActions(sb)?.canCall).toBe(true);
    expect(table.getLegalActions(sb)?.canFold).toBe(true);
  });

  it("returns uncalled all-in excess when opponent folds", () => {
    const table = new TableEngine(testTableConfig());
    table.addPlayer(0, "u1", "Alice", null, 10000);
    table.addPlayer(1, "u2", "Bob", null, 250);
    table.startHand();

    const bobSeat = table.getPublicState().currentActorSeat!;
    expect(table.applyAction(bobSeat, { type: "all-in" })).toBe(true);

    const aliceSeat = table.getPublicState().currentActorSeat!;
    expect(table.applyAction(aliceSeat, { type: "fold" })).toBe(true);

    expect(table.getPublicState().phase).toBe("hand-complete");

    const bob = table.toSnapshot().players.find((p) => p.seatId === bobSeat)!;
    const alice = table.toSnapshot().players.find((p) => p.seatId === aliceSeat)!;
    // Bob started 250: matched 50 vs Alice BB, won contested pot of 100 (+50 net).
    expect(bob.chips).toBe(300);
    expect(alice.chips).toBe(9950);

    const events = table.drainEvents();
    const handResult = events.find((e) => e.type === "handResult");
    expect(handResult).toBeDefined();
    const result = handResult!.payload as import("@poker/protocol").HandResult;
    expect(result.totalAwarded).toBe(100);
    expect(result.winners).toHaveLength(1);
    expect(result.winners[0]!.seatId).toBe(bobSeat);
    expect(result.winners[0]!.amount).toBe(100);
    expect(result.winners[0]!.wonByFold).toBe(true);
  });

  it("fold awards pot with wonByFold true", () => {
    const table = new TableEngine(testTableConfig());
    table.addPlayer(0, "u1", "Alice", null, 1000);
    table.addPlayer(1, "u2", "Bob", null, 1000);
    table.startHand();

    const actor = table.getPublicState().currentActorSeat!;
    table.applyAction(actor, { type: "fold" });

    const events = table.drainEvents();
    const handResult = events.find((e) => e.type === "handResult");
    expect(handResult).toBeDefined();
    const result = handResult!.payload as import("@poker/protocol").HandResult;
    expect(result.winners[0]!.wonByFold).toBe(true);
  });

  it("fold-win winner can optionally show cards without blocking next deal", () => {
    const table = new TableEngine(testTableConfig());
    table.addPlayer(0, "u1", "Alice", null, 1000);
    table.addPlayer(1, "u2", "Bob", null, 1000);
    table.startHand();

    const folder = table.getPublicState().currentActorSeat!;
    const winnerSeat = folder === 0 ? 1 : 0;
    expect(table.applyAction(folder, { type: "fold" })).toBe(true);
    expect(table.getPublicState().phase).toBe("hand-complete");
    table.drainEvents();

    expect(table.canShowCards(winnerSeat)).toBe(true);
    expect(table.canShowCards(folder)).toBe(false);

    const holeBefore = table.getHoleCards(winnerSeat);
    expect(holeBefore).toHaveLength(2);

    expect(table.showCards(winnerSeat)).toBe(true);
    expect(table.canShowCards(winnerSeat)).toBe(false);
    expect(table.showCards(winnerSeat)).toBe(false);

    const events = table.drainEvents();
    const shown = events.find((e) => e.type === "cardsShown");
    expect(shown).toBeDefined();
    const payload = shown!.payload as import("@poker/protocol").ShownHand;
    expect(payload.seatId).toBe(winnerSeat);
    expect(payload.holeCards).toEqual(holeBefore);

    const showsEntry = table
      .getPublicState()
      .actionLog.find((e) => e.action === "Shows" && e.seatId === winnerSeat);
    expect(showsEntry).toBeDefined();
    expect(showsEntry!.cards).toEqual(holeBefore);

    // Still hand-complete — next deal is not blocked.
    expect(table.getPublicState().phase).toBe("hand-complete");
    expect(table.startHand()).toBe(true);
    expect(table.getPublicState().phase).toBe("preflop");
    expect(table.canShowCards(winnerSeat)).toBe(false);
  });

  it("skipped players still post blinds", () => {
    const table = new TableEngine(testTableConfig());
    table.addPlayer(0, "u1", "Alice", null, 1000);
    table.addPlayer(1, "u2", "Bob", null, 1000);
    table.addPlayer(2, "u3", "Carol", null, 1000);
    expect(table.setSkipped(0, true)).toBe(true);
    table.startHand();

    const seats = table.getPublicState().seats;
    const alice = seats.find((s) => s.seatId === 0)!;
    expect(alice.skipped).toBe(true);
    const blindsPosted =
      alice.isSmallBlind || alice.isBigBlind
        ? alice.betThisRound > 0
        : true;
    expect(blindsPosted).toBe(true);
    if (alice.isSmallBlind) expect(alice.betThisRound).toBe(25);
    if (alice.isBigBlind) expect(alice.betThisRound).toBe(50);
  });

  it("Away/skipped seats are still dealt hole cards then auto check/fold", () => {
    const table = new TableEngine(testTableConfig());
    table.addPlayer(0, "u1", "Alice", null, 1000);
    table.addPlayer(1, "u2", "Bob", null, 1000);
    table.addPlayer(2, "u3", "Carol", null, 1000);
    expect(table.setSkipped(1, true, "host")).toBe(true);
    expect(table.setSkipped(2, true, "disconnect")).toBe(true);
    table.startHand();

    expect(table.getHoleCards(0)).toHaveLength(2);
    expect(table.getHoleCards(1)).toHaveLength(2);
    expect(table.getHoleCards(2)).toHaveLength(2);

    // Auto-act through preflop for Away seats; live Alice can still act.
    let guard = 0;
    while (guard++ < 24) {
      const st = table.getPublicState();
      if (st.phase !== "preflop") break;
      const actor = st.currentActorSeat;
      if (actor === null) break;
      if (table.isSkipped(actor)) {
        table.resolveSkippedActors();
        continue;
      }
      const legal = table.getLegalActions(actor)!;
      if (legal.canCall) {
        expect(table.applyAction(actor, { type: "call" })).toBe(true);
      } else if (legal.canCheck) {
        expect(table.applyAction(actor, { type: "check" })).toBe(true);
      } else {
        break;
      }
    }

    const after = table.getPublicState();
    expect(
      after.actionLog.some(
        (e) => e.seatId === 1 && e.action.includes("(sit-out)")
      )
    ).toBe(true);
    expect(
      after.actionLog.some(
        (e) => e.seatId === 2 && e.action.includes("(away)")
      )
    ).toBe(true);

    // Mark Back — cleared seat can act manually again next opportunity.
    table.setSkipped(1, false);
    expect(table.isSkipped(1)).toBe(false);
  });

  it("skipped player auto-folds when facing a bet", () => {
    const table = new TableEngine(testTableConfig());
    table.addPlayer(0, "u1", "Alice", null, 1000);
    table.addPlayer(1, "u2", "Bob", null, 1000);
    table.addPlayer(2, "u3", "Carol", null, 1000);
    table.startHand();

    const actor = table.getPublicState().currentActorSeat!;
    table.setSkipped(actor, true);

    const state = table.getPublicState();
    const skippedSeat = state.seats.find((s) => s.seatId === actor)!;
    expect(skippedSeat.skipped).toBe(true);
    expect(skippedSeat.folded).toBe(true);
    expect(state.currentActorSeat).not.toBe(actor);
    expect(state.actionLog.some((e) => e.action.includes("sit-out"))).toBe(
      true
    );
  });

  it("action timeout folds facing a bet without sitting out", () => {
    const table = new TableEngine(testTableConfig());
    table.addPlayer(0, "u1", "Alice", null, 1000);
    table.addPlayer(1, "u2", "Bob", null, 1000);
    table.addPlayer(2, "u3", "Carol", null, 1000);
    table.startHand();

    const actor = table.getPublicState().currentActorSeat!;
    expect(table.applyActionTimeout(actor)).toBe(true);

    const state = table.getPublicState();
    const seat = state.seats.find((s) => s.seatId === actor)!;
    expect(seat.folded).toBe(true);
    expect(seat.skipped).toBe(false);
    expect(seat.skipReason).toBeNull();
    expect(state.actionLog.some((e) => e.action === "Fold (timeout)")).toBe(
      true
    );
  });

  it("action timeout checks when free without sitting out", () => {
    const table = new TableEngine(testTableConfig());
    table.addPlayer(0, "u1", "Alice", null, 1000);
    table.addPlayer(1, "u2", "Bob", null, 1000);
    table.startHand();

    // HU: SB acts first preflop; after SB calls, BB can check for free.
    const sb = table.getPublicState().seats.find((s) => s.isSmallBlind)!;
    expect(table.applyAction(sb.seatId, { type: "call" })).toBe(true);
    const bb = table.getPublicState().seats.find((s) => s.isBigBlind)!;
    expect(table.getPublicState().currentActorSeat).toBe(bb.seatId);
    expect(table.applyActionTimeout(bb.seatId)).toBe(true);

    const state = table.getPublicState();
    const seat = state.seats.find((s) => s.seatId === bb.seatId)!;
    expect(seat.folded).toBe(false);
    expect(seat.skipped).toBe(false);
    expect(state.actionLog.some((e) => e.action === "Check (timeout)")).toBe(
      true
    );
  });

  it("skipped BB checks when action is free", () => {
    const table = new TableEngine(testTableConfig());
    table.addPlayer(0, "u1", "Alice", null, 1000);
    table.addPlayer(1, "u2", "Bob", null, 1000);
    table.startHand();

    const state0 = table.getPublicState();
    const bb = state0.seats.find((s) => s.isBigBlind)!;
    const sb = state0.seats.find((s) => s.isSmallBlind)!;
    // HU: SB acts first; fold so BB has free option
    expect(state0.currentActorSeat).toBe(sb.seatId);
    table.setSkipped(bb.seatId, true);
    expect(table.applyAction(sb.seatId, { type: "fold" })).toBe(true);

    // Hand ends when SB folds — BB never needs to act. Use limped pot instead:
    const table2 = new TableEngine(testTableConfig());
    table2.addPlayer(0, "u1", "Alice", null, 1000);
    table2.addPlayer(1, "u2", "Bob", null, 1000);
    table2.addPlayer(2, "u3", "Carol", null, 1000);
    table2.startHand();

    const s = table2.getPublicState();
    const bb2 = s.seats.find((x) => x.isBigBlind)!;
    table2.setSkipped(bb2.seatId, true);

    // Everyone calls to BB so BB faces a check
    let guard = 0;
    while (guard++ < 20) {
      const st = table2.getPublicState();
      if (st.phase !== "preflop") break;
      const actor = st.currentActorSeat;
      if (actor === null) break;
      if (actor === bb2.seatId) break;
      const legal = table2.getLegalActions(actor)!;
      if (legal.canCall) {
        expect(table2.applyAction(actor, { type: "call" })).toBe(true);
      } else if (legal.canCheck) {
        expect(table2.applyAction(actor, { type: "check" })).toBe(true);
      } else {
        break;
      }
    }

    const after = table2.getPublicState();
    const bbAfter = after.seats.find((x) => x.seatId === bb2.seatId)!;
    // Either auto-checked (sit-out) and advanced, or still to act then resolve
    if (after.currentActorSeat === bb2.seatId) {
      table2.resolveSkippedActors();
    }
    const final = table2.getPublicState();
    const bbFinal = final.seats.find((x) => x.seatId === bb2.seatId)!;
    expect(bbFinal.folded).toBe(false);
    expect(
      final.actionLog.some(
        (e) => e.seatId === bb2.seatId && e.action.includes("Check (sit-out)")
      )
    ).toBe(true);
  });

  it("clearing skip lets the player act again next turn", () => {
    const table = new TableEngine(testTableConfig());
    table.addPlayer(0, "u1", "Alice", null, 1000);
    table.addPlayer(1, "u2", "Bob", null, 1000);
    table.addPlayer(2, "u3", "Carol", null, 1000);
    table.startHand();

    const actor = table.getPublicState().currentActorSeat!;
    // Skip a different player so the hand continues
    const other = table
      .getPublicState()
      .seats.find((s) => s.seatId !== actor && !s.folded)!;
    table.setSkipped(other.seatId, true);
    expect(table.isSkipped(other.seatId)).toBe(true);
    table.setSkipped(other.seatId, false);
    expect(table.isSkipped(other.seatId)).toBe(false);
  });

  it("rejects manual actions while skipped", () => {
    const table = new TableEngine(testTableConfig());
    table.addPlayer(0, "u1", "Alice", null, 1000);
    table.addPlayer(1, "u2", "Bob", null, 1000);
    table.addPlayer(2, "u3", "Carol", null, 1000);
    table.startHand();

    const actor = table.getPublicState().currentActorSeat!;
    const player = table.toSnapshot().players.find((p) => p.seatId === actor)!;
    player.skipped = true;
    // Force skipped without auto-resolve by restoring
    const snap = table.toSnapshot();
    const p = snap.players.find((x) => x.seatId === actor)!;
    p.skipped = true;
    const table2 = TableEngine.fromSnapshot(snap);
    expect(table2.applyAction(actor, { type: "fold" })).toBe(false);
    table2.resolveSkippedActors();
    expect(table2.getPublicState().seats.find((s) => s.seatId === actor)!.folded).toBe(
      true
    );
  });

  it("sits out a non-actor disconnect without touching the current actor", () => {
    const table = new TableEngine(testTableConfig());
    table.addPlayer(0, "u1", "Host Bot", null, 5000);
    table.addPlayer(1, "u2", "Guest Bot", null, 5000);
    table.addPlayer(2, "u3", "Guest Big", null, 5000);
    table.startHand();

    const actor = table.getPublicState().currentActorSeat!;
    const bb = table.getPublicState().seats.find((s) => s.isBigBlind)!;
    expect(bb.seatId).not.toBe(actor);

    const beforeLog = table.getPublicState().actionLog.map((e) => e.id);
    expect(table.setSkipped(bb.seatId, true, "disconnect")).toBe(true);

    const state = table.getPublicState();
    expect(state.currentActorSeat).toBe(actor);
    expect(state.seats.find((s) => s.seatId === bb.seatId)!.skipped).toBe(true);
    expect(state.seats.find((s) => s.seatId === bb.seatId)!.skipReason).toBe(
      "disconnect"
    );
    expect(state.seats.find((s) => s.seatId === actor)!.skipped).toBe(false);
    expect(state.seats.find((s) => s.seatId === actor)!.folded).toBe(false);
    expect(
      state.actionLog.filter(
        (e) =>
          !beforeLog.includes(e.id) &&
          (e.action.includes("sit-out") || e.action.includes("away"))
      )
    ).toEqual([]);
  });

  it("stores skipReason and auto-folds disconnect sits as away", () => {
    const table = new TableEngine(testTableConfig());
    table.addPlayer(0, "u1", "Alice", null, 1000);
    table.addPlayer(1, "u2", "Bob", null, 1000);
    table.addPlayer(2, "u3", "Carol", null, 1000);
    table.startHand();

    const actor = table.getPublicState().currentActorSeat!;
    expect(table.setSkipped(actor, true, "disconnect")).toBe(true);
    expect(table.getSkipReason(actor)).toBe("disconnect");

    const state = table.getPublicState();
    const seat = state.seats.find((s) => s.seatId === actor)!;
    expect(seat.skipped).toBe(true);
    expect(seat.skipReason).toBe("disconnect");
    expect(seat.folded).toBe(true);
    expect(
      state.actionLog.some(
        (e) => e.seatId === actor && e.action.includes("Fold (away)")
      )
    ).toBe(true);
  });

  it("does not let a disconnect skip overwrite a host sit-out", () => {
    const table = new TableEngine(testTableConfig());
    table.addPlayer(0, "u1", "Alice", null, 1000);
    table.addPlayer(1, "u2", "Bob", null, 1000);
    table.addPlayer(2, "u3", "Carol", null, 1000);
    table.startHand();

    const other = table
      .getPublicState()
      .seats.find(
        (s) => s.seatId !== table.getPublicState().currentActorSeat
      )!;
    table.setSkipped(other.seatId, true, "host");
    table.setSkipped(other.seatId, true, "disconnect");
    expect(table.getSkipReason(other.seatId)).toBe("host");
    expect(table.isSkipped(other.seatId)).toBe(true);
  });

  it("lets a host sit-out take over a disconnect sit", () => {
    const table = new TableEngine(testTableConfig());
    table.addPlayer(0, "u1", "Alice", null, 1000);
    table.addPlayer(1, "u2", "Bob", null, 1000);
    table.addPlayer(2, "u3", "Carol", null, 1000);
    table.startHand();

    const other = table
      .getPublicState()
      .seats.find(
        (s) => s.seatId !== table.getPublicState().currentActorSeat
      )!;
    table.setSkipped(other.seatId, true, "disconnect");
    expect(table.getSkipReason(other.seatId)).toBe("disconnect");
    table.setSkipped(other.seatId, true, "host");
    expect(table.getSkipReason(other.seatId)).toBe("host");
  });

  it("clears skipReason when the player is unsitted", () => {
    const table = new TableEngine(testTableConfig());
    table.addPlayer(0, "u1", "Alice", null, 1000);
    table.addPlayer(1, "u2", "Bob", null, 1000);
    table.setSkipped(0, true, "timeout");
    expect(table.getSkipReason(0)).toBe("timeout");
    table.setSkipped(0, false);
    expect(table.getSkipReason(0)).toBeNull();
    expect(table.isSkipped(0)).toBe(false);
  });

  it("resumes disconnect sits the way a reconnect would", () => {
    const table = new TableEngine(testTableConfig());
    table.addPlayer(0, "u1", "Alice", null, 1000);
    table.addPlayer(1, "u2", "Bob", null, 1000);
    table.addPlayer(2, "u3", "Carol", null, 1000);
    table.setSkipped(1, true, "disconnect");
    table.setSkipped(2, true, "host");

    for (const seatId of [1, 2]) {
      if (shouldResumeOnReconnect(table.getSkipReason(seatId))) {
        table.setSkipped(seatId, false);
      }
    }

    expect(table.isSkipped(1)).toBe(false);
    expect(table.isSkipped(2)).toBe(true);
    expect(table.getSkipReason(2)).toBe("host");
  });

  it("does not label an unmatched shove as a live side pot", () => {
    const table = new TableEngine(testTableConfig(5000));
    table.addPlayer(0, "u1", "Host", null, 5000);
    table.addPlayer(1, "u2", "Guest", null, 5000);
    table.addPlayer(2, "u3", "GuestBig", null, 5000);
    table.startHand();

    const actor = table.getPublicState().currentActorSeat!;
    expect(table.applyAction(actor, { type: "all-in" })).toBe(true);

    const state = table.getPublicState();
    expect(state.phase).toBe("preflop");
    // Covered/unmatched shove with nobody continuing past it → one pot, no
    // Main/Side/Uncalled chrome (F5: fake Uncalled on pending all-ins).
    expect(state.pots).toHaveLength(1);
    expect(state.uncalledAmount ?? 0).toBe(0);
    expect(state.pots[0]!.amount).toBe(state.totalPot);
    expect(state.pots.some((p) => p.amount === 4950)).toBe(false);
  });

  it("live blinds do not show Main/Uncalled before anyone acts", () => {
    const table = new TableEngine(testTableConfig(5000));
    table.addPlayer(0, "u1", "Host", null, 5000);
    table.addPlayer(1, "u2", "Guest", null, 5000);
    table.addPlayer(2, "u3", "GuestBig", null, 5000);
    table.startHand();

    const state = table.getPublicState();
    expect(state.phase).toBe("preflop");
    expect(state.pots).toHaveLength(1);
    expect(state.uncalledAmount ?? 0).toBe(0);
    expect(state.pots[0]!.amount).toBe(state.totalPot);
    expect(state.totalPot).toBe(state.smallBlind + state.bigBlind);
  });

  it("covered all-in stays a single live pot until someone bets more", () => {
    const table = new TableEngine(testTableConfig(5000));
    table.addPlayer(0, "u1", "Host", null, 5000);
    table.addPlayer(1, "u2", "Bot", null, 5000);
    table.addPlayer(2, "u3", "Phone", null, 5000);
    table.addPlayer(3, "u4", "Big", null, 4900);

    const randomSpy = vi.spyOn(Math, "random").mockReturnValue(0);
    table.randomizeDealerButton();
    randomSpy.mockRestore();
    table.startHand();

    // BTN 0 / SB 1 / BB 2 / UTG 3 (Big). Big shoves covered stack.
    expect(table.getPublicState().currentActorSeat).toBe(3);
    expect(table.applyAction(3, { type: "all-in" })).toBe(true);

    const afterShove = table.getPublicState();
    expect(afterShove.pots).toHaveLength(1);
    expect(afterShove.uncalledAmount ?? 0).toBe(0);
    expect(afterShove.pots[0]!.amount).toBe(afterShove.totalPot);

    // Fold Host (BTN), call Bot (SB), call Phone (BB).
    expect(table.applyAction(0, { type: "fold" })).toBe(true);
    expect(table.applyAction(1, { type: "call" })).toBe(true);
    const afterBot = table.getPublicState();
    expect(afterBot.pots).toHaveLength(1);
    expect(afterBot.uncalledAmount ?? 0).toBe(0);
    expect(afterBot.pots[0]!.amount).toBe(afterBot.totalPot);

    expect(table.applyAction(2, { type: "call" })).toBe(true);
    const afterAll = table.getPublicState();
    // Still a single contested pot (covered all-in, equal contributions).
    expect(afterAll.pots).toHaveLength(1);
    expect(afterAll.uncalledAmount ?? 0).toBe(0);
    expect(afterAll.pots[0]!.amount).toBe(afterAll.totalPot);
  });

  it("keeps awarded pot labels after showdown resets bets", () => {
    const table = new TableEngine(testTableConfig());
    table.addPlayer(0, "u1", "Alice", null, 500);
    table.addPlayer(1, "u2", "Bob", null, 1200);
    table.addPlayer(2, "u3", "Carol", null, 1200);
    table.startHand();

    let guard = 0;
    while (guard++ < 30) {
      const st = table.getPublicState();
      if (st.phase === "hand-complete" || st.currentActorSeat === null) break;
      const legal = table.getLegalActions(st.currentActorSeat);
      if (!legal) break;
      if (legal.canAllIn) {
        expect(table.applyAction(st.currentActorSeat, { type: "all-in" })).toBe(
          true
        );
      } else if (legal.canCall) {
        expect(table.applyAction(st.currentActorSeat, { type: "call" })).toBe(
          true
        );
      } else if (legal.canCheck) {
        expect(table.applyAction(st.currentActorSeat, { type: "check" })).toBe(
          true
        );
      } else {
        break;
      }
    }

    const state = table.getPublicState();
    expect(state.phase).toBe("hand-complete");
    expect(state.totalPot).toBeGreaterThan(0);
    expect(state.pots.length).toBeGreaterThanOrEqual(1);
    expect(state.seats.every((s) => s.totalBet === 0)).toBe(true);
  });

  it("auto-acts a skipped actor restored from snapshot", () => {
    const table = new TableEngine(testTableConfig());
    table.addPlayer(0, "u1", "Alice", null, 1000);
    table.addPlayer(1, "u2", "Bob", null, 1000);
    table.addPlayer(2, "u3", "Carol", null, 1000);
    table.startHand();

    const actor = table.getPublicState().currentActorSeat!;
    const snap = table.toSnapshot();
    const player = snap.players.find((p) => p.seatId === actor)!;
    player.skipped = true;
    player.skipReason = "disconnect";
    const restored = TableEngine.fromSnapshot(snap);
    expect(restored.getPublicState().currentActorSeat).toBe(actor);

    restored.resolveSkippedActors();
    const after = restored.getPublicState();
    expect(after.currentActorSeat).not.toBe(actor);
    expect(after.seats.find((s) => s.seatId === actor)!.folded).toBe(true);
  });

  it("fold-created contribution levels do not invent side pots or double Wins", () => {
    const table = new TableEngine(testTableConfig());
    table.addPlayer(0, "u1", "Alice", null, 2000);
    table.addPlayer(1, "u2", "Bob", null, 2000);
    table.addPlayer(2, "u3", "Carol", null, 2000);

    const randomSpy = vi.spyOn(Math, "random").mockReturnValue(0);
    table.randomizeDealerButton();
    randomSpy.mockRestore();
    table.startHand();

    // BTN 0 / SB 1 / BB 2 / UTG 0. Call → SB call → BB check to flop.
    expect(table.getPublicState().dealerSeat).toBe(0);
    table.applyAction(0, { type: "call" });
    table.applyAction(1, { type: "call" });
    table.applyAction(2, { type: "check" });
    expect(table.getPublicState().phase).toBe("flop");

    // Carol folds after putting in blinds/calls; Alice & Bob build a pot.
    expect(table.getPublicState().currentActorSeat).toBe(1);
    table.applyAction(1, { type: "check" });
    table.applyAction(2, { type: "fold" });
    table.applyAction(0, { type: "bet", amount: 100 });
    table.applyAction(1, { type: "call" });

    // No all-in: live table must show a single pot layer.
    const mid = table.getPublicState();
    expect(mid.pots).toHaveLength(1);
    expect(mid.uncalledAmount ?? 0).toBe(0);

    // Check down to showdown.
    while (table.getPublicState().phase !== "hand-complete") {
      const st = table.getPublicState();
      if (st.currentActorSeat === null) break;
      const legal = table.getLegalActions(st.currentActorSeat)!;
      if (legal.canCheck) {
        table.applyAction(st.currentActorSeat, { type: "check" });
      } else if (legal.canCall) {
        table.applyAction(st.currentActorSeat, { type: "call" });
      } else {
        break;
      }
    }

    const done = table.getPublicState();
    expect(done.phase).toBe("hand-complete");
    expect(done.pots).toHaveLength(1);
    const winLines = done.actionLog.filter(
      (e) => e.handNumber === done.handNumber && e.action.startsWith("Wins ")
    );
    expect(winLines).toHaveLength(1);
  });

  it("showdown returns uncalled shove excess without a Side/Wins line", () => {
    const table = new TableEngine(testTableConfig());
    table.addPlayer(0, "u1", "Short", null, 300);
    table.addPlayer(1, "u2", "Mid", null, 500);
    table.addPlayer(2, "u3", "Big", null, 5000);

    const randomSpy = vi.spyOn(Math, "random").mockReturnValue(0);
    table.randomizeDealerButton();
    randomSpy.mockRestore();
    table.startHand();

    // BTN 0 / SB 1 / BB 2. Short all-in, Mid all-in, Big calls (leaves uncalled).
    expect(table.getPublicState().currentActorSeat).toBe(0);
    table.applyAction(0, { type: "all-in" });
    table.applyAction(1, { type: "all-in" });
    table.applyAction(2, { type: "all-in" });

    const done = table.getPublicState();
    expect(done.phase).toBe("hand-complete");
    // Contested layers only — unmatched Big chips are not a Side pot.
    expect(done.pots.every((p) => (p.contributorCount ?? 2) >= 2)).toBe(true);
    expect(done.pots.some((p) => (p.contributorCount ?? 2) === 1)).toBe(false);

    const events = table.drainEvents();
    const handResult = events.find((e) => e.type === "handResult");
    expect(handResult).toBeDefined();
    const result = handResult!.payload as import("@poker/protocol").HandResult;
    // One aggregated Wins row per seat that actually won contested pots.
    const winsBySeat = new Map<number, number>();
    for (const w of result.winners) {
      winsBySeat.set(w.seatId, (winsBySeat.get(w.seatId) ?? 0) + 1);
    }
    for (const count of winsBySeat.values()) {
      expect(count).toBe(1);
    }

    const winLines = done.actionLog.filter(
      (e) => e.handNumber === done.handNumber && e.action.startsWith("Wins ")
    );
    const seatsLogged = winLines.map((e) => e.seatId);
    expect(new Set(seatsLogged).size).toBe(seatsLogged.length);
  });

  it("coalesces multi-pot Wins for one player while keeping real side pots", () => {
    const table = new TableEngine(testTableConfig());
    table.addPlayer(0, "u1", "Short", null, 200);
    table.addPlayer(1, "u2", "DeepA", null, 2000);
    table.addPlayer(2, "u3", "DeepB", null, 2000);

    const randomSpy = vi.spyOn(Math, "random").mockReturnValue(0);
    table.randomizeDealerButton();
    randomSpy.mockRestore();
    table.startHand();

    const snap = table.toSnapshot();
    const short = snap.players.find((p) => p.seatId === 0)!;
    const deepA = snap.players.find((p) => p.seatId === 1)!;
    const deepB = snap.players.find((p) => p.seatId === 2)!;
    short.holeCards = ["2c", "3d"];
    deepA.holeCards = ["Ad", "Ah"];
    deepB.holeCards = ["Kd", "Kh"];
    // Burn/deal order for runout after preflop all-in.
    snap.deck = ["As", "Kc", "7h", "8d", "9s", "2h", "3h", "4h", "5c", "6c"];
    const rigged = TableEngine.fromSnapshot(snap);

    expect(rigged.getPublicState().currentActorSeat).toBe(0);
    rigged.applyAction(0, { type: "all-in" });
    rigged.applyAction(1, { type: "all-in" });
    rigged.applyAction(2, { type: "call" });

    const done = rigged.getPublicState();
    expect(done.phase).toBe("hand-complete");
    // Short all-in + continuing deep stacks → real Main + Side.
    expect(done.pots.length).toBeGreaterThanOrEqual(2);

    const events = rigged.drainEvents();
    const handResult = events.find((e) => e.type === "handResult");
    const result = handResult!.payload as import("@poker/protocol").HandResult;
    expect(new Set(result.winners.map((w) => w.seatId)).size).toBe(
      result.winners.length
    );

    const winLines = done.actionLog.filter(
      (e) => e.handNumber === done.handNumber && e.action.startsWith("Wins ")
    );
    expect(winLines).toHaveLength(result.winners.length);
    // DeepA (aces) should take every contested pot in one coalesced Wins line.
    const deepAWins = winLines.filter((e) => e.seatId === 1);
    expect(deepAWins).toHaveLength(1);
  });
});
