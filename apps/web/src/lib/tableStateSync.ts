/**
 * TABLE_STATE apply rules. syncSeq drops true stale duplicates, but a
 * game-server recycle resets the room counter while a long-lived tab still
 * holds a high ref — rejecting those updates leaves everyone but a refreshed
 * client stuck on the prior showdown until hard reload.
 */

export function shouldApplyTableState(opts: {
  incomingSyncSeq: number | undefined;
  localSyncSeq: number;
  incomingHandNumber: number;
  localHandNumber: number;
}): { apply: boolean; nextLocalSyncSeq: number } {
  const {
    incomingSyncSeq,
    localSyncSeq,
    incomingHandNumber,
    localHandNumber,
  } = opts;

  if (typeof incomingSyncSeq !== "number") {
    return { apply: true, nextLocalSyncSeq: localSyncSeq };
  }

  if (incomingSyncSeq >= localSyncSeq) {
    return { apply: true, nextLocalSyncSeq: incomingSyncSeq };
  }

  // Server seq went backwards (process recycle / snapshot restore) but the
  // table has moved on — rebase and apply so Deal advances every client.
  if (incomingHandNumber > localHandNumber) {
    return { apply: true, nextLocalSyncSeq: incomingSyncSeq };
  }

  return { apply: false, nextLocalSyncSeq: localSyncSeq };
}

/** Dismiss between-hands showdown UI once the table has left that hand. */
export function shouldClearHandResultOnTableState(opts: {
  handAdvanced: boolean;
  phase: string;
  currentActorSeat: number | null;
}): boolean {
  if (opts.handAdvanced) return true;

  const livePhase =
    opts.phase !== "hand-complete" &&
    opts.phase !== "showdown" &&
    opts.phase !== "waiting";

  if (livePhase) return true;

  return false;
}
