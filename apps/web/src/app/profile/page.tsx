"use client";

import { useSession } from "next-auth/react";
import { useRouter, useSearchParams } from "next/navigation";
import { Suspense, useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { formatCents, getAvatarUrl } from "@/lib/utils";
import { BrandLockup } from "@/components/BrandMark";
import { AvatarPicker } from "@/components/profile/AvatarPicker";
import type { AvatarOption } from "@/lib/avatars";
import {
  needsProfileSetup,
  needsSettleUpPrompt,
} from "@/lib/profileSetup";
import {
  SETTLE_UP_DISCLAIMER,
  SETTLE_UP_HINTS,
  SETTLE_UP_LABELS,
  SETTLE_UP_PROVIDERS,
  type SettleUpMethod,
  type SettleUpProvider,
} from "@/lib/settleUp";

interface Stats {
  tournamentsPlayed: number;
  wins: number;
  itmCount: number;
  totalBuyInCents: number;
  totalPayoutCents: number;
}

interface HistoryItem {
  finishPosition: number | null;
  payoutCents: number;
  tournament: { name: string; buyInCents: number; finishedAt: string | null };
}

interface ProfileUser {
  displayName: string;
  displayNameSet: boolean;
  email: string;
  avatarUrl: string | null;
  settleUpMethods: SettleUpMethod[];
}

function ProfilePageContent() {
  const { data: session, status, update: updateSession } = useSession();
  const router = useRouter();
  const searchParams = useSearchParams();
  const welcome = searchParams.get("welcome") === "1";
  const [stats, setStats] = useState<Stats | null>(null);
  const [history, setHistory] = useState<HistoryItem[]>([]);
  const [user, setUser] = useState<ProfileUser | null>(null);
  const [nameDraft, setNameDraft] = useState("");
  const [nameSaving, setNameSaving] = useState(false);
  const [nameError, setNameError] = useState("");
  const [nameSaved, setNameSaved] = useState(false);
  const [settleDraft, setSettleDraft] = useState<
    Partial<Record<SettleUpProvider, string>>
  >({});
  const [settleSaving, setSettleSaving] = useState(false);
  const [settleError, setSettleError] = useState("");
  const [settleSaved, setSettleSaved] = useState(false);
  const [loadError, setLoadError] = useState("");

  useEffect(() => {
    if (status === "unauthenticated") router.push("/login");
  }, [status, router]);

  useEffect(() => {
    if (status !== "authenticated") return;
    let cancelled = false;
    setLoadError("");
    fetch("/api/profile")
      .then(async (r) => {
        const data = await r.json().catch(() => ({}));
        if (!r.ok) {
          throw new Error(data.error || "Could not load profile");
        }
        return data;
      })
      .then((data) => {
        if (cancelled) return;
        setStats(data.stats);
        setHistory(data.history ?? []);
        setUser(data.user ?? null);
        setNameDraft(data.user?.displayName ?? "");
        const methods = (data.user?.settleUpMethods ?? []) as SettleUpMethod[];
        const draft: Partial<Record<SettleUpProvider, string>> = {};
        for (const m of methods) draft[m.provider] = m.contact;
        setSettleDraft(draft);
      })
      .catch((err: unknown) => {
        if (cancelled) return;
        setLoadError(
          err instanceof Error ? err.message : "Could not load profile"
        );
      });
    return () => {
      cancelled = true;
    };
  }, [status]);

  const handleAvatarSelect = useCallback(
    async (avatar: AvatarOption) => {
      const res = await fetch("/api/profile", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ avatarUrl: avatar.url }),
      });
      if (!res.ok) throw new Error("Failed to save");
      const data = await res.json();
      setUser(data.user);
      await updateSession({ image: data.user.avatarUrl });
    },
    [updateSession]
  );

  async function saveDisplayName() {
    const trimmed = nameDraft.trim();
    if (trimmed === user?.displayName && user.displayNameSet) return;

    setNameSaving(true);
    setNameError("");
    setNameSaved(false);

    const res = await fetch("/api/profile", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ displayName: trimmed }),
    });
    const data = await res.json().catch(() => ({}));
    setNameSaving(false);

    if (!res.ok) {
      setNameError(data.error || "Could not save name");
      return;
    }

    setUser(data.user);
    setNameDraft(data.user.displayName);
    await updateSession({ name: data.user.displayName });
    setNameSaved(true);
    setTimeout(() => setNameSaved(false), 2000);
  }

  async function saveSettleUp() {
    const methods: SettleUpMethod[] = [];
    for (const provider of SETTLE_UP_PROVIDERS) {
      const contact = settleDraft[provider]?.trim() ?? "";
      if (contact) methods.push({ provider, contact });
    }

    setSettleSaving(true);
    setSettleError("");
    setSettleSaved(false);

    const res = await fetch("/api/profile", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ settleUpMethods: methods }),
    });
    const data = await res.json().catch(() => ({}));
    setSettleSaving(false);

    if (!res.ok) {
      setSettleError(data.error || "Could not save settle-up methods");
      return;
    }

    setUser(data.user);
    const draft: Partial<Record<SettleUpProvider, string>> = {};
    for (const m of (data.user.settleUpMethods ?? []) as SettleUpMethod[]) {
      draft[m.provider] = m.contact;
    }
    setSettleDraft(draft);
    setSettleSaved(true);
    setTimeout(() => setSettleSaved(false), 2000);
  }

  if (loadError) {
    return (
      <div className="min-h-screen flex flex-col items-center justify-center gap-3 p-6">
        <p className="text-red-400 text-center">{loadError}</p>
        <button
          type="button"
          onClick={() => window.location.reload()}
          className="px-4 py-2 rounded-lg bg-slate-800 hover:bg-slate-700 text-sm"
        >
          Retry
        </button>
        <Link href="/dashboard" className="text-emerald-400 text-sm hover:underline">
          ← Back to dashboard
        </Link>
      </div>
    );
  }

  if (!stats || !user) {
    return (
      <div className="min-h-screen flex items-center justify-center">
        <p className="text-slate-400">Loading profile...</p>
      </div>
    );
  }

  const net = stats.totalPayoutCents - stats.totalBuyInCents;
  const roi =
    stats.totalBuyInCents > 0
      ? ((net / stats.totalBuyInCents) * 100).toFixed(1)
      : "0.0";
  const itmPct =
    stats.tournamentsPlayed > 0
      ? Math.round((stats.itmCount / stats.tournamentsPlayed) * 100)
      : 0;
  const winPct =
    stats.tournamentsPlayed > 0
      ? Math.round((stats.wins / stats.tournamentsPlayed) * 100)
      : 0;

  const avatarSrc = getAvatarUrl(user.displayName, user.avatarUrl);
  const setupNeeded = needsProfileSetup(user);
  const settlePrompt = needsSettleUpPrompt(user);
  const showWelcome = welcome || setupNeeded;
  const nameUnconfirmed = !user.displayNameSet;
  const avatarUnpicked = !user.avatarUrl;

  return (
    <div className="min-h-screen p-6 max-w-2xl mx-auto">
      <div className="flex items-center justify-between gap-3 mb-4">
        <BrandLockup />
        <div className="flex items-center gap-3 shrink-0">
          {session?.user?.isAdmin && (
            <Link href="/admin" className="text-slate-400 text-sm hover:text-slate-200">
              Admin
            </Link>
          )}
          <Link href="/dashboard" className="text-emerald-400 text-sm hover:underline">
            ← Dashboard
          </Link>
        </div>
      </div>

      {showWelcome && (
        <div className="mb-6 rounded-xl border border-amber-500/40 bg-amber-500/10 p-4">
          <p className="font-semibold text-amber-300">
            {welcome ? "Welcome — finish your profile" : "Finish your profile"}
          </p>
          <p className="text-sm text-slate-300 mt-1">
            Set your username, pick an avatar (any DiceBear style), and add any
            settle-up payout links friends should use. Settle-up is optional;
            you can keep playing without it.
          </p>
          <ol className="mt-3 text-sm text-slate-300 list-decimal list-inside space-y-1">
            <li className={nameUnconfirmed ? "text-amber-200" : "text-slate-500"}>
              Username {nameUnconfirmed ? "(needed)" : "✓"}
            </li>
            <li className={avatarUnpicked ? "text-amber-200" : "text-slate-500"}>
              Avatar {avatarUnpicked ? "(needed)" : "✓"}
            </li>
            <li className={settlePrompt ? "text-amber-200" : "text-slate-500"}>
              Settle-up links {settlePrompt ? "(optional)" : "✓"}
            </li>
          </ol>
        </div>
      )}

      <div className="flex items-center gap-4 mt-4 mb-6">
        <img
          src={avatarSrc}
          alt=""
          className="w-20 h-20 rounded-full ring-2 ring-emerald-600/50"
        />
        <div>
          <h1 className="text-2xl font-bold">{user.displayName}</h1>
          <p className="text-slate-400">{user.email}</p>
          {nameUnconfirmed && (
            <p className="text-xs text-amber-400/90 mt-1">
              Suggested from your email — save a name below
            </p>
          )}
        </div>
      </div>

      <section
        className={`mb-8 rounded-xl p-4 border ${
          nameUnconfirmed
            ? "bg-slate-900 border-amber-500/40"
            : "bg-slate-900 border-slate-800"
        }`}
      >
        <h2 className="text-sm font-semibold text-slate-400 mb-3">Display name</h2>
        <p className="text-xs text-slate-500 mb-3">
          {nameUnconfirmed
            ? "Prefill is the part of your email before @. Save it or pick something friends will recognize."
            : "Shown at the table and on game night rosters."}
        </p>
        <div className="flex flex-col sm:flex-row gap-2">
          <input
            type="text"
            value={nameDraft}
            onChange={(e) => {
              setNameDraft(e.target.value);
              setNameError("");
              setNameSaved(false);
            }}
            maxLength={32}
            className="flex-1 px-4 py-2 rounded-lg bg-slate-800 border border-slate-700 focus:border-emerald-500 focus:outline-none"
            placeholder={user.displayName || "Your name"}
          />
          <button
            type="button"
            onClick={saveDisplayName}
            disabled={
              nameSaving ||
              nameDraft.trim().length < 2 ||
              (nameDraft.trim() === user.displayName && user.displayNameSet)
            }
            className="px-5 py-2 bg-emerald-600 hover:bg-emerald-500 rounded-lg font-medium text-sm disabled:opacity-50 shrink-0"
          >
            {nameSaving ? "Saving…" : "Save name"}
          </button>
        </div>
        {nameError && (
          <p className="text-red-400 text-sm mt-2">{nameError}</p>
        )}
        {nameSaved && (
          <p className="text-emerald-400 text-sm mt-2">Name updated.</p>
        )}
      </section>

      <AvatarPicker
        currentUrl={user.avatarUrl}
        onSelect={handleAvatarSelect}
        prompt={avatarUnpicked}
      />

      <section
        className={`mb-8 rounded-xl p-4 border bg-slate-900 ${
          showWelcome && settlePrompt
            ? "border-amber-500/40"
            : "border-slate-800"
        }`}
      >
        <h2 className="text-sm font-semibold text-slate-400 mb-1">
          Preferred settle-up
        </h2>
        <p className="text-xs text-slate-500 mb-4">{SETTLE_UP_DISCLAIMER}</p>
        <div className="space-y-3">
          {SETTLE_UP_PROVIDERS.map((provider) => {
            const enabled = settleDraft[provider] !== undefined;
            return (
              <div
                key={provider}
                className="rounded-lg border border-slate-800 bg-slate-950/50 p-3"
              >
                <label className="flex items-center gap-2 text-sm font-medium text-slate-200">
                  <input
                    type="checkbox"
                    checked={enabled}
                    onChange={(e) => {
                      setSettleSaved(false);
                      setSettleError("");
                      setSettleDraft((prev) => {
                        const next = { ...prev };
                        if (e.target.checked) next[provider] = prev[provider] ?? "";
                        else delete next[provider];
                        return next;
                      });
                    }}
                    className="rounded border-slate-600 text-emerald-500 focus:ring-emerald-500"
                  />
                  {SETTLE_UP_LABELS[provider]}
                </label>
                {enabled && (
                  <input
                    type="text"
                    value={settleDraft[provider] ?? ""}
                    onChange={(e) => {
                      setSettleSaved(false);
                      setSettleError("");
                      setSettleDraft((prev) => ({
                        ...prev,
                        [provider]: e.target.value,
                      }));
                    }}
                    maxLength={128}
                    placeholder={SETTLE_UP_HINTS[provider]}
                    className="mt-2 w-full px-3 py-2 rounded-lg bg-slate-800 border border-slate-700 focus:border-emerald-500 focus:outline-none text-sm"
                  />
                )}
              </div>
            );
          })}
        </div>
        <button
          type="button"
          onClick={saveSettleUp}
          disabled={settleSaving}
          className="mt-4 px-5 py-2 bg-emerald-600 hover:bg-emerald-500 rounded-lg font-medium text-sm disabled:opacity-50"
        >
          {settleSaving ? "Saving…" : "Save settle-up"}
        </button>
        {settleError && (
          <p className="text-red-400 text-sm mt-2">{settleError}</p>
        )}
        {settleSaved && (
          <p className="text-emerald-400 text-sm mt-2">Saved.</p>
        )}
      </section>

      <div className="grid grid-cols-2 md:grid-cols-3 gap-4 mb-8">
        {[
          { label: "Tournaments", value: stats.tournamentsPlayed },
          { label: "Wins", value: `${stats.wins} (${winPct}%)` },
          { label: "ITM", value: `${itmPct}%` },
          { label: "Total Buy-in", value: formatCents(stats.totalBuyInCents) },
          { label: "Total Payout", value: formatCents(stats.totalPayoutCents) },
          { label: "ROI", value: `${roi}%` },
        ].map((s) => (
          <div
            key={s.label}
            className="bg-slate-900 rounded-xl p-4 border border-slate-800"
          >
            <p className="text-slate-400 text-sm">{s.label}</p>
            <p className="text-xl font-bold">{s.value}</p>
          </div>
        ))}
      </div>

      <h2 className="text-lg font-semibold mb-4">History</h2>
      {history.length === 0 ? (
        <p className="text-slate-400">No tournament history yet.</p>
      ) : (
        <div className="space-y-2">
          {history.map((h, i) => (
            <div
              key={i}
              className="bg-slate-900 rounded-lg p-3 border border-slate-800 flex justify-between"
            >
              <div>
                <p className="font-medium">{h.tournament.name}</p>
                <p className="text-slate-400 text-sm">
                  Buy-in: {formatCents(h.tournament.buyInCents)}
                </p>
              </div>
              <div className="text-right">
                <p className="font-semibold">#{h.finishPosition ?? "—"}</p>
                {h.payoutCents > 0 && (
                  <p className="text-emerald-400 text-sm">
                    +{formatCents(h.payoutCents)}
                  </p>
                )}
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

export default function ProfilePage() {
  return (
    <Suspense
      fallback={
        <div className="min-h-screen flex items-center justify-center">
          <p className="text-slate-400">Loading profile...</p>
        </div>
      }
    >
      <ProfilePageContent />
    </Suspense>
  );
}
