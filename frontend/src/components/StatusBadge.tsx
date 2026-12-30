import type { Certainty, Origin } from "../types/state";

export interface VisualStyle {
  symbol: string;
  label: string;
  /** Classes for filled surfaces (cards, boxes, circles, main display). */
  surfaceClass: string;
  /** Classes for compact inline badges. */
  badgeClass: string;
  /** Accent dot/bar color class for subtle indicators. */
  dotClass: string;
}

/**
 * Single source of truth for status styling and accessibility redundancy.
 * - Green fill is strictly for client-confirmed items only (solid border + ✓).
 * - User-marked items use a neutral outline and "Marked by you" label (✎).
 * - Unclear uses dashed amber (?).
 * - Missing / TBC uses dotted rose (!).
 */
export function getItemStyle(
  certainty: Certainty,
  origin: Origin,
): VisualStyle {
  if (origin === "user") {
    if (certainty === "confirmed") {
      return {
        symbol: "✎",
        label: "Marked by you",
        surfaceClass:
          "bg-white border-2 border-solid border-slate-700 text-slate-900 shadow-xs",
        badgeClass:
          "bg-slate-100 border border-solid border-slate-700 text-slate-900",
        dotClass: "bg-slate-700",
      };
    }
    if (certainty === "unclear") {
      return {
        symbol: "?",
        label: "Unclear · Marked by you",
        surfaceClass:
          "bg-amber-50/60 border-2 border-dashed border-amber-700 text-amber-950",
        badgeClass:
          "bg-amber-50 border border-dashed border-amber-700 text-amber-950",
        dotClass: "bg-amber-600",
      };
    }
    return {
      symbol: "!",
      label: "Missing / TBC · Marked by you",
      surfaceClass:
        "bg-rose-50/60 border-2 border-dotted border-rose-700 text-rose-950",
      badgeClass:
        "bg-rose-50 border border-dotted border-rose-700 text-rose-950",
      dotClass: "bg-rose-600",
    };
  }

  if (certainty === "confirmed") {
    return {
      symbol: "✓",
      label: "Confirmed",
      surfaceClass:
        "bg-emerald-50/90 border-2 border-solid border-emerald-700 text-emerald-950 shadow-xs",
      badgeClass:
        "bg-emerald-100/90 border border-solid border-emerald-700 text-emerald-950",
      dotClass: "bg-emerald-600",
    };
  }

  if (certainty === "unclear") {
    return {
      symbol: "?",
      label: "Unclear",
      surfaceClass:
        "bg-amber-50/90 border-2 border-dashed border-amber-700 text-amber-950",
      badgeClass:
        "bg-amber-100/90 border border-dashed border-amber-700 text-amber-950",
      dotClass: "bg-amber-500",
    };
  }

  return {
    symbol: "!",
    label: "Missing / TBC",
    surfaceClass:
      "bg-rose-50/90 border-2 border-dotted border-rose-700 text-rose-950",
    badgeClass:
      "bg-rose-100/90 border border-dotted border-rose-700 text-rose-950",
    dotClass: "bg-rose-600",
  };
}

export function StatusBadge({
  certainty,
  origin,
  labelOverride,
}: {
  certainty: Certainty;
  origin: Origin;
  labelOverride?: string;
}) {
  const style = getItemStyle(certainty, origin);
  return (
    <span
      className={`inline-flex shrink-0 items-center gap-1 rounded-md px-2 py-0.5 text-[11px] font-semibold tracking-tight ${style.badgeClass}`}
    >
      <span aria-hidden="true" className="text-[11px] leading-none">
        {style.symbol}
      </span>
      <span>{labelOverride ?? style.label}</span>
    </span>
  );
}

export function ChangedBadge() {
  return (
    <span className="inline-flex shrink-0 items-center rounded-md border border-solid border-sky-700 bg-sky-50 px-2 py-0.5 text-[11px] font-semibold text-sky-950">
      Changed
    </span>
  );
}

export function ConflictBadge() {
  return (
    <span className="inline-flex shrink-0 items-center rounded-md border border-solid border-orange-700 bg-orange-100 px-2 py-0.5 text-[11px] font-semibold text-orange-950">
      Conflict
    </span>
  );
}
