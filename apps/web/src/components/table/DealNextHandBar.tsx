"use client";

import { DealCtaPanel } from "./DealCtaPanel";

interface DealNextHandBarProps {
  dealerName: string;
  canDeal: boolean;
  pending: boolean;
  onDeal: () => void;
  /** True when the viewer is the next button seat. */
  isViewerDealer?: boolean;
  /** Host override while the named dealer is away/missing. */
  dealerAway?: boolean;
  /**
   * When true, render only the CTA panel (parent already centers it —
   * typically stacked under the win banner). When false, own a centered
   * overlay over the felt.
   */
  embedded?: boolean;
}

/**
 * Between-hands deal control. Lives in the table center (same plane as the
 * win banner) so the next action is unmistakable — not a quiet footer row.
 */
export function DealNextHandBar({
  dealerName,
  canDeal,
  pending,
  onDeal,
  isViewerDealer = false,
  dealerAway = false,
  embedded = false,
}: DealNextHandBarProps) {
  const panel = (
    <DealCtaPanel
      dealerName={dealerName}
      canDeal={canDeal}
      pending={pending}
      onDeal={onDeal}
      isViewerDealer={isViewerDealer}
      dealerAway={dealerAway}
      compact={embedded}
    />
  );

  if (embedded) return panel;

  return (
    <div
      className="pointer-events-none absolute inset-0 z-[45] flex items-center justify-center p-2 sm:p-3"
      data-deal-under-hero
    >
      <div className="w-full max-w-[17.5rem] sm:max-w-sm px-1">{panel}</div>
    </div>
  );
}
