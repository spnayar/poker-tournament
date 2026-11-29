"use client";

import { useMemo, useState } from "react";
import {
  AVATAR_LIBRARY,
  AVATAR_STYLE_FILTERS,
  DICEBEAR_STYLES,
  resolveAvatarUrl,
  type AvatarOption,
} from "@/lib/avatars";

interface AvatarPickerProps {
  currentUrl: string | null;
  onSelect: (avatar: AvatarOption) => Promise<void>;
  prompt?: boolean;
}

export function AvatarPicker({ currentUrl, onSelect, prompt }: AvatarPickerProps) {
  const [styleFilter, setStyleFilter] = useState<string>(DICEBEAR_STYLES[0]!);
  const [savingId, setSavingId] = useState<string | null>(null);
  const [error, setError] = useState("");

  const filtered = useMemo(() => {
    if (styleFilter === "all") return AVATAR_LIBRARY;
    return AVATAR_LIBRARY.filter((a) => a.style === styleFilter);
  }, [styleFilter]);

  async function handleSelect(avatar: AvatarOption) {
    if (avatar.url === currentUrl || savingId) return;
    setError("");
    setSavingId(avatar.id);
    try {
      await onSelect(avatar);
    } catch {
      setError("Could not save avatar. Try again.");
    } finally {
      setSavingId(null);
    }
  }

  return (
    <section
      className={`mb-8 ${
        prompt
          ? "rounded-xl border border-amber-500/40 bg-amber-500/5 p-4"
          : ""
      }`}
    >
      <h2 className="text-lg font-semibold mb-1">Avatar</h2>
      <p className="text-slate-400 text-sm mb-4">
        {prompt
          ? "Pick a look so friends recognize you at the table — every DiceBear style is available."
          : "Browse every DiceBear style, then pick a variant."}
      </p>

      <div className="flex flex-wrap gap-2 mb-4 max-h-36 overflow-y-auto pr-1">
        {AVATAR_STYLE_FILTERS.map((style) => (
          <button
            key={style.id}
            type="button"
            onClick={() => setStyleFilter(style.id)}
            className={`px-3 py-1.5 rounded-full text-sm font-medium transition shrink-0 ${
              styleFilter === style.id
                ? "bg-emerald-600 text-white"
                : "bg-slate-800 text-slate-300 hover:bg-slate-700"
            }`}
          >
            {style.label}
          </button>
        ))}
      </div>

      <div className="grid grid-cols-4 sm:grid-cols-6 md:grid-cols-8 gap-3 max-h-80 overflow-y-auto pr-1">
        {filtered.map((avatar) => {
          const selected =
            avatar.url === currentUrl ||
            avatar.url === resolveAvatarUrl(currentUrl);
          const saving = savingId === avatar.id;
          return (
            <button
              key={avatar.id}
              type="button"
              title={avatar.label}
              data-avatar-id={avatar.id}
              data-avatar-style={avatar.style}
              disabled={!!savingId}
              onClick={() => handleSelect(avatar)}
              className={`relative rounded-xl p-1 transition focus:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500 ${
                selected
                  ? "ring-2 ring-emerald-500 bg-emerald-950/40"
                  : "ring-1 ring-slate-700 hover:ring-emerald-600/60 bg-slate-900"
              } ${savingId && !saving ? "opacity-50" : ""}`}
            >
              <img
                src={avatar.url}
                alt={avatar.label}
                loading="lazy"
                className="w-full aspect-square rounded-lg bg-slate-800"
              />
              {saving && (
                <span className="absolute inset-0 flex items-center justify-center rounded-xl bg-slate-900/70 text-xs text-emerald-400">
                  …
                </span>
              )}
            </button>
          );
        })}
      </div>

      {error && <p className="text-red-400 text-sm mt-3">{error}</p>}
    </section>
  );
}
