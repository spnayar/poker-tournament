"use client";

import { useEffect, useState } from "react";
import {
  clientClockOffsetMs,
  serverSyncedNowMs,
} from "@poker/protocol";

/**
 * Ticking clock aligned to the latest TABLE_STATE `serverNow`.
 * Resyncs offset whenever a new server stamp arrives so action countdowns
 * match across clients even when local wall clocks drift.
 */
export function useServerSyncedNow(
  serverNow: number | null | undefined,
  active: boolean
): number {
  const [offsetMs, setOffsetMs] = useState(0);
  const [clientNowMs, setClientNowMs] = useState(() => Date.now());

  useEffect(() => {
    if (typeof serverNow !== "number") return;
    setOffsetMs(clientClockOffsetMs(serverNow, Date.now()));
  }, [serverNow]);

  useEffect(() => {
    if (!active) return;
    setClientNowMs(Date.now());
    const id = setInterval(() => setClientNowMs(Date.now()), 250);
    return () => clearInterval(id);
  }, [active, serverNow]);

  return serverSyncedNowMs(clientNowMs, offsetMs);
}
