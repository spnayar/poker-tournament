"use client";

import { useEffect, useRef, useState } from "react";
import { AnimatePresence, motion } from "framer-motion";
import { lastActionTone } from "@/lib/lastActionStyle";
import { formatActionReadout } from "./actionReadout";

const READABLE_MS = 2800;

export type ActionReadout = {
  id: string;
  displayName: string;
  action: string;
};

/**
 * Nonblocking center readout so the table can see who acted without the Action Log.
 * Stays long enough to read, then auto-dismisses. pointer-events: none.
 */
export function ActionReadoutOverlay({
  readout,
}: {
  readout: ActionReadout | null;
}) {
  const [visible, setVisible] = useState<ActionReadout | null>(null);
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    if (!readout) return;
    setVisible(readout);
    if (timerRef.current) clearTimeout(timerRef.current);
    timerRef.current = setTimeout(() => {
      setVisible((cur) => (cur?.id === readout.id ? null : cur));
    }, READABLE_MS);
    return () => {
      if (timerRef.current) clearTimeout(timerRef.current);
    };
  }, [readout]);

  const tone = visible ? lastActionTone(visible.action) : null;

  return (
    <AnimatePresence>
      {visible && tone ? (
        <motion.div
          key={visible.id}
          className="pointer-events-none absolute inset-0 z-[35] flex items-end justify-center pb-[18%] sm:pb-[20%] px-3"
          initial={{ opacity: 0, y: 8 }}
          animate={{ opacity: 1, y: 0 }}
          exit={{ opacity: 0, y: 4 }}
          transition={{ duration: 0.2 }}
          role="status"
          aria-live="polite"
        >
          <div
            className={`max-w-[20rem] rounded-xl border px-4 py-2.5 sm:px-5 sm:py-3 shadow-[0_10px_36px_rgba(0,0,0,0.55)] backdrop-blur-[2px] ${tone.ring}`}
          >
            <p
              className={`text-center text-base sm:text-lg font-bold leading-snug ${tone.text}`}
            >
              {formatActionReadout(visible.displayName, visible.action)}
            </p>
          </div>
        </motion.div>
      ) : null}
    </AnimatePresence>
  );
}
