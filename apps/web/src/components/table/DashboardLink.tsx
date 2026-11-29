"use client";

import Link from "next/link";
import { BrandMark } from "@/components/BrandMark";

interface DashboardLinkProps {
  /** When true, open dashboard in a new tab (live table — keep the hand open). */
  openInNewTab?: boolean;
}

export function DashboardLink({ openInNewTab = false }: DashboardLinkProps) {
  return (
    <Link
      href="/dashboard"
      aria-label="Back to dashboard"
      className="shrink-0 inline-flex items-center gap-1.5 text-[11px] leading-none text-slate-500 hover:text-slate-300 hover:underline transition-colors"
      {...(openInNewTab
        ? { target: "_blank", rel: "noopener noreferrer" }
        : {})}
    >
      <BrandMark size="xs" />
      Dashboard
    </Link>
  );
}
