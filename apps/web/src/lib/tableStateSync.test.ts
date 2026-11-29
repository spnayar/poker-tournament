import { describe, expect, it } from "vitest";
import {
  shouldApplyTableState,
  shouldClearHandResultOnTableState,
} from "./tableStateSync";

describe("shouldApplyTableState", () => {
  it("applies when syncSeq is missing", () => {
    expect(
      shouldApplyTableState({
        incomingSyncSeq: undefined,
        localSyncSeq: 10,
        incomingHandNumber: 2,
        localHandNumber: 2,
      })
    ).toEqual({ apply: true, nextLocalSyncSeq: 10 });
  });

  it("applies equal or newer syncSeq", () => {
    expect(
      shouldApplyTableState({
        incomingSyncSeq: 5,
        localSyncSeq: 5,
        incomingHandNumber: 1,
        localHandNumber: 1,
      }).apply
    ).toBe(true);
    expect(
      shouldApplyTableState({
        incomingSyncSeq: 6,
        localSyncSeq: 5,
        incomingHandNumber: 1,
        localHandNumber: 1,
      })
    ).toEqual({ apply: true, nextLocalSyncSeq: 6 });
  });

  it("rejects older syncSeq on the same hand (true stale)", () => {
    expect(
      shouldApplyTableState({
        incomingSyncSeq: 3,
        localSyncSeq: 10,
        incomingHandNumber: 2,
        localHandNumber: 2,
      })
    ).toEqual({ apply: false, nextLocalSyncSeq: 10 });
  });

  it("rebases when syncSeq resets but handNumber advanced (P0 deal desync)", () => {
    expect(
      shouldApplyTableState({
        incomingSyncSeq: 2,
        localSyncSeq: 200,
        incomingHandNumber: 3,
        localHandNumber: 1,
      })
    ).toEqual({ apply: true, nextLocalSyncSeq: 2 });
  });
});

describe("shouldClearHandResultOnTableState", () => {
  it("clears whenever the hand number advanced", () => {
    expect(
      shouldClearHandResultOnTableState({
        handAdvanced: true,
        phase: "preflop",
        currentActorSeat: 0,
      })
    ).toBe(true);
    expect(
      shouldClearHandResultOnTableState({
        handAdvanced: true,
        phase: "hand-complete",
        currentActorSeat: null,
      })
    ).toBe(true);
  });

  it("clears on live betting phases even without hand advance", () => {
    expect(
      shouldClearHandResultOnTableState({
        handAdvanced: false,
        phase: "flop",
        currentActorSeat: 1,
      })
    ).toBe(true);
  });

  it("keeps showdown latch while still between hands", () => {
    expect(
      shouldClearHandResultOnTableState({
        handAdvanced: false,
        phase: "hand-complete",
        currentActorSeat: null,
      })
    ).toBe(false);
    expect(
      shouldClearHandResultOnTableState({
        handAdvanced: false,
        phase: "showdown",
        currentActorSeat: null,
      })
    ).toBe(false);
  });
});
