import {
  SETTLE_UP_PROVIDERS,
  SettleUpMethodsSchema,
  parseSettleUpMethods,
  type SettleUpMethod,
  type SettleUpProvider,
} from "@poker/protocol";

export type { SettleUpMethod, SettleUpProvider };
export { SETTLE_UP_PROVIDERS, parseSettleUpMethods };

export const SETTLE_UP_LABELS: Record<SettleUpProvider, string> = {
  PAYPAL: "PayPal",
  VENMO: "Venmo",
  CASH_APP: "Cash App",
  APPLE_PAY: "Apple Pay",
  ZELLE: "Zelle",
};

export const SETTLE_UP_HINTS: Record<SettleUpProvider, string> = {
  PAYPAL: "Email or paypal.me link",
  VENMO: "Username, phone, or link",
  CASH_APP: "$cashtag or link",
  APPLE_PAY: "Phone or email",
  ZELLE: "Phone or email",
};

export const SETTLE_UP_DISCLAIMER =
  "Poker Table Club does not move money. Friends use these details to settle ledger balances off-site.";

export function settleUpProviderLabel(provider: SettleUpProvider): string {
  return SETTLE_UP_LABELS[provider];
}

export function formatSettleUpMethod(method: SettleUpMethod): string {
  return `${SETTLE_UP_LABELS[method.provider]}: ${method.contact}`;
}

/**
 * Deep link for settle-up methods when we can build one.
 * Venmo opens the app (venmo://) with https fallback for desktop mail clients.
 */
export function settleUpDeepLink(method: SettleUpMethod): string | null {
  const raw = method.contact.trim();
  if (!raw) return null;
  if (/^https?:\/\//i.test(raw)) return raw;

  if (method.provider === "VENMO") {
    const user = raw.replace(/^@/, "").replace(/^venmo\.com\//i, "");
    if (!user) return null;
    // App scheme first — mobile mail clients open Venmo; others may fall through.
    return `venmo://paycharge?txn=pay&recipients=${encodeURIComponent(user)}`;
  }
  if (method.provider === "PAYPAL") {
    if (raw.includes("@") && !raw.includes("paypal.me")) {
      return `https://www.paypal.com/paypalme/${encodeURIComponent(raw)}`;
    }
    const handle = raw.replace(/^@/, "").replace(/^paypal\.me\//i, "");
    return `https://www.paypal.com/paypalme/${encodeURIComponent(handle)}`;
  }
  if (method.provider === "CASH_APP") {
    const tag = raw.replace(/^\$/, "");
    return `https://cash.app/$${encodeURIComponent(tag)}`;
  }
  return null;
}

function escapeAttr(s: string): string {
  return s
    .replace(/&/g, "&amp;")
    .replace(/"/g, "&quot;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;");
}

/** HTML for a settle-up method, linking Venmo (and peers) when possible. */
export function formatSettleUpMethodHtml(method: SettleUpMethod): string {
  const label = SETTLE_UP_LABELS[method.provider];
  const href = settleUpDeepLink(method);
  const contact = escapeAttr(method.contact);
  if (!href) return `${label}: ${contact}`;
  const visible =
    method.provider === "VENMO"
      ? method.contact.startsWith("@")
        ? contact
        : `@${escapeAttr(method.contact.replace(/^@/, ""))}`
      : contact;
  return `${label}: <a href="${escapeAttr(href)}" style="color:#34d399;text-decoration:underline;">${visible}</a>`;
}

/** Validate and normalize a PATCH body for settle-up methods. */
export function parseSettleUpMethodsInput(
  raw: unknown
): { ok: true; methods: SettleUpMethod[] } | { ok: false; error: string } {
  const parsed = SettleUpMethodsSchema.safeParse(raw);
  if (!parsed.success) {
    return {
      ok: false,
      error: "Invalid settle-up methods — pick a provider and add a link, email, or phone",
    };
  }
  return {
    ok: true,
    methods: parsed.data.map((m) => ({
      provider: m.provider,
      contact: m.contact.trim(),
    })),
  };
}
