"use client";

import { useEffect, useId, useRef } from "react";
import {
  TABLE_FONT_SCALE_LABELS,
  TABLE_FONT_SCALES,
  type TableFontScale,
} from "@/lib/tableUiPreferences";
import {
  TURN_ALERT_IDS,
  TURN_ALERT_LABELS,
  playTurnAlert,
  type TurnAlertId,
} from "@/lib/turnAlertSounds";
import { unlockTableSounds } from "@/lib/sounds";

export interface TableSettingsModalProps {
  open: boolean;
  onClose: () => void;
  soundEnabled: boolean;
  onToggleSound: () => void;
  fontScale: TableFontScale;
  onFontScaleChange: (scale: TableFontScale) => void;
  turnAlert: TurnAlertId;
  onTurnAlertChange: (id: TurnAlertId) => void;
}

/**
 * Table gear settings: font size, master sound, and your-turn alert picker.
 */
export function TableSettingsModal({
  open,
  onClose,
  soundEnabled,
  onToggleSound,
  fontScale,
  onFontScaleChange,
  turnAlert,
  onTurnAlertChange,
}: TableSettingsModalProps) {
  const titleId = useId();
  const panelRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    function onKey(e: KeyboardEvent) {
      if (e.key === "Escape") onClose();
    }
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [open, onClose]);

  useEffect(() => {
    if (!open) return;
    panelRef.current?.querySelector<HTMLElement>("button,select")?.focus();
  }, [open]);

  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-[80] flex items-start justify-end p-3 sm:p-4"
      role="presentation"
    >
      <button
        type="button"
        className="absolute inset-0 bg-slate-950/50"
        aria-label="Close settings"
        onClick={onClose}
      />
      <div
        ref={panelRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        className="relative z-10 w-full max-w-xs rounded-xl border border-slate-600 bg-slate-950 shadow-2xl p-4 space-y-4"
      >
        <div className="flex items-center justify-between gap-2">
          <h2 id={titleId} className="text-sm font-semibold text-slate-100">
            Table settings
          </h2>
          <button
            type="button"
            onClick={onClose}
            className="text-slate-400 hover:text-slate-200 text-xs underline-offset-2 hover:underline"
          >
            Close
          </button>
        </div>

        <label className="block space-y-1.5">
          <span className="text-xs text-slate-400">Text size</span>
          <select
            className="w-full rounded-lg border border-slate-600 bg-slate-900 px-2.5 py-2 text-sm text-slate-100"
            value={fontScale}
            onChange={(e) =>
              onFontScaleChange(e.target.value as TableFontScale)
            }
          >
            {TABLE_FONT_SCALES.map((id) => (
              <option key={id} value={id}>
                {TABLE_FONT_SCALE_LABELS[id]}
              </option>
            ))}
          </select>
        </label>

        <div className="space-y-1.5">
          <span className="text-xs text-slate-400">Sound</span>
          <button
            type="button"
            onClick={() => {
              unlockTableSounds();
              onToggleSound();
            }}
            aria-pressed={soundEnabled}
            className={`w-full rounded-lg border px-2.5 py-2 text-sm text-left transition ${
              soundEnabled
                ? "border-emerald-500/40 bg-emerald-500/10 text-emerald-200"
                : "border-slate-600 bg-slate-900 text-slate-400"
            }`}
          >
            {soundEnabled ? "Sound on" : "Sound off"}
          </button>
        </div>

        <label className="block space-y-1.5">
          <span className="text-xs text-slate-400">Your-turn alert</span>
          <select
            className="w-full rounded-lg border border-slate-600 bg-slate-900 px-2.5 py-2 text-sm text-slate-100 disabled:opacity-50"
            value={turnAlert}
            disabled={!soundEnabled}
            onChange={(e) => {
              const id = e.target.value as TurnAlertId;
              onTurnAlertChange(id);
              unlockTableSounds();
              playTurnAlert(id);
            }}
          >
            {TURN_ALERT_IDS.map((id) => (
              <option key={id} value={id}>
                {TURN_ALERT_LABELS[id]}
              </option>
            ))}
          </select>
          <p className="text-[11px] text-slate-500 leading-snug">
            Plays when it is your turn to act. Off when Sound is off.
          </p>
        </label>
      </div>
    </div>
  );
}

export function TableSettingsGearButton({
  onClick,
}: {
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-label="Table settings"
      title="Table settings"
      className="inline-flex items-center justify-center rounded-lg border border-slate-700 bg-slate-900/80 p-1.5 text-slate-300 hover:bg-slate-800 hover:text-slate-100 transition"
    >
      <svg
        className="w-4 h-4"
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        strokeWidth="2"
        strokeLinecap="round"
        strokeLinejoin="round"
        aria-hidden
      >
        <circle cx="12" cy="12" r="3" />
        <path d="M12 1v2M12 21v2M4.2 4.2l1.4 1.4M18.4 18.4l1.4 1.4M1 12h2M21 12h2M4.2 19.8l1.4-1.4M18.4 5.6l1.4-1.4" />
      </svg>
    </button>
  );
}
