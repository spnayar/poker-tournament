import { prisma } from "@poker/db";
import { compareFiveCardHands } from "@poker/game-engine";
import {
  computeNightLedger,
  computeSettleTransfers,
  normalizeGamePayouts,
  parseGameFunStats,
  parseSettleUpMethods,
  type Card,
  type GameFunStats,
  type NightLedgerEntry,
  type SettleTransfer,
  type SettleUpMethod,
} from "@poker/protocol";
import { formatRankDisplay } from "./cardDisplay";
import { sendAppEmail } from "./mailer";
import { formatCents } from "./utils";
import {
  absoluteAppUrl,
  clubEmailHtml,
  emailBody,
  emailCta,
  emailFinePrint,
  emailTextLink,
  escapeHtml,
} from "./emailLayout";
import {
  formatSettleUpMethod,
  formatSettleUpMethodHtml,
  SETTLE_UP_DISCLAIMER,
} from "./settleUp";
import { formatFinishPlace, formatSessionLabelShort } from "./labels";
import {
  CLUB_INSTAGRAM_HANDLE,
  CLUB_INSTAGRAM_URL,
} from "./clubContact";

export type NightRecapNamedCount = {
  displayName: string;
  count: number;
};

export type NightRecapFlopSeen = {
  displayName: string;
  /** Rounded 0–100. */
  percent: number;
  seen: number;
  dealt: number;
};

/** One finisher in a tournament — place + ledger P/L after buy-in. */
export type NightRecapPlace = {
  displayName: string;
  finishPosition: number;
  payoutCents: number;
  /** payoutCents − buyInCents for that game. */
  netCents: number;
};

/** Per finished tournament: every seat's place and net after buy-in. */
export type NightRecapGameStanding = {
  gameNumber: number;
  buyInCents: number;
  /** Agreed chip chop — no sole winner. */
  chopped?: boolean;
  places: NightRecapPlace[];
};

export type NightRecapStats = {
  tournamentCount: number;
  totalHands: number;
  /** Finished tournaments with full place + P/L standings. */
  winners: NightRecapGameStanding[];
  /**
   * Profitable cashes only (payout ≥ buy-in for that game), and only for
   * players who finished the night net ≥ 0. Never lists people who ended down.
   */
  itm: NightRecapNamedCount[];
  /** Primary pot winners (largest chip share per hand). */
  handsWon: NightRecapNamedCount[];
  /** Players eliminated by each person. */
  knockouts: NightRecapNamedCount[];
  /** % of dealt hands where the player saw the flop. */
  flopsSeen: NightRecapFlopSeen[];
  largestPot: {
    amountChips: number;
    winnerNames: string[];
    gameNumber: number;
    handNumber: number;
  } | null;
  bestHand: {
    displayName: string;
    handName: string;
    cards: Card[];
    gameNumber: number;
    handNumber: number;
  } | null;
};

export type NightRecapPayload = {
  nightName: string;
  ledger: NightLedgerEntry[];
  transfers: SettleTransfer[];
  settleUpByUserId: Record<string, SettleUpMethod[]>;
  stats: NightRecapStats;
  createUrl: string;
};

function instagramFollowHtml(): string {
  const handle = `@${CLUB_INSTAGRAM_HANDLE}`;
  return `<p style="color:#94a3b8;font-size:13px;margin:0 0 8px;line-height:1.5;">Follow ${emailTextLink(CLUB_INSTAGRAM_URL, handle)} on Instagram</p>`;
}

export function buildNightRecapHtml(payload: NightRecapPayload): string {
  const settlementHtml = renderSettlementBlock(payload);
  const statsHtml = renderStatsBlock(payload.stats);
  const night = escapeHtml(payload.nightName);

  return clubEmailHtml({
    heading: "Chips down!",
    innerHtml: [
      emailBody(
        `What a night at <strong style="color:#e2e8f0;">${night}</strong>. Time to settle the ledger — then bask in the glory.`
      ),
      settlementHtml,
      statsHtml,
      emailCta(payload.createUrl, "Run your own game night"),
      instagramFollowHtml(),
      emailFinePrint(SETTLE_UP_DISCLAIMER),
    ].join("\n    "),
  });
}

export function buildNightRecapText(payload: NightRecapPayload): string {
  const lines: string[] = [
    `Chips down! ${payload.nightName}`,
    "",
    "— Night settlement —",
    "Friends settle off-site. This site never moves money.",
  ];

  for (const row of payload.ledger) {
    const sign = row.netCents >= 0 ? "+" : "";
    lines.push(
      `${row.displayName}: ${sign}${formatCents(row.netCents)} (paid ${formatCents(row.totalBuyInCents)}, won ${formatCents(row.totalPayoutCents)})`
    );
  }

  if (payload.transfers.length > 0) {
    lines.push("", "Suggested pay-outs:");
    for (const t of payload.transfers) {
      lines.push(
        `${t.fromDisplayName} → ${t.toDisplayName}: ${formatCents(t.amountCents)}`
      );
      const methods = payload.settleUpByUserId[t.toUserId] ?? [];
      if (methods.length > 0) {
        lines.push(
          `  Pay ${t.toDisplayName} via: ${methods.map(formatSettleUpMethod).join("; ")}`
        );
      }
    }
  }

  const owed = payload.ledger.filter((r) => r.netCents > 0);
  if (owed.length > 0) {
    lines.push("", "How to pay winners:");
    for (const row of owed) {
      const methods = payload.settleUpByUserId[row.userId] ?? [];
      if (methods.length === 0) {
        lines.push(`${row.displayName}: no settle-up method on profile yet`);
      } else {
        lines.push(
          `${row.displayName}: ${methods.map(formatSettleUpMethod).join("; ")}`
        );
      }
    }
  }

  lines.push("", "— Night highlights —");
  lines.push(
    `Tournaments: ${payload.stats.tournamentCount}`,
    `Hands dealt: ${payload.stats.totalHands}`
  );
  for (const w of payload.stats.winners) {
    const header = w.chopped
      ? `${formatSessionLabelShort(w.gameNumber)} chopped (${formatCents(w.buyInCents)} buy-in)`
      : `${formatSessionLabelShort(w.gameNumber)} (${formatCents(w.buyInCents)} buy-in)`;
    lines.push(header);
    for (const place of w.places) {
      const netSign = place.netCents >= 0 ? "+" : "";
      lines.push(
        `  ${formatFinishPlace(place.finishPosition)} ${place.displayName}: ${netSign}${formatCents(place.netCents)} (payout ${formatCents(place.payoutCents)})`
      );
    }
  }
  if (payload.stats.itm.length > 0) {
    lines.push(
      `In the money (up after buy-in): ${payload.stats.itm.map((r) => `${r.displayName}×${r.count}`).join(", ")}`
    );
  }
  if (payload.stats.bestHand) {
    const bh = payload.stats.bestHand;
    lines.push(
      `Best hand of the night: ${bh.displayName} — ${bh.handName} (${formatCardsPlain(bh.cards)})`
    );
  }
  if (payload.stats.largestPot) {
    const lp = payload.stats.largestPot;
    lines.push(
      `Largest pot: ${formatChipCount(lp.amountChips)} chips (${lp.winnerNames.join(" & ")})`
    );
  }
  if (payload.stats.handsWon.length > 0) {
    lines.push(
      `Hands won: ${payload.stats.handsWon
        .map((r) => `${r.displayName} ${r.count}`)
        .join(", ")}`
    );
  }
  if (payload.stats.flopsSeen.length > 0) {
    lines.push(
      `Flops seen: ${payload.stats.flopsSeen
        .map((r) => `${r.displayName} ${r.percent}%`)
        .join(", ")}`
    );
  }
  if (payload.stats.knockouts.length > 0) {
    lines.push(
      `Most knockouts: ${payload.stats.knockouts
        .map((r) => `${r.displayName} ${r.count}`)
        .join(", ")}`
    );
  }

  lines.push(
    "",
    `Run your own game night: ${payload.createUrl}`,
    `Follow @${CLUB_INSTAGRAM_HANDLE} on Instagram: ${CLUB_INSTAGRAM_URL}`,
    SETTLE_UP_DISCLAIMER
  );
  return lines.join("\n");
}

function renderSettlementBlock(payload: NightRecapPayload): string {
  const rows = payload.ledger
    .map((row) => {
      const color = row.netCents >= 0 ? "#34d399" : "#f87171";
      const sign = row.netCents >= 0 ? "+" : "";
      return `<tr>
        <td style="padding:8px 0;border-bottom:1px solid #334155;color:#e2e8f0;">${escapeHtml(row.displayName)}</td>
        <td style="padding:8px 0;border-bottom:1px solid #334155;text-align:right;font-family:ui-monospace,SFMono-Regular,Menlo,monospace;color:${color};font-weight:600;">${sign}${escapeHtml(formatCents(row.netCents))}</td>
      </tr>`;
    })
    .join("");

  const transferLines =
    payload.transfers.length === 0
      ? `<p style="color:#94a3b8;font-size:13px;margin:12px 0 0;">Everyone's even — nothing to settle.</p>`
      : `<p style="color:#94a3b8;font-size:13px;margin:16px 0 8px;">Suggested pay-outs</p>
    <ul style="margin:0;padding-left:18px;color:#cbd5e1;font-size:14px;line-height:1.6;">
      ${payload.transfers
        .map((t) => {
          const methods = payload.settleUpByUserId[t.toUserId] ?? [];
          const how =
            methods.length > 0
              ? `<br/><span style="color:#94a3b8;font-size:12px;">Pay ${escapeHtml(t.toDisplayName)} via ${methods.map((m) => formatSettleUpMethodHtml(m)).join(" · ")}</span>`
              : `<br/><span style="color:#64748b;font-size:12px;">${escapeHtml(t.toDisplayName)} hasn't set a settle-up method yet — ask them.</span>`;
          return `<li><strong style="color:#e2e8f0;">${escapeHtml(t.fromDisplayName)}</strong> pays <strong style="color:#e2e8f0;">${escapeHtml(t.toDisplayName)}</strong> <span style="color:#fbbf24;font-family:ui-monospace,SFMono-Regular,Menlo,monospace;">${escapeHtml(formatCents(t.amountCents))}</span>${how}</li>`;
        })
        .join("")}
    </ul>`;

  const owedExtra = renderOwedMethods(payload);

  return `<div style="margin:24px 0;padding:16px;border-radius:12px;background:#0f172a;border:1px solid #334155;">
      <h2 style="margin:0 0 4px;font-size:16px;color:#f8fafc;">Night settlement</h2>
      <p style="margin:0 0 12px;color:#94a3b8;font-size:12px;">Ledger balances for friends to settle off-site. We never move money.</p>
      <table style="width:100%;border-collapse:collapse;font-size:14px;">${rows}</table>
      ${transferLines}
      ${owedExtra}
    </div>`;
}

function renderOwedMethods(payload: NightRecapPayload): string {
  const owed = payload.ledger.filter((r) => r.netCents > 0);
  if (owed.length === 0) return "";

  const items = owed
    .map((row) => {
      const methods = payload.settleUpByUserId[row.userId] ?? [];
      const detail =
        methods.length > 0
          ? methods.map((m) => formatSettleUpMethodHtml(m)).join(" · ")
          : `<span style="color:#64748b;">No method on profile yet</span>`;
      return `<li style="margin:0 0 6px;"><strong style="color:#e2e8f0;">${escapeHtml(row.displayName)}</strong> is owed <span style="color:#34d399;font-family:ui-monospace,SFMono-Regular,Menlo,monospace;">${escapeHtml(formatCents(row.netCents))}</span><br/><span style="color:#94a3b8;font-size:12px;">${detail}</span></li>`;
    })
    .join("");

  return `<p style="color:#94a3b8;font-size:13px;margin:16px 0 8px;">How to pay who is owed</p>
    <ul style="margin:0;padding-left:18px;color:#cbd5e1;font-size:14px;line-height:1.5;">${items}</ul>`;
}

function formatChipCount(n: number): string {
  return n.toLocaleString("en-US");
}

const SUIT_SYMBOLS: Record<string, string> = {
  c: "♣",
  d: "♦",
  h: "♥",
  s: "♠",
};

/** Plain-text card list for email (showdown five-card hands only). */
export function formatCardsPlain(cards: Card[]): string {
  return cards
    .map((card) => {
      const rawRank = card.length === 2 ? card[0]! : card.slice(0, -1);
      const rank = formatRankDisplay(rawRank);
      const suit = card[card.length - 1]!;
      return `${rank}${SUIT_SYMBOLS[suit] ?? suit}`;
    })
    .join(" ");
}

function namedCountLine(rows: NightRecapNamedCount[]): string {
  return rows
    .map((r) => {
      const countLabel =
        Number.isInteger(r.count) ? String(r.count) : r.count.toFixed(1);
      return `<strong style="color:#e2e8f0;">${escapeHtml(r.displayName)}</strong> ${countLabel}`;
    })
    .join(" · ");
}

const PIE_COLORS = [
  "#34d399",
  "#fbbf24",
  "#38bdf8",
  "#f472b6",
  "#a78bfa",
  "#fb923c",
  "#94a3b8",
  "#4ade80",
];

/** Simple SVG pie of hands won vs total hands (split pots use fractional wins). */
export function renderHandsWonPie(stats: NightRecapStats): string {
  const total = Math.max(stats.totalHands, 0);
  if (total <= 0 || stats.handsWon.length === 0) return "";

  const slices = stats.handsWon.filter((r) => r.count > 0);
  const wonSum = slices.reduce((s, r) => s + r.count, 0);
  // Remainder (hands with no primary winner attribution) stays dark slate.
  const cx = 60;
  const cy = 60;
  const r = 52;
  let angle = -Math.PI / 2;
  const paths: string[] = [];

  const addSlice = (value: number, color: string) => {
    if (value <= 0) return;
    const sweep = (value / total) * Math.PI * 2;
    const end = angle + sweep;
    const x1 = cx + r * Math.cos(angle);
    const y1 = cy + r * Math.sin(angle);
    const x2 = cx + r * Math.cos(end);
    const y2 = cy + r * Math.sin(end);
    const large = sweep > Math.PI ? 1 : 0;
    paths.push(
      `<path d="M ${cx} ${cy} L ${x1.toFixed(2)} ${y1.toFixed(2)} A ${r} ${r} 0 ${large} 1 ${x2.toFixed(2)} ${y2.toFixed(2)} Z" fill="${color}"/>`
    );
    angle = end;
  };

  slices.forEach((row, i) => {
    addSlice(row.count, PIE_COLORS[i % PIE_COLORS.length]!);
  });
  if (wonSum < total - 0.001) {
    addSlice(total - wonSum, "#1e293b");
  }

  const legend = slices
    .map((row, i) => {
      const pct = Math.round((row.count / total) * 100);
      const countLabel = Number.isInteger(row.count)
        ? String(row.count)
        : row.count.toFixed(1);
      return `<span style="display:inline-block;margin:0 8px 4px 0;"><span style="display:inline-block;width:8px;height:8px;border-radius:2px;background:${PIE_COLORS[i % PIE_COLORS.length]};margin-right:4px;"></span>${escapeHtml(row.displayName)} ${countLabel} (${pct}%)</span>`;
    })
    .join("");

  return `<div style="margin-top:10px;">
      <svg width="120" height="120" viewBox="0 0 120 120" role="img" aria-label="Hands won pie chart" style="display:block;margin:0 auto 8px;">
        <circle cx="${cx}" cy="${cy}" r="${r}" fill="#1e293b"/>
        ${paths.join("")}
      </svg>
      <p style="margin:0;color:#94a3b8;font-size:12px;text-align:center;line-height:1.5;">Of ${total} hands dealt${legend ? `<br/>${legend}` : ""}</p>
    </div>`;
}

function renderGameStandingHtml(game: NightRecapGameStanding): string {
  const title = game.chopped
    ? `${escapeHtml(formatSessionLabelShort(game.gameNumber))} chopped`
    : escapeHtml(formatSessionLabelShort(game.gameNumber));
  const placeRows = game.places
    .map((place) => {
      const netSign = place.netCents >= 0 ? "+" : "";
      const netColor = place.netCents >= 0 ? "#34d399" : "#f87171";
      return `<tr>
          <td style="padding:4px 8px 4px 0;color:#94a3b8;white-space:nowrap;vertical-align:top;">${escapeHtml(formatFinishPlace(place.finishPosition))}</td>
          <td style="padding:4px 8px 4px 0;color:#e2e8f0;vertical-align:top;">${escapeHtml(place.displayName)}</td>
          <td style="padding:4px 0;text-align:right;font-family:ui-monospace,SFMono-Regular,Menlo,monospace;font-weight:600;color:${netColor};vertical-align:top;">${netSign}${escapeHtml(formatCents(place.netCents))}</td>
          <td style="padding:4px 0 4px 10px;text-align:right;color:#64748b;font-size:12px;font-family:ui-monospace,SFMono-Regular,Menlo,monospace;vertical-align:top;">${escapeHtml(formatCents(place.payoutCents))} payout</td>
        </tr>`;
    })
    .join("");

  return `<li style="margin:0 0 14px;list-style:none;">
      <p style="margin:0 0 6px;"><strong style="color:#fbbf24;">${title}</strong> <span style="color:#64748b;font-size:12px;">${escapeHtml(formatCents(game.buyInCents))} buy-in</span></p>
      <table style="width:100%;border-collapse:collapse;font-size:13px;margin:0;">${placeRows}</table>
    </li>`;
}

function renderStatsBlock(stats: NightRecapStats): string {
  const winnerLines =
    stats.winners.length === 0
      ? `<li>No finished tournaments — just good company.</li>`
      : stats.winners.map(renderGameStandingHtml).join("");

  const funFacts: string[] = [];
  if (stats.bestHand) {
    const bh = stats.bestHand;
    funFacts.push(
      `<li><span style="color:#94a3b8;">Best hand of the night</span><br/><strong style="color:#e2e8f0;">${escapeHtml(bh.displayName)}</strong> — ${escapeHtml(bh.handName)} <span style="color:#fbbf24;font-family:ui-monospace,SFMono-Regular,Menlo,monospace;">${escapeHtml(formatCardsPlain(bh.cards))}</span></li>`
    );
  }
  if (stats.largestPot) {
    const lp = stats.largestPot;
    funFacts.push(
      `<li><span style="color:#94a3b8;">Largest pot</span><br/><strong style="color:#fbbf24;font-family:ui-monospace,SFMono-Regular,Menlo,monospace;">${escapeHtml(formatChipCount(lp.amountChips))}</strong> chips — ${escapeHtml(lp.winnerNames.join(" & "))}</li>`
    );
  }
  if (stats.handsWon.length > 0) {
    funFacts.push(
      `<li><span style="color:#94a3b8;">Hands won</span><br/>${namedCountLine(stats.handsWon)}${renderHandsWonPie(stats)}</li>`
    );
  }
  if (stats.flopsSeen.length > 0) {
    funFacts.push(
      `<li><span style="color:#94a3b8;">Flops seen</span><br/>${stats.flopsSeen
        .map(
          (r) =>
            `<strong style="color:#e2e8f0;">${escapeHtml(r.displayName)}</strong> ${r.percent}%`
        )
        .join(" · ")}</li>`
    );
  }
  if (stats.knockouts.length > 0) {
    funFacts.push(
      `<li><span style="color:#94a3b8;">Knockout kings</span><br/>${namedCountLine(stats.knockouts)}</li>`
    );
  }

  const itmLine =
    stats.itm.length > 0
      ? `<p style="color:#94a3b8;font-size:13px;margin:12px 0 0;">In the money <span style="color:#64748b;">(up after buy-in)</span>: ${stats.itm
          .map(
            (r) =>
              `${escapeHtml(r.displayName)}${r.count > 1 ? ` (×${r.count})` : ""}`
          )
          .join(", ")}</p>`
      : "";

  const funFactsBlock =
    funFacts.length > 0
      ? `<p style="color:#94a3b8;font-size:13px;margin:16px 0 8px;">Fun facts</p>
      <ul style="margin:0;padding-left:18px;color:#cbd5e1;font-size:14px;line-height:1.7;">
        ${funFacts.join("")}
      </ul>`
      : "";

  return `<div style="margin:24px 0;">
      <h2 style="margin:0 0 8px;font-size:16px;color:#f8fafc;">Night highlights</h2>
      <p style="color:#94a3b8;font-size:14px;margin:0 0 8px;">
        <strong style="color:#e2e8f0;">${stats.tournamentCount}</strong> tournament${stats.tournamentCount === 1 ? "" : "s"}
        · <strong style="color:#e2e8f0;">${stats.totalHands}</strong> hand${stats.totalHands === 1 ? "" : "s"} dealt
      </p>
      <ul style="margin:0;padding:0;color:#cbd5e1;font-size:14px;line-height:1.6;">
        ${winnerLines}
      </ul>
      ${itmLine}
      ${funFactsBlock}
    </div>`;
}

function sortNamedCounts(
  map: Map<string, NightRecapNamedCount>
): NightRecapNamedCount[] {
  return [...map.values()].sort(
    (a, b) => b.count - a.count || a.displayName.localeCompare(b.displayName)
  );
}

function addCounts(
  target: Map<string, NightRecapNamedCount>,
  byUserId: Record<string, number>,
  nameByUserId: Map<string, string>
): void {
  for (const [userId, count] of Object.entries(byUserId)) {
    if (count <= 0) continue;
    const existing = target.get(userId);
    if (existing) existing.count += count;
    else {
      target.set(userId, {
        displayName: nameByUserId.get(userId) ?? "Player",
        count,
      });
    }
  }
}

function mergeUserCounts(
  target: Map<string, number>,
  byUserId: Record<string, number> | undefined
): void {
  for (const [userId, count] of Object.entries(byUserId ?? {})) {
    if (count <= 0) continue;
    target.set(userId, (target.get(userId) ?? 0) + count);
  }
}

function buildFlopsSeen(
  dealtByUserId: Map<string, number>,
  seenByUserId: Map<string, number>,
  nameByUserId: Map<string, string>
): NightRecapFlopSeen[] {
  const rows: NightRecapFlopSeen[] = [];
  for (const [userId, dealt] of dealtByUserId) {
    if (dealt <= 0) continue;
    const seen = Math.min(seenByUserId.get(userId) ?? 0, dealt);
    rows.push({
      displayName: nameByUserId.get(userId) ?? "Player",
      percent: Math.round((seen / dealt) * 100),
      seen,
      dealt,
    });
  }
  return rows.sort(
    (a, b) =>
      b.percent - a.percent ||
      b.dealt - a.dealt ||
      a.displayName.localeCompare(b.displayName)
  );
}

/**
 * Night "in the money" for recap copy: count non-chop finishes that were
 * not down after buy-in, and only for players whose night ledger is ≥ 0.
 */
export function computeNightItm(opts: {
  buyInCents: number;
  ledger: { userId: string; netCents: number }[];
  games: {
    chopped?: boolean;
    results: { userId: string; displayName: string; payoutCents: number }[];
  }[];
}): NightRecapNamedCount[] {
  const nightNetByUserId = new Map(
    opts.ledger.map((row) => [row.userId, row.netCents] as const)
  );
  const itmCounts = new Map<string, NightRecapNamedCount>();
  for (const g of opts.games) {
    if (g.chopped) continue;
    for (const r of g.results) {
      const netCents = r.payoutCents - opts.buyInCents;
      if (netCents < 0) continue;
      if ((nightNetByUserId.get(r.userId) ?? 0) < 0) continue;
      const existing = itmCounts.get(r.userId);
      if (existing) existing.count += 1;
      else {
        itmCounts.set(r.userId, {
          displayName: r.displayName,
          count: 1,
        });
      }
    }
  }
  return [...itmCounts.values()].sort((a, b) => b.count - a.count);
}

/** Merge per-game funStats into night-level highlight fields. */
export function aggregateNightFunFacts(
  games: { gameNumber: number; funStats: unknown }[],
  nameByUserId: Map<string, string>
): Pick<
  NightRecapStats,
  "handsWon" | "knockouts" | "flopsSeen" | "largestPot" | "bestHand"
> {
  const handsWon = new Map<string, NightRecapNamedCount>();
  const knockouts = new Map<string, NightRecapNamedCount>();
  const handsDealt = new Map<string, number>();
  const flopsSeenCounts = new Map<string, number>();
  let largestPot: NightRecapStats["largestPot"] = null;
  let bestHand: NightRecapStats["bestHand"] = null;
  let bestCards: Card[] | null = null;

  for (const game of games) {
    const stats: GameFunStats = parseGameFunStats(game.funStats);
    addCounts(handsWon, stats.handsWonByUserId, nameByUserId);
    addCounts(knockouts, stats.knockoutsByUserId, nameByUserId);
    mergeUserCounts(handsDealt, stats.handsDealtByUserId);
    mergeUserCounts(flopsSeenCounts, stats.flopsSeenByUserId);

    if (
      stats.largestPot &&
      stats.largestPot.amountChips >
        (largestPot?.amountChips ?? 0)
    ) {
      largestPot = {
        amountChips: stats.largestPot.amountChips,
        winnerNames: stats.largestPot.winnerUserIds.map(
          (id) => nameByUserId.get(id) ?? "Player"
        ),
        gameNumber: game.gameNumber,
        handNumber: stats.largestPot.handNumber,
      };
    }

    if (stats.bestHand) {
      const cards = stats.bestHand.cards;
      if (
        !bestCards ||
        compareFiveCardHands(cards, bestCards) > 0
      ) {
        bestCards = cards;
        bestHand = {
          displayName:
            nameByUserId.get(stats.bestHand.userId) ?? "Player",
          handName: stats.bestHand.handName,
          cards: [...cards],
          gameNumber: game.gameNumber,
          handNumber: stats.bestHand.handNumber,
        };
      }
    }
  }

  return {
    handsWon: sortNamedCounts(handsWon),
    knockouts: sortNamedCounts(knockouts),
    flopsSeen: buildFlopsSeen(handsDealt, flopsSeenCounts, nameByUserId),
    largestPot,
    bestHand,
  };
}

export async function buildNightRecapPayload(
  tournamentId: string
): Promise<NightRecapPayload | null> {
  const tournament = await prisma.tournament.findUnique({
    where: { id: tournamentId },
    include: {
      host: {
        select: {
          id: true,
          displayName: true,
          email: true,
          settleUpMethods: true,
        },
      },
      players: {
        include: {
          user: {
            select: {
              id: true,
              displayName: true,
              email: true,
              settleUpMethods: true,
            },
          },
        },
      },
      games: {
        where: { status: "FINISHED" },
        orderBy: { gameNumber: "asc" },
        include: {
          results: {
            include: {
              user: { select: { id: true, displayName: true } },
            },
            orderBy: { finishPosition: "asc" },
          },
        },
      },
    },
  });

  if (!tournament) return null;

  const roster = tournament.players.map((p) => ({
    userId: p.userId,
    displayName: p.user.displayName,
  }));
  const rosterUserIds = roster.map((p) => p.userId);

  const ledger = computeNightLedger(
    tournament.buyInCents,
    roster,
    tournament.games.map((g) =>
      normalizeGamePayouts(
        g.prizePoolCents,
        g.results.map((r) => ({
          userId: r.userId,
          finishPosition: r.finishPosition,
          payoutCents: r.payoutCents,
        })),
        rosterUserIds
      )
    )
  );

  const transfers = computeSettleTransfers(ledger);

  const settleUpByUserId: Record<string, SettleUpMethod[]> = {};
  for (const p of tournament.players) {
    settleUpByUserId[p.userId] = parseSettleUpMethods(p.user.settleUpMethods);
  }
  if (!settleUpByUserId[tournament.host.id]) {
    settleUpByUserId[tournament.host.id] = parseSettleUpMethods(
      tournament.host.settleUpMethods
    );
  }

  const buyInCents = tournament.buyInCents;
  const winners: NightRecapGameStanding[] = tournament.games.map((g) => ({
    gameNumber: g.gameNumber,
    buyInCents,
    ...(g.chopped ? { chopped: true as const } : {}),
    places: g.results.map((r) => ({
      displayName: r.user.displayName,
      finishPosition: r.finishPosition,
      payoutCents: r.payoutCents,
      netCents: r.payoutCents - buyInCents,
    })),
  }));

  const itm = computeNightItm({
    buyInCents,
    ledger,
    games: tournament.games.map((g) => ({
      chopped: g.chopped,
      results: g.results.map((r) => ({
        userId: r.userId,
        displayName: r.user.displayName,
        payoutCents: r.payoutCents,
      })),
    })),
  });

  const nameByUserId = new Map<string, string>();
  for (const p of tournament.players) {
    nameByUserId.set(p.userId, p.user.displayName);
  }
  nameByUserId.set(tournament.host.id, tournament.host.displayName);
  for (const g of tournament.games) {
    for (const r of g.results) {
      nameByUserId.set(r.userId, r.user.displayName);
    }
  }

  const funFacts = aggregateNightFunFacts(
    tournament.games.map((g) => ({
      gameNumber: g.gameNumber,
      funStats: g.funStats,
    })),
    nameByUserId
  );

  return {
    nightName: tournament.name,
    ledger,
    transfers,
    settleUpByUserId,
    stats: {
      tournamentCount: tournament.games.length,
      totalHands: tournament.games.reduce((sum, g) => sum + g.handsPlayed, 0),
      winners,
      itm,
      ...funFacts,
    },
    createUrl: absoluteAppUrl("/dashboard"),
  };
}

export type NightRecapSendResult = {
  recipients: string[];
  results: { email: string; status: "sent" | "skipped"; id?: string | null }[];
  previewHtml: string;
};

/**
 * Send settlement-first night recap to all participants (and host).
 * Call after host closes the night (`action: "close"` → FINISHED).
 */
export async function sendNightRecapEmail(
  tournamentId: string
): Promise<NightRecapSendResult | null> {
  const tournament = await prisma.tournament.findUnique({
    where: { id: tournamentId },
    include: {
      host: { select: { email: true, displayName: true } },
      players: {
        include: { user: { select: { email: true } } },
      },
    },
  });
  if (!tournament) return null;

  const payload = await buildNightRecapPayload(tournamentId);
  if (!payload) return null;

  const html = buildNightRecapHtml(payload);
  const text = buildNightRecapText(payload);
  const subject = `Settle up — ${tournament.name} recap`;

  const emails = new Set<string>();
  for (const p of tournament.players) {
    const email = p.user.email.trim().toLowerCase();
    if (email) emails.add(email);
  }
  const hostEmail = tournament.host.email.trim().toLowerCase();
  if (hostEmail) emails.add(hostEmail);

  const recipients = [...emails];
  const results: NightRecapSendResult["results"] = [];

  for (const email of recipients) {
    const sent = await sendAppEmail({
      to: email,
      subject,
      html,
      text,
      from: "The Poker Table Club <noreply@mail.pokertableclub.com>",
    });
    if (sent.skipped) {
      results.push({ email, status: "skipped", id: null });
    } else {
      results.push({ email, status: "sent", id: sent.id });
    }
  }

  return { recipients, results, previewHtml: html };
}
