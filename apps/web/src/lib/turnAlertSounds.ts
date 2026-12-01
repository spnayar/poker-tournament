/**
 * Personal "your turn" alerts — Web Audio so we don't ship voice files.
 * Respects the master sound toggle via getSoundEnabled().
 */

import { getSoundEnabled } from "./sounds";

export const TURN_ALERT_IDS = [
  "ding",
  "knock",
  "yo",
  "your-turn",
  "chime",
  "tap",
] as const;

export type TurnAlertId = (typeof TURN_ALERT_IDS)[number];

export const TURN_ALERT_LABELS: Record<TurnAlertId, string> = {
  ding: "Ding-ding (default)",
  knock: "Knock",
  yo: 'Spoken "Yo!"',
  "your-turn": "You're turn to act!",
  chime: "Soft chime",
  tap: "Light tap",
};

const STORAGE_KEY = "poker-turn-alert";

export function getTurnAlertId(): TurnAlertId {
  if (typeof window === "undefined") return "ding";
  const raw = localStorage.getItem(STORAGE_KEY);
  if (raw && (TURN_ALERT_IDS as readonly string[]).includes(raw)) {
    return raw as TurnAlertId;
  }
  return "ding";
}

export function setTurnAlertId(id: TurnAlertId): void {
  if (typeof window === "undefined") return;
  localStorage.setItem(STORAGE_KEY, id);
}

function audioContext(): AudioContext | null {
  try {
    const AudioCtx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext?: typeof AudioContext })
        .webkitAudioContext;
    if (!AudioCtx) return null;
    return new AudioCtx();
  } catch {
    return null;
  }
}

function tone(
  ctx: AudioContext,
  opts: {
    freq: number;
    start: number;
    dur: number;
    type?: OscillatorType;
    gain?: number;
  }
): void {
  const osc = ctx.createOscillator();
  const gain = ctx.createGain();
  osc.type = opts.type ?? "sine";
  osc.frequency.value = opts.freq;
  gain.gain.value = 0.0001;
  osc.connect(gain);
  gain.connect(ctx.destination);
  const g = opts.gain ?? 0.14;
  gain.gain.exponentialRampToValueAtTime(g, opts.start + 0.02);
  gain.gain.exponentialRampToValueAtTime(0.0001, opts.start + opts.dur);
  osc.start(opts.start);
  osc.stop(opts.start + opts.dur + 0.02);
}

/** Rough spoken-ish blip patterns (not TTS — light and non-annoying). */
function playPattern(id: TurnAlertId): void {
  const ctx = audioContext();
  if (!ctx) return;
  const now = ctx.currentTime;

  switch (id) {
    case "ding":
      tone(ctx, { freq: 880, start: now, dur: 0.12, gain: 0.11 });
      tone(ctx, { freq: 1175, start: now + 0.14, dur: 0.16, gain: 0.1 });
      break;
    case "knock":
      tone(ctx, {
        freq: 120,
        start: now,
        dur: 0.08,
        type: "triangle",
        gain: 0.18,
      });
      tone(ctx, {
        freq: 100,
        start: now + 0.16,
        dur: 0.09,
        type: "triangle",
        gain: 0.16,
      });
      break;
    case "yo":
      // Short rising then fall — suggests "Yo!"
      tone(ctx, { freq: 420, start: now, dur: 0.1, type: "sawtooth", gain: 0.07 });
      tone(ctx, { freq: 560, start: now + 0.08, dur: 0.18, type: "triangle", gain: 0.09 });
      break;
    case "your-turn":
      tone(ctx, { freq: 523, start: now, dur: 0.1, gain: 0.08 });
      tone(ctx, { freq: 659, start: now + 0.12, dur: 0.1, gain: 0.08 });
      tone(ctx, { freq: 784, start: now + 0.24, dur: 0.18, gain: 0.09 });
      break;
    case "chime":
      tone(ctx, { freq: 988, start: now, dur: 0.35, type: "triangle", gain: 0.08 });
      tone(ctx, { freq: 1319, start: now + 0.05, dur: 0.4, type: "sine", gain: 0.06 });
      break;
    case "tap":
      tone(ctx, {
        freq: 640,
        start: now,
        dur: 0.06,
        type: "square",
        gain: 0.05,
      });
      break;
  }

  window.setTimeout(() => {
    void ctx.close().catch(() => undefined);
  }, 900);
}

export function playTurnAlert(id?: TurnAlertId): void {
  if (typeof window === "undefined") return;
  if (!getSoundEnabled()) return;
  playPattern(id ?? getTurnAlertId());
}
