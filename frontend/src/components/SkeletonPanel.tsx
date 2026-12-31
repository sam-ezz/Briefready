import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import {
  ChangedBadge,
  ConflictBadge,
  getItemStyle,
  StatusBadge,
} from "./StatusBadge";
import type { Certainty, Element, Evidence, Item } from "../types/state";
import {
  CloseIcon,
  EditIcon,
  ExpandIcon,
  MinimizeIcon,
  QuoteIcon,
} from "./Icons";

export type SelectedControl =
  | { kind: "home" }
  | { kind: "other-buttons" }
  | { kind: "element"; elementId: string };

interface SkeletonPanelProps {
  elements: Element[];
  unnamedButtons: Item;
  homeScreen: Item;
  selected: SelectedControl;
  onSelect: (control: SelectedControl) => void;
  onSeeInOriginal: (label: string, evidences: Evidence[]) => void;
  onEditItem?: (itemId: string, certainty: Certainty, text: string) => void;
  statusSummary?: string;
}

const MAX_TOP = 2;
const MAX_NAV = 5;

function ItemMetaBadges({ item }: { item: Item }) {
  return (
    <div className="flex flex-wrap items-center gap-1.5">
      <StatusBadge certainty={item.certainty} origin={item.origin} />
      {item.changed ? <ChangedBadge /> : null}
      {item.conflict ? <ConflictBadge /> : null}
    </div>
  );
}

function SeeInOriginalButton({
  label,
  evidences,
  onSeeInOriginal,
}: {
  label: string;
  evidences: Evidence[];
  onSeeInOriginal: (label: string, evidences: Evidence[]) => void;
}) {
  if (evidences.length === 0) return null;
  return (
    <button
      type="button"
      onClick={() => onSeeInOriginal(label, evidences)}
      className="br-btn-secondary inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-slate-900"
    >
      <QuoteIcon className="h-3.5 w-3.5 text-slate-600" />
      See in original
    </button>
  );
}

function StatusLegend({ compact = false }: { compact?: boolean }) {
  return (
    <div
      className={`flex flex-wrap items-center ${
        compact ? "gap-2.5 text-[11px]" : "gap-3 text-[11px]"
      } font-semibold text-slate-600`}
    >
      <span className="inline-flex items-center gap-1.5">
        <span className="h-2.5 w-2.5 rounded-xs border border-solid border-emerald-700 bg-emerald-100" />
        Confirmed
      </span>
      <span className="inline-flex items-center gap-1.5">
        <span className="h-2.5 w-2.5 rounded-xs border border-dashed border-amber-700 bg-amber-100" />
        Unclear
      </span>
      <span className="inline-flex items-center gap-1.5">
        <span className="h-2.5 w-2.5 rounded-xs border border-dotted border-rose-700 bg-rose-100" />
        Missing
      </span>
      <span className="inline-flex items-center gap-1.5">
        <span className="h-2.5 w-2.5 rounded-xs border border-solid border-slate-700 bg-white" />
        You
      </span>
    </div>
  );
}

export function SkeletonPanel({
  elements,
  unnamedButtons,
  homeScreen,
  selected,
  onSelect,
  onSeeInOriginal,
  onEditItem,
  statusSummary,
}: SkeletonPanelProps) {
  const [editingId, setEditingId] = useState<string | null>(null);
  const [draftCertainty, setDraftCertainty] = useState<Certainty>("confirmed");
  const [draftText, setDraftText] = useState("");
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [fullscreenWide, setFullscreenWide] = useState(false);
  const expandBtnRef = useRef<HTMLButtonElement | null>(null);
  const closeBtnRef = useRef<HTMLButtonElement | null>(null);
  const wasFullscreenRef = useRef(false);

  useEffect(() => {
    if (!isFullscreen) {
      if (wasFullscreenRef.current) {
        wasFullscreenRef.current = false;
        expandBtnRef.current?.focus({ preventScroll: true });
      }
      return;
    }

    wasFullscreenRef.current = true;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    closeBtnRef.current?.focus({ preventScroll: true });

    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        setIsFullscreen(false);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => {
      document.body.style.overflow = prevOverflow;
      window.removeEventListener("keydown", onKeyDown);
    };
  }, [isFullscreen]);

  const topElements = elements.filter((el) => el.area === "top");
  const navElements = elements.filter((el) => el.area === "nav");

  const visibleTop = topElements.slice(0, MAX_TOP);
  const overflowTop = topElements.slice(MAX_TOP);

  const visibleNav = navElements.slice(0, MAX_NAV);
  const overflowNav = navElements.slice(MAX_NAV);
  const overflowAll = [...overflowTop, ...overflowNav];

  const selectedElement =
    selected.kind === "element"
      ? (elements.find((el) => el.id === selected.elementId) ?? null)
      : null;

  const toggleElement = (elementId: string) => {
    setEditingId(null);
    if (selected.kind === "element" && selected.elementId === elementId) {
      onSelect({ kind: "home" });
    } else {
      onSelect({ kind: "element", elementId });
    }
  };

  const toggleOtherButtons = () => {
    setEditingId(null);
    if (selected.kind === "other-buttons") {
      onSelect({ kind: "home" });
    } else {
      onSelect({ kind: "other-buttons" });
    }
  };

  // Main display state strictly follows opens.certainty / opens.origin for elements.
  let mainKey = "home";
  let mainTitle = "Home screen";
  let mainItem: Item = homeScreen;
  let mainEvidences: Evidence[] = homeScreen.evidence
    ? [homeScreen.evidence]
    : [];

  if (selectedElement) {
    mainKey = selectedElement.id;
    mainTitle = `${selectedElement.label} screen`;
    mainItem = selectedElement.opens;
    mainEvidences = [
      ...(selectedElement.exists.evidence
        ? [selectedElement.exists.evidence]
        : []),
      ...(selectedElement.opens.evidence
        ? [selectedElement.opens.evidence]
        : []),
    ];
  } else if (selected.kind === "other-buttons") {
    mainKey = "other-buttons";
    mainTitle = "Other buttons";
    mainItem = unnamedButtons;
    mainEvidences = unnamedButtons.evidence ? [unnamedButtons.evidence] : [];
  }

  const mainStyle = getItemStyle(mainItem.certainty, mainItem.origin);
  const otherStyle = getItemStyle(
    unnamedButtons.certainty,
    unnamedButtons.origin,
  );
  const isEditingCurrent = editingId === mainItem.id && Boolean(onEditItem);

  const startEdit = (item: Item) => {
    setEditingId(item.id);
    setDraftCertainty(item.certainty);
    setDraftText(item.text ?? "");
  };

  const saveEdit = () => {
    if (!editingId || !onEditItem) return;
    onEditItem(editingId, draftCertainty, draftText.trim());
    setEditingId(null);
  };

  const deviceFrame = (
    <div
      className={`br-device-frame mx-auto w-full p-3.5 sm:p-5 ${
        isFullscreen
          ? fullscreenWide
            ? "max-w-none"
            : "max-w-4xl"
          : "max-w-none"
      }`}
    >
      {/* Subtle frame chrome */}
      <div className="mb-3 flex items-center justify-between px-1">
        <div className="flex items-center gap-1.5" aria-hidden="true">
          <span className="h-2.5 w-2.5 rounded-full bg-slate-300/90" />
          <span className="h-2.5 w-2.5 rounded-full bg-slate-300/90" />
          <span className="h-2.5 w-2.5 rounded-full bg-slate-300/90" />
        </div>
        <span className="br-mono rounded-md border border-slate-200/80 bg-white/80 px-2 py-0.5 text-[10px] font-medium text-slate-500">
          {selectedElement
            ? `target: ${selectedElement.id}`
            : selected.kind === "other-buttons"
              ? "target: unnamed"
              : "target: home"}
        </span>
      </div>

      {/* Top area (up to 2 boxes) — fixed min height prevents shift */}
      <div
        aria-label="Top area"
        className={`mb-3.5 flex flex-wrap items-center gap-2.5 rounded-xl border border-slate-200/90 bg-white p-2.5 shadow-2xs ${
          isFullscreen ? "min-h-[4.5rem]" : "min-h-[4.25rem]"
        }`}
      >
        {visibleTop.length === 0 ? (
          <span className="px-2.5 text-xs font-medium text-slate-400">
            Top bar: no buttons specified
          </span>
        ) : (
          visibleTop.map((el) => {
            const isSelected =
              selected.kind === "element" && selected.elementId === el.id;
            const style = getItemStyle(el.exists.certainty, el.exists.origin);
            return (
              <button
                key={el.id}
                type="button"
                aria-pressed={isSelected}
                data-testid={`control-${el.id}`}
                onClick={() => toggleElement(el.id)}
                className={`br-skeleton-btn flex min-w-[9rem] flex-1 flex-col items-start rounded-lg px-4 py-2.5 text-left focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-slate-900 ${
                  style.surfaceClass
                } ${
                  isSelected
                    ? "ring-2 ring-slate-900 ring-offset-2"
                    : ""
                }`}
              >
                <span className={`${isFullscreen ? "text-base" : "text-sm"} font-bold leading-tight`}>
                  {el.label}
                </span>
                <span className="mt-0.5 flex items-center gap-1.5 text-[11px] font-semibold opacity-90">
                  <span aria-hidden="true">{style.symbol}</span>
                  <span>{style.label}</span>
                  {el.exists.changed ? (
                    <span className="ml-1 rounded bg-sky-100 px-1.5 py-0.5 text-[10px] font-bold text-sky-900">
                      Changed
                    </span>
                  ) : null}
                </span>
              </button>
            );
          })
        )}
      </div>

      {/* Main display — FIXED height so switching controls or opening Update status NEVER shifts or scrolls the page */}
      <div
        aria-live="polite"
        data-testid="main-display"
        data-certainty={mainItem.certainty}
        data-origin={mainItem.origin}
        className={`relative mb-3.5 overflow-hidden rounded-xl transition-colors duration-300 ease-out ${
          isFullscreen
            ? "h-[20rem] sm:h-[21.5rem]"
            : "h-[20.5rem] sm:h-[21rem]"
        } ${mainStyle.surfaceClass}`}
      >
        {/* Main read view (scrollable internally only if text is unusually long) */}
        <div
          key={mainKey}
          className={`br-screen-swap br-scroll-area flex h-full flex-col justify-between overflow-y-auto ${
            isFullscreen ? "p-6 sm:p-8" : "p-5 sm:p-6"
          } ${isEditingCurrent ? "pointer-events-none opacity-25 transition-opacity duration-200" : "opacity-100 transition-opacity duration-200"}`}
          aria-hidden={isEditingCurrent}
        >
          <div>
            <div className="flex flex-wrap items-start justify-between gap-2.5">
              <div>
                <p className="br-mono text-[10px] font-semibold uppercase tracking-widest opacity-65">
                  Main display
                </p>
                <h3
                  className={`mt-1 font-extrabold tracking-tight ${
                    isFullscreen ? "text-2xl sm:text-3xl" : "text-xl sm:text-[1.35rem]"
                  }`}
                >
                  {mainTitle}
                </h3>
              </div>
              <ItemMetaBadges item={mainItem} />
            </div>

            {selectedElement ? (
              <div className="mt-4 rounded-xl border border-black/10 bg-white/88 px-3.5 py-2.5 text-xs text-slate-900 backdrop-blur-xs">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="font-bold">
                    Button: {selectedElement.label}
                  </span>
                  <ItemMetaBadges item={selectedElement.exists} />
                </div>
                {selectedElement.exists.text ? (
                  <p className="mt-1.5 text-[13px] text-slate-700">
                    “{selectedElement.exists.text}”
                  </p>
                ) : null}
              </div>
            ) : null}

            <div className={`mt-4 leading-relaxed ${isFullscreen ? "text-base" : "text-sm"}`}>
              {mainItem.text ? (
                <p>
                  <span className="font-semibold">
                    {selectedElement
                      ? "What it opens: "
                      : selected.kind === "other-buttons"
                        ? "Client said: "
                        : "Home screen: "}
                  </span>
                  “{mainItem.text}”
                </p>
              ) : (
                <p className="font-semibold opacity-90">
                  {selected.kind === "other-buttons"
                    ? "Not specified."
                    : "Not specified in client's words."}
                </p>
              )}

              {mainItem.question ? (
                <p className="mt-3 rounded-xl border border-black/10 bg-white/85 px-3.5 py-2.5 text-xs font-medium leading-relaxed text-slate-900 sm:text-[13px]">
                  <span className="font-bold">Question:</span> {mainItem.question}
                </p>
              ) : null}
            </div>
          </div>

          <div className="mt-4 flex flex-wrap items-center gap-2 pt-2">
            <SeeInOriginalButton
              label={selectedElement ? selectedElement.label : mainTitle}
              evidences={mainEvidences}
              onSeeInOriginal={(label, evidences) => {
                if (isFullscreen) setIsFullscreen(false);
                onSeeInOriginal(label, evidences);
              }}
            />
            {onEditItem ? (
              <button
                type="button"
                onClick={() => startEdit(mainItem)}
                className="br-btn-secondary inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-slate-900"
              >
                <EditIcon className="h-3.5 w-3.5 text-slate-700" />
                Update status
              </button>
            ) : null}
          </div>
        </div>

        {/* Inline edit overlay — fits cleanly INSIDE the fixed-height Main display so the skeleton NEVER grows */}
        {isEditingCurrent ? (
          <div
            className="br-edit-in br-scroll-area absolute inset-0 z-10 flex flex-col justify-between overflow-y-auto rounded-[inherit] bg-white/97 p-4 text-slate-900 shadow-inner backdrop-blur-sm sm:p-5"
            role="dialog"
            aria-label={`Update status for ${mainTitle}`}
          >
            <div>
              <div className="flex items-start justify-between gap-2">
                <div>
                  <p className="br-mono text-[10px] font-semibold uppercase tracking-widest text-slate-500">
                    Editing · {mainTitle}
                  </p>
                  <p className="mt-0.5 text-sm font-bold text-slate-900">
                    Edit decision (saved as “Marked by you”)
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setEditingId(null)}
                  className="rounded-lg border border-slate-200 bg-white p-1.5 text-slate-500 transition hover:border-slate-400 hover:bg-slate-50 hover:text-slate-900"
                  aria-label="Close editor"
                >
                  <CloseIcon className="h-3.5 w-3.5" />
                </button>
              </div>

              <div className="mt-3 flex flex-wrap gap-2">
                {(["confirmed", "unclear", "missing"] as Certainty[]).map((c) => {
                  const active = draftCertainty === c;
                  return (
                    <button
                      key={c}
                      type="button"
                      onClick={() => setDraftCertainty(c)}
                      className={`rounded-lg border px-3 py-1.5 text-xs font-semibold capitalize transition duration-150 hover:-translate-y-0.5 active:scale-95 ${
                        active
                          ? "border-slate-900 bg-slate-900 text-white shadow-xs"
                          : "border-slate-300 bg-white text-slate-700 hover:border-slate-500 hover:bg-slate-50"
                      }`}
                    >
                      {c}
                    </button>
                  );
                })}
              </div>

              <textarea
                value={draftText}
                onChange={(e) => setDraftText(e.target.value)}
                rows={isFullscreen ? 6 : 4}
                placeholder="Write what this screen should show…"
                autoFocus
                className="mt-3 w-full resize-none rounded-xl border border-slate-300 bg-slate-50/50 px-3 py-2.5 text-sm text-slate-900 transition focus:border-slate-900 focus:bg-white focus:ring-2 focus:ring-slate-900/10 focus:outline-none"
              />
            </div>

            <div className="mt-3 flex flex-wrap items-center justify-between gap-2 border-t border-slate-100 pt-3">
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={saveEdit}
                  className="br-btn-primary px-3.5 py-1.5 text-xs"
                >
                  Save as Marked by you
                </button>
                <button
                  type="button"
                  onClick={() => setEditingId(null)}
                  className="br-btn-secondary px-3.5 py-1.5 text-xs"
                >
                  Cancel
                </button>
              </div>
              <span className="text-[11px] font-medium text-slate-500">
                Original client quote is preserved
              </span>
            </div>
          </div>
        ) : null}
      </div>

      {/* Bottom navigation dock (up to 5 circles + "Other buttons" circle) */}
      <div
        aria-label="Bottom navigation"
        className="rounded-xl border border-slate-200/90 bg-white px-3 py-4 shadow-2xs sm:px-5"
      >
        <div
          className={`flex flex-wrap items-start justify-center ${
            isFullscreen ? "gap-6 sm:gap-10" : "gap-4 sm:gap-7"
          }`}
        >
          {visibleNav.map((el) => {
            const isSelected =
              selected.kind === "element" && selected.elementId === el.id;
            const style = getItemStyle(el.exists.certainty, el.exists.origin);
            return (
              <button
                key={el.id}
                type="button"
                aria-pressed={isSelected}
                data-testid={`control-${el.id}`}
                onClick={() => toggleElement(el.id)}
                className="group flex w-22 flex-col items-center rounded-xl py-1 text-center transition-transform duration-150 focus:outline-none focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-slate-900 active:scale-95"
              >
                <span
                  data-testid={`circle-${el.id}`}
                  data-certainty={el.exists.certainty}
                  data-origin={el.exists.origin}
                  className={`flex items-center justify-center rounded-full font-bold transition-all duration-200 ease-[cubic-bezier(0.34,1.4,0.64,1)] group-hover:-translate-y-1 group-hover:scale-105 ${
                    isFullscreen ? "h-16 w-16 text-xl" : "h-14 w-14 text-lg"
                  } ${style.surfaceClass} ${
                    isSelected
                      ? "scale-105 ring-2 ring-slate-900 ring-offset-2 shadow-md"
                      : "group-hover:shadow-md"
                  }`}
                >
                  <span aria-hidden="true">{style.symbol}</span>
                </span>
                <span className="mt-2 text-xs font-bold text-slate-900 sm:text-[13px]">
                  {el.label}
                </span>
                <span className="text-[11px] font-medium leading-tight text-slate-600">
                  {style.label}
                </span>
                {el.exists.changed ? (
                  <span className="mt-1 rounded bg-sky-100 px-1.5 py-0.5 text-[10px] font-bold text-sky-900">
                    Changed
                  </span>
                ) : null}
              </button>
            );
          })}

          {/* Always show exactly one "Other buttons" circle */}
          <button
            type="button"
            aria-pressed={selected.kind === "other-buttons"}
            data-testid="control-other-buttons"
            onClick={toggleOtherButtons}
            className="group flex w-26 flex-col items-center rounded-xl py-1 text-center transition-transform duration-150 focus:outline-none focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-slate-900 active:scale-95"
          >
            <span
              data-testid="circle-other-buttons"
              data-certainty={unnamedButtons.certainty}
              data-origin={unnamedButtons.origin}
              className={`flex items-center justify-center rounded-full font-bold transition-all duration-200 ease-[cubic-bezier(0.34,1.4,0.64,1)] group-hover:-translate-y-1 group-hover:scale-105 ${
                isFullscreen ? "h-16 w-16 text-xl" : "h-14 w-14 text-lg"
              } ${otherStyle.surfaceClass} ${
                selected.kind === "other-buttons"
                  ? "scale-105 ring-2 ring-slate-900 ring-offset-2 shadow-md"
                  : "group-hover:shadow-md"
              }`}
            >
              <span aria-hidden="true">{otherStyle.symbol}</span>
            </span>
            <span className="mt-2 text-xs font-bold text-slate-900 sm:text-[13px]">
              Other buttons
            </span>
            <span className="text-[11px] font-medium leading-tight text-slate-600">
              {unnamedButtons.certainty === "unclear"
                ? "Unclear"
                : "not specified"}
            </span>
          </button>
        </div>
      </div>
    </div>
  );

  const overflowList =
    overflowAll.length > 0 ? (
      <div className="mt-4 rounded-xl border border-slate-200 bg-slate-50/80 p-3.5">
        <h3 className="mb-2 text-xs font-bold uppercase tracking-wider text-slate-600">
          More items
        </h3>
        <ul className="space-y-1.5">
          {overflowAll.map((el) => {
            const isSelected =
              selected.kind === "element" && selected.elementId === el.id;
            return (
              <li key={el.id}>
                <button
                  type="button"
                  aria-pressed={isSelected}
                  onClick={() => toggleElement(el.id)}
                  className={`br-interactive-row flex w-full items-center justify-between rounded-lg border px-3 py-2 text-left text-sm focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-slate-900 ${
                    isSelected
                      ? "border-slate-900 bg-slate-100"
                      : "border-slate-200 bg-white hover:bg-slate-50"
                  }`}
                >
                  <span className="font-semibold text-slate-900">
                    {el.label}{" "}
                    <span className="text-xs font-normal text-slate-500">
                      ({el.area})
                    </span>
                  </span>
                  <StatusBadge
                    certainty={el.exists.certainty}
                    origin={el.exists.origin}
                  />
                </button>
              </li>
            );
          })}
        </ul>
      </div>
    ) : null;

  if (isFullscreen) {
    return (
      <>
        {/* Placeholder card holds exact flow position while fullscreen overlay is active */}
        <section
          aria-labelledby="skeleton-heading-placeholder"
          className="br-card br-no-anchor flex min-h-[16rem] items-center justify-center p-6 text-center"
        >
          <div>
            <h2
              id="skeleton-heading-placeholder"
              className="text-sm font-bold text-slate-900"
            >
              Screen skeleton is open in full screen
            </h2>
            <p className="mt-1 text-xs text-slate-500">
              Press Esc or click below to return it to this view.
            </p>
            <button
              type="button"
              onClick={() => setIsFullscreen(false)}
              className="br-btn-secondary mt-3 inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold"
            >
              <MinimizeIcon className="h-3.5 w-3.5" />
              Exit full screen
            </button>
          </div>
        </section>

        {/* Full-screen studio modal rendered via portal to escape all stacking/transform contexts */}
        {createPortal(
          <div
            className="br-backdrop-in fixed inset-0 z-50 flex items-center justify-center bg-slate-950/55 p-3 backdrop-blur-sm sm:p-6"
            onClick={(e) => {
              if (e.target === e.currentTarget) {
                setIsFullscreen(false);
              }
            }}
          >
            <section
              role="dialog"
              aria-modal="true"
              aria-labelledby="skeleton-heading"
              className={`br-modal-in br-no-anchor flex max-h-[92vh] w-full flex-col overflow-hidden rounded-2xl border border-slate-300/80 bg-[#f4f3ee] shadow-[var(--br-shadow-modal)] transition-all duration-300 ease-[cubic-bezier(0.22,1,0.36,1)] ${
                fullscreenWide ? "max-w-[96vw]" : "max-w-5xl"
              }`}
            >
              <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 bg-white px-5 py-3.5">
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-2.5">
                    <h2
                      id="skeleton-heading"
                      className="text-base font-extrabold tracking-tight text-slate-900"
                    >
                      Screen skeleton
                    </h2>
                    {statusSummary ? (
                      <span className="rounded-md border border-slate-200 bg-slate-50 px-2 py-0.5 text-[11px] font-semibold text-slate-700">
                        {statusSummary}
                      </span>
                    ) : null}
                  </div>
                  <p className="mt-0.5 text-xs text-slate-500">
                    Click any top box or bottom nav circle to inspect what it opens
                  </p>
                </div>

                <div className="flex shrink-0 items-center gap-2">
                  <div
                    role="group"
                    aria-label="Skeleton width"
                    className="hidden items-center rounded-lg border border-slate-200 bg-slate-100 p-0.5 md:inline-flex"
                  >
                    <button
                      type="button"
                      aria-pressed={!fullscreenWide}
                      onClick={() => setFullscreenWide(false)}
                      className={`rounded-md px-2.5 py-1 text-[11px] font-semibold transition-all duration-200 ${
                        !fullscreenWide
                          ? "bg-white text-slate-900 shadow-2xs"
                          : "text-slate-600 hover:text-slate-900"
                      }`}
                    >
                      Centered
                    </button>
                    <button
                      type="button"
                      aria-pressed={fullscreenWide}
                      onClick={() => setFullscreenWide(true)}
                      className={`rounded-md px-2.5 py-1 text-[11px] font-semibold transition-all duration-200 ${
                        fullscreenWide
                          ? "bg-white text-slate-900 shadow-2xs"
                          : "text-slate-600 hover:text-slate-900"
                      }`}
                    >
                      Wide
                    </button>
                  </div>

                  <button
                    ref={closeBtnRef}
                    type="button"
                    onClick={() => setIsFullscreen(false)}
                    className="br-btn-secondary inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold"
                  >
                    <MinimizeIcon className="h-3.5 w-3.5" />
                    Exit
                    <span className="br-mono hidden rounded bg-slate-100 px-1 py-0.5 text-[10px] text-slate-500 sm:inline">
                      Esc
                    </span>
                  </button>
                </div>
              </div>

              <div className="br-scroll-area flex-1 overflow-y-auto p-4 sm:p-7">
                <div
                  className={`mx-auto mb-3.5 flex justify-center ${
                    fullscreenWide ? "max-w-none" : "max-w-4xl"
                  }`}
                >
                  <StatusLegend compact />
                </div>
                {deviceFrame}
                {overflowList}
              </div>
            </section>
          </div>,
          document.body,
        )}
      </>
    );
  }

  return (
    <section
      aria-labelledby="skeleton-heading"
      className="br-card br-no-anchor overflow-hidden"
    >
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200/80 bg-[#fafaf6] px-4 py-3 sm:px-5">
        <div>
          <h2
            id="skeleton-heading"
            className="text-sm font-bold tracking-tight text-slate-900 sm:text-[15px]"
          >
            Screen skeleton
          </h2>
          <p className="text-xs text-slate-500">
            Click a box or circle to inspect what it opens
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-3">
          <StatusLegend compact />
          <button
            ref={expandBtnRef}
            type="button"
            onClick={() => setIsFullscreen(true)}
            className="br-btn-secondary inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-semibold"
            title="Expand skeleton to full screen"
          >
            <ExpandIcon className="h-3.5 w-3.5 text-slate-700" />
            <span>Full screen</span>
          </button>
        </div>
      </div>

      <div className="p-4 sm:p-5">
        {deviceFrame}
        {overflowList}
      </div>
    </section>
  );
}
