"use client";

import {
  dealPromptButtonLabel,
  dealPromptFooterHint,
  dealPromptToastTitle,
} from "@/lib/dealNextHand";

export interface DealCtaPanelProps {
  dealerName: string;
  canDeal: boolean;
  pending: boolean;
  onDeal: () => void;
  /** True when the viewer is the next button seat. */
  isViewerDealer?: boolean;
  /** Host override while the named dealer is away/missing. */
  dealerAway?: boolean;
  /** Compact when stacked under the win banner. */
  compact?: boolean;
}

/**
 * Prominent between-hands Deal call-to-action. Emerald when you can deal,
 * amber while waiting; host override keeps “Deal for {name}”.
 */
export function DealCtaPanel({
  dealerName,
  canDeal,
  pending,
  onDeal,
  isViewerDealer = false,
  dealerAway = false,
  compact = false,
}: DealCtaPanelProps) {
  const title = canDeal
    ? dealPromptToastTitle({ isViewerDealer, dealerName, dealerAway })
    : `${dealerName}'s deal`;
  const hint = canDeal
    ? dealPromptFooterHint({ isViewerDealer, dealerName })
    : "Waiting for them to deal the next hand.";
  const buttonLabel = dealPromptButtonLabel({
    isViewerDealer,
    dealerName,
    pending,
  });
  const dealAria = pending
    ? "Dealing next hand"
    : isViewerDealer
      ? "Deal next hand"
      : `Deal next hand for ${dealerName}`;

  return (
    <div
      role="status"
      aria-live="polite"
      className={`deal-prompt-toast table-chrome w-full pointer-events-auto rounded-lg ${
        canDeal
          ? "border-emerald-500/50 shadow-[0_12px_40px_rgba(0,0,0,0.55)]"
          : "border-amber-500/40 shadow-[0_12px_40px_rgba(0,0,0,0.45)]"
      } ${
        compact
          ? "px-2.5 py-1.5 sm:px-3 sm:py-2"
          : "max-w-[15rem] sm:max-w-xs px-3 py-2 sm:px-3.5 sm:py-2.5"
      }`}
      data-deal-cta
    >
      <div className="text-center">
        <p
          className={`font-semibold leading-tight ${
            canDeal ? "text-emerald-300" : "text-amber-200"
          } ${compact ? "text-xs sm:text-sm" : "text-sm sm:text-base"}`}
        >
          {title}
        </p>
        <p
          className={`text-slate-400 mt-0.5 leading-snug ${
            compact ? "text-[10px] sm:text-xs" : "text-xs"
          }`}
        >
          {hint}
        </p>
      </div>

      {canDeal ? (
        <div className={`flex justify-center ${compact ? "mt-1.5" : "mt-2"}`}>
          <button
            type="button"
            onClick={onDeal}
            disabled={pending}
            aria-label={dealAria}
            className={`min-w-[7rem] sm:min-w-[8.5rem] px-4 sm:px-5 py-1.5 sm:py-2 bg-emerald-600 hover:bg-emerald-500 rounded-lg font-bold text-xs sm:text-sm text-white whitespace-nowrap disabled:opacity-50 transition-colors focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-emerald-400/70 ${
              pending ? "" : "deal-btn-pulse"
            }`}
          >
            {buttonLabel}
          </button>
        </div>
      ) : (
        <div
          className={`flex items-center justify-center gap-1.5 ${
            compact ? "mt-1.5" : "mt-2"
          }`}
        >
          <span
            aria-hidden
            className="inline-flex h-5 w-5 items-center justify-center rounded-full bg-slate-100 text-slate-900 text-[10px] font-bold border border-amber-500/70"
          >
            D
          </span>
          <span className="text-amber-300 font-semibold text-sm truncate max-w-[12rem]">
            {dealerName}
          </span>
        </div>
      )}
    </div>
  );
}
