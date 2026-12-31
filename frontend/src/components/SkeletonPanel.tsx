import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { deriveNavBarStatus, isSatisfied } from "../lib/stateUtils";
import {
  ChangedBadge,
  ConflictBadge,
  getItemStyle,
  StatusBadge,
} from "./StatusBadge";
import type {
  Certainty,
  Element,
  Evidence,
  Item,
  ScreenSection,
} from "../types/state";
import {
  ChevronDownIcon,
  CloseIcon,
  EditIcon,
  ExpandIcon,
  MinimizeIcon,
  QuoteIcon,
  SearchIcon,
} from "./Icons";

export type SelectedControl =
  | { kind: "home" }
  | { kind: "other-buttons" }
  | { kind: "element"; elementId: string };

interface SkeletonPanelProps {
  elements: Element[];
  sections?: ScreenSection[];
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

const STATUS_OPTIONS: Array<{ value: Certainty; label: string }> = [
  { value: "confirmed", label: "Confirmed" },
  { value: "flexible", label: "Up to you" },
  { value: "unclear", label: "Unclear" },
  { value: "missing", label: "Missing" },
];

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
      <QuoteIcon className="h-3.5 w-3.5 opacity-75" />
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
        <span className="h-2.5 w-2.5 rounded-xs border border-solid border-sky-700 bg-sky-100" />
        Up to you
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

function SectionCard({
  section,
  isExpanded,
  activeActionId,
  onToggleExpand,
  onToggleAction,
  onSeeInOriginal,
  onStartEdit,
}: {
  section: ScreenSection;
  isExpanded: boolean;
  activeActionId: string | null;
  onToggleExpand: () => void;
  onToggleAction: (actionId: string) => void;
  onSeeInOriginal: (label: string, evidences: Evidence[]) => void;
  onStartEdit?: (item: Item) => void;
}) {
  const style = getItemStyle(section.content.certainty, section.content.origin);
  const isSquare = section.shape === "square";
  const isBar = section.shape === "bar";
  const activeAction = section.actions.find((a) => a.id === activeActionId) ?? null;

  return (
    <div
      data-testid={`section-${section.id}`}
      className={`rounded-xl border-2 transition-all duration-200 ${style.surfaceClass} ${
        isSquare ? "max-w-[26rem]" : "w-full"
      }`}
    >
      {/* Compact top-left bold title header — expands on click */}
      <button
        type="button"
        aria-expanded={isExpanded}
        onClick={onToggleExpand}
        className={`flex w-full items-start justify-between gap-3 text-left transition sm:items-center ${
          isBar ? "px-3.5 py-2.5" : "px-4 py-3"
        }`}
      >
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
            <span className="text-sm font-extrabold leading-snug tracking-tight">
              {section.title}
            </span>
            <span className="br-mono hidden rounded bg-black/5 px-1.5 py-0.5 text-[10px] font-medium opacity-75 sm:inline-block">
              {section.shape}
            </span>
            {section.actions.length > 0 ? (
              <span className="hidden text-[11px] font-medium opacity-75 sm:inline">
                · {section.actions.length}{" "}
                {section.actions.length === 1 ? "action" : "actions"}
              </span>
            ) : null}
          </div>
          <p className="mt-0.5 text-[11px] font-medium opacity-75 sm:hidden">
            <span className="br-mono">{section.shape}</span>
            {section.actions.length > 0
              ? ` · ${section.actions.length} ${section.actions.length === 1 ? "action" : "actions"}`
              : ""}
          </p>
        </div>
        <div className="flex shrink-0 items-center gap-2 pt-0.5 sm:pt-0">
          <StatusBadge
            certainty={section.content.certainty}
            origin={section.content.origin}
          />
          <ChevronDownIcon
            className={`h-4 w-4 opacity-70 transition-transform duration-200 ${
              isExpanded ? "rotate-180" : ""
            }`}
          />
        </div>
      </button>

      {/* Expandable detail body (sizes dynamically to nested content) */}
      <div className="br-accordion" data-open={isExpanded ? "true" : "false"}>
        <div className="br-accordion-inner">
          <div className="border-t border-black/10 px-4 pt-3 pb-3.5">
            {section.content.text ? (
              <p className="text-xs leading-relaxed sm:text-[13px]">
                “{section.content.text}”
              </p>
            ) : (
              <p className="text-xs font-medium opacity-80">
                Not specified yet.
              </p>
            )}

            {section.content.question ? (
              <p className="mt-2.5 rounded-lg border border-black/10 bg-[var(--br-surface)] px-3 py-2 text-xs font-medium text-[var(--br-ink)]">
                <span className="font-bold">Question:</span>{" "}
                {section.content.question}
              </p>
            ) : null}

            <div className="mt-3 flex flex-wrap items-center gap-2">
              {section.content.evidence ? (
                <SeeInOriginalButton
                  label={section.title}
                  evidences={[section.content.evidence]}
                  onSeeInOriginal={onSeeInOriginal}
                />
              ) : null}
              {onStartEdit ? (
                <button
                  type="button"
                  onClick={() => onStartEdit(section.content)}
                  className="br-btn-secondary inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-semibold"
                >
                  <EditIcon className="h-3 w-3" />
                  Update status
                </button>
              ) : null}
            </div>
          </div>
        </div>
      </div>

      {/* Single-level nested action buttons:
          - Square boxes: bottom-right flowing inward toward center (justify-end)
          - Rectangle/bar boxes: collectively centered at bottom with gap (justify-center) */}
      {section.actions.length > 0 ? (
        <div className="border-t border-black/10 px-3.5 py-2.5">
          <div
            className={`flex flex-wrap items-center gap-2 ${
              isSquare ? "justify-end" : "justify-center"
            }`}
          >
            {section.actions.map((act) => {
              const aStyle = getItemStyle(act.detail.certainty, act.detail.origin);
              const isActOpen = activeActionId === act.id;
              return (
                <button
                  key={act.id}
                  type="button"
                  aria-pressed={isActOpen}
                  onClick={() => onToggleAction(act.id)}
                  className={`br-skeleton-btn inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1 text-xs font-semibold ${
                    aStyle.surfaceClass
                  } ${isActOpen ? "ring-2 ring-slate-900 ring-offset-1" : ""}`}
                >
                  <span aria-hidden="true" className="text-[11px]">
                    {aStyle.symbol}
                  </span>
                  <span>{act.label}</span>
                </button>
              );
            })}
          </div>

          {activeAction ? (
            <div className="br-edit-in mt-2.5 rounded-lg border border-[var(--br-border)] bg-[var(--br-surface)] px-3 py-2.5 text-xs text-[var(--br-ink)] shadow-xs">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="font-bold">{activeAction.label}</span>
                <ItemMetaBadges item={activeAction.detail} />
              </div>
              <p className="mt-1.5 leading-relaxed">
                {activeAction.detail.text
                  ? `“${activeAction.detail.text}”`
                  : "Not specified yet."}
              </p>
              {activeAction.detail.question ? (
                <p className="mt-1.5 text-[11px] font-medium opacity-85">
                  Question: {activeAction.detail.question}
                </p>
              ) : null}
              <div className="mt-2 flex flex-wrap items-center gap-2">
                {activeAction.detail.evidence ? (
                  <SeeInOriginalButton
                    label={activeAction.label}
                    evidences={[activeAction.detail.evidence]}
                    onSeeInOriginal={onSeeInOriginal}
                  />
                ) : null}
                {onStartEdit ? (
                  <button
                    type="button"
                    onClick={() => onStartEdit(activeAction.detail)}
                    className="br-btn-secondary inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-semibold"
                  >
                    <EditIcon className="h-3 w-3" />
                    Update status
                  </button>
                ) : null}
              </div>
            </div>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}

export function SkeletonPanel({
  elements,
  sections = [],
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
  const [expandedSectionIds, setExpandedSectionIds] = useState<Set<string>>(
    () => new Set(),
  );
  const [activeActionId, setActiveActionId] = useState<string | null>(null);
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

  const navBarStatus = deriveNavBarStatus(navElements, unnamedButtons);
  const showOtherButtons = unnamedButtons.certainty === "unclear";

  const selectedElement =
    selected.kind === "element"
      ? (elements.find((el) => el.id === selected.elementId) ?? null)
      : null;

  const toggleElement = (elementId: string) => {
    setEditingId(null);
    setActiveActionId(null);
    if (selected.kind === "element" && selected.elementId === elementId) {
      onSelect({ kind: "home" });
    } else {
      onSelect({ kind: "element", elementId });
    }
  };

  const toggleOtherButtons = () => {
    setEditingId(null);
    setActiveActionId(null);
    if (selected.kind === "other-buttons") {
      onSelect({ kind: "home" });
    } else {
      onSelect({ kind: "other-buttons" });
    }
  };

  const toggleSectionExpand = (sectionId: string) => {
    setExpandedSectionIds((prev) => {
      const next = new Set(prev);
      if (next.has(sectionId)) next.delete(sectionId);
      else next.add(sectionId);
      return next;
    });
  };

  // Main display state strictly follows opens.certainty / opens.origin for elements.
  let mainKey = "home";
  let mainTitle = "Home screen";
  let mainItem: Item = homeScreen;
  let mainEvidences: Evidence[] = homeScreen.evidence
    ? [homeScreen.evidence]
    : [];
  let activeScreenId = "home";

  if (selectedElement) {
    mainKey = selectedElement.id;
    activeScreenId = selectedElement.id;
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
    activeScreenId = "other-buttons";
    mainTitle = "Other buttons";
    mainItem = unnamedButtons;
    mainEvidences = unnamedButtons.evidence ? [unnamedButtons.evidence] : [];
  }

  const activeSections = sections
    .filter((s) => s.screenId === activeScreenId)
    .sort((a, b) => a.order - b.order);

  const mainStyle = getItemStyle(mainItem.certainty, mainItem.origin);
  const otherStyle = getItemStyle(
    unnamedButtons.certainty,
    unnamedButtons.origin,
  );
  const isEditingCurrent = editingId !== null && Boolean(onEditItem);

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

  const hasDynamicSections = activeSections.length > 0;
  const barStyleClass =
    navBarStatus.certainty === "confirmed"
      ? "border-2 border-solid border-emerald-700 bg-emerald-50/70"
      : navBarStatus.certainty === "unclear"
        ? "border-2 border-dashed border-amber-700 bg-amber-50/55"
        : "border border-slate-200/90 bg-white";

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
      {/* Top window chrome */}
      <div className="mb-3 flex items-center justify-between px-1">
        <div className="flex items-center gap-1.5" aria-hidden="true">
          <span className="h-2.5 w-2.5 rounded-full bg-slate-300/90" />
          <span className="h-2.5 w-2.5 rounded-full bg-slate-300/90" />
          <span className="h-2.5 w-2.5 rounded-full bg-slate-300/90" />
        </div>
        <span className="br-mono rounded-md border border-slate-200/80 bg-white/80 px-2 py-0.5 text-[10px] font-medium text-slate-500">
          {selectedElement
            ? `screen: ${selectedElement.label}`
            : selected.kind === "other-buttons"
              ? "target: unnamed"
              : "screen: Home"}
        </span>
      </div>

      {/* Top bar — shows bar name + what active control displays; search icon sits cleanly on right */}
      <div
        aria-label="Top area"
        className="mb-3.5 flex min-h-[4.25rem] flex-wrap items-center justify-between gap-2.5 rounded-xl border border-slate-200/90 bg-white px-3.5 py-2.5 shadow-2xs"
      >
        {visibleTop.length === 0 ? (
          <span className="text-xs font-medium text-slate-400">
            Top bar: no controls specified
          </span>
        ) : (
          <>
            <div className="min-w-0">
              <p className="br-mono text-[10px] font-semibold uppercase tracking-wider text-slate-400">
                Top bar
              </p>
              <p className="truncate text-xs text-slate-600">
                {selectedElement?.area === "top"
                  ? `${selectedElement.label}: ${selectedElement.opens.text ?? "screen TBC"}`
                  : "Click a top control to switch into its view"}
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              {visibleTop.map((el) => {
                const isSelected =
                  selected.kind === "element" && selected.elementId === el.id;
                const style = getItemStyle(el.exists.certainty, el.exists.origin);
                const isSearch = el.label.toLowerCase().includes("search");
                return (
                  <button
                    key={el.id}
                    type="button"
                    aria-pressed={isSelected}
                    data-testid={`control-${el.id}`}
                    onClick={() => toggleElement(el.id)}
                    className={`br-skeleton-btn inline-flex items-center gap-2 rounded-lg px-3.5 py-2 text-left focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-slate-900 ${
                      style.surfaceClass
                    } ${isSelected ? "ring-2 ring-slate-900 ring-offset-2" : ""}`}
                  >
                    {isSearch ? (
                      <SearchIcon className="h-4 w-4 shrink-0" />
                    ) : null}
                    <span className="flex flex-col">
                      <span className="text-sm font-bold leading-tight">
                        {el.label}
                      </span>
                      <span className="mt-0.5 flex items-center gap-1 text-[10px] font-semibold opacity-90">
                        <span aria-hidden="true">{style.symbol}</span>
                        <span>{style.label}</span>
                        {el.exists.changed ? (
                          <span className="ml-1 rounded bg-sky-100 px-1 py-0.5 text-[9px] font-bold text-sky-900">
                            Changed
                          </span>
                        ) : null}
                      </span>
                    </span>
                  </button>
                );
              })}
            </div>
          </>
        )}
      </div>

      {/* Main display:
          - Dynamic stacked section cards when the screen has sections (expands cleanly to nested box sizes)
          - Fixed stable height when no sections so simple screens NEVER jump on clicks or Update status */}
      <div
        aria-live="polite"
        data-testid="main-display"
        data-certainty={mainItem.certainty}
        data-origin={mainItem.origin}
        className={`relative mb-3.5 overflow-hidden rounded-xl transition-colors duration-300 ease-out ${
          hasDynamicSections
            ? "min-h-[21rem]"
            : isFullscreen
              ? "h-[20rem] sm:h-[21.5rem]"
              : "h-[20.5rem] sm:h-[21rem]"
        } ${mainStyle.surfaceClass}`}
      >
        <div
          key={mainKey}
          className={`br-screen-swap br-scroll-area flex h-full flex-col justify-between overflow-y-auto ${
            isFullscreen ? "p-5 sm:p-6" : "p-5 sm:p-6"
          } ${isEditingCurrent ? "pointer-events-none opacity-20 transition-opacity duration-200" : "opacity-100 transition-opacity duration-200"}`}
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
                    isFullscreen ? "text-2xl" : "text-xl sm:text-[1.35rem]"
                  }`}
                >
                  {mainTitle}
                </h3>
              </div>
              <ItemMetaBadges item={mainItem} />
            </div>

            {selectedElement ? (
              <div className="mt-3.5 rounded-xl border border-black/10 bg-white/88 px-3.5 py-2.5 text-xs text-slate-900 backdrop-blur-xs">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="font-bold">
                    Button: {selectedElement.label}
                  </span>
                  <ItemMetaBadges item={selectedElement.exists} />
                </div>
                {selectedElement.exists.text ? (
                  <p className="mt-1 text-[13px] text-slate-700">
                    “{selectedElement.exists.text}”
                  </p>
                ) : null}
              </div>
            ) : null}

            {/* Dynamic stacked section blocks (e.g. Tags bar -> Video card -> Shorts box) */}
            {hasDynamicSections ? (
              <div className="mt-4 space-y-2.5">
                {activeSections.map((sec) => (
                  <SectionCard
                    key={sec.id}
                    section={sec}
                    isExpanded={expandedSectionIds.has(sec.id)}
                    activeActionId={activeActionId}
                    onToggleExpand={() => toggleSectionExpand(sec.id)}
                    onToggleAction={(aid) =>
                      setActiveActionId((curr) => (curr === aid ? null : aid))
                    }
                    onSeeInOriginal={(label, evidences) => {
                      if (isFullscreen) setIsFullscreen(false);
                      onSeeInOriginal(label, evidences);
                    }}
                    onStartEdit={onEditItem ? startEdit : undefined}
                  />
                ))}
              </div>
            ) : (
              <div className="mt-4 text-sm leading-relaxed">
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
                    <span className="font-bold">Question:</span>{" "}
                    {mainItem.question}
                  </p>
                ) : null}
              </div>
            )}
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
                <EditIcon className="h-3.5 w-3.5" />
                Update status
              </button>
            ) : null}
          </div>
        </div>

        {/* Inline edit overlay — supports all 4 V2 statuses including Blue "Up to you" */}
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
                {STATUS_OPTIONS.map((opt) => {
                  const active = draftCertainty === opt.value;
                  return (
                    <button
                      key={opt.value}
                      type="button"
                      onClick={() => setDraftCertainty(opt.value)}
                      className={`rounded-lg border px-3 py-1.5 text-xs font-semibold transition duration-150 hover:-translate-y-0.5 active:scale-95 ${
                        active
                          ? opt.value === "flexible"
                            ? "border-sky-700 bg-sky-700 text-white shadow-xs"
                            : "border-slate-900 bg-slate-900 text-white shadow-xs"
                          : "border-slate-300 bg-white text-slate-700 hover:border-slate-500 hover:bg-slate-50"
                      }`}
                    >
                      {opt.label}
                    </button>
                  );
                })}
              </div>

              <textarea
                value={draftText}
                onChange={(e) => setDraftText(e.target.value)}
                rows={4}
                placeholder="Write what this screen or item should show…"
                autoFocus
                className="br-input mt-3 w-full resize-none rounded-xl px-3 py-2.5 text-sm"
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

      {/* Rectangular Bottom Navigation Bar — green once all buttons & screens are confirmed or blue! */}
      <div
        aria-label="Bottom navigation"
        data-testid="bottom-nav-bar"
        data-bar-certainty={navBarStatus.certainty}
        className={`rounded-xl px-3.5 py-3.5 shadow-2xs transition-colors duration-300 sm:px-5 ${barStyleClass}`}
      >
        <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <span className="br-mono text-[10px] font-bold uppercase tracking-wider text-slate-600">
              Bottom navigation bar
            </span>
            <span
              className={`rounded-md px-1.5 py-0.5 text-[10px] font-bold ${
                navBarStatus.certainty === "confirmed"
                  ? "bg-emerald-100 text-emerald-950"
                  : navBarStatus.certainty === "unclear"
                    ? "bg-amber-100 text-amber-950"
                    : "bg-slate-100 text-slate-600"
              }`}
            >
              {navBarStatus.label}
            </span>
          </div>
          <span className="text-[11px] font-medium text-slate-600">
            {navBarStatus.summary}
          </span>
        </div>

        <div
          className={`flex flex-wrap items-start justify-center ${
            isFullscreen ? "gap-6 sm:gap-9" : "gap-4 sm:gap-6"
          }`}
        >
          {visibleNav.map((el) => {
            const isSelected =
              selected.kind === "element" && selected.elementId === el.id;
            // Button stays blue if either its existence or screen is blue ("Up to you")!
            const effectiveCertainty: Certainty =
              el.exists.certainty === "flexible" ||
              el.opens.certainty === "flexible"
                ? "flexible"
                : el.exists.certainty;
            const effectiveOrigin =
              el.exists.origin === "user" || el.opens.origin === "user"
                ? "user"
                : el.exists.origin;
            const style = getItemStyle(effectiveCertainty, effectiveOrigin);
            const screenReady = isSatisfied(el.opens.certainty);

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
                    isFullscreen ? "h-14 w-14 text-lg" : "h-13 w-13 text-base"
                  } ${style.surfaceClass} ${
                    isSelected
                      ? "scale-105 ring-2 ring-slate-900 ring-offset-2 shadow-md"
                      : "group-hover:shadow-md"
                  }`}
                >
                  <span aria-hidden="true">{style.symbol}</span>
                </span>
                <span className="mt-1.5 text-xs font-bold text-slate-900">
                  {el.label}
                </span>
                <span className="text-[10px] font-medium leading-tight text-slate-600">
                  {effectiveCertainty === "flexible"
                    ? "Up to you"
                    : screenReady
                      ? style.label
                      : "Screen TBC"}
                </span>
                {el.exists.changed || el.opens.changed ? (
                  <span className="mt-1 rounded bg-sky-100 px-1.5 py-0.5 text-[10px] font-bold text-sky-900">
                    Changed
                  </span>
                ) : null}
              </button>
            );
          })}

          {/* V2 rule: ONLY show "Other buttons" when client mentioned unnamed buttons that aren't resolved yet! */}
          {showOtherButtons ? (
            <button
              type="button"
              aria-pressed={selected.kind === "other-buttons"}
              data-testid="control-other-buttons"
              onClick={toggleOtherButtons}
              className="group flex w-24 flex-col items-center rounded-xl py-1 text-center transition-transform duration-150 focus:outline-none focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-slate-900 active:scale-95"
            >
              <span
                data-testid="circle-other-buttons"
                data-certainty={unnamedButtons.certainty}
                data-origin={unnamedButtons.origin}
                className={`flex items-center justify-center rounded-full font-bold transition-all duration-200 ease-[cubic-bezier(0.34,1.4,0.64,1)] group-hover:-translate-y-1 group-hover:scale-105 ${
                  isFullscreen ? "h-14 w-14 text-lg" : "h-13 w-13 text-base"
                } ${otherStyle.surfaceClass} ${
                  selected.kind === "other-buttons"
                    ? "scale-105 ring-2 ring-slate-900 ring-offset-2 shadow-md"
                    : "group-hover:shadow-md"
                }`}
              >
                <span aria-hidden="true">{otherStyle.symbol}</span>
              </span>
              <span className="mt-1.5 text-xs font-bold text-slate-900">
                Other buttons
              </span>
              <span className="text-[10px] font-medium leading-tight text-slate-600">
                Unclear
              </span>
            </button>
          ) : null}

          {visibleNav.length === 0 && !showOtherButtons ? (
            <p className="py-2 text-xs text-slate-500">
              No navigation buttons specified yet.
            </p>
          ) : null}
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

        {createPortal(
          <div
            className="br-backdrop-in fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-3 backdrop-blur-sm sm:p-6"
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
              className={`br-modal-in br-no-anchor flex max-h-[92vh] w-full flex-col overflow-hidden rounded-2xl border border-slate-300/80 bg-[var(--br-canvas)] shadow-[var(--br-shadow-modal)] transition-all duration-300 ease-[cubic-bezier(0.22,1,0.36,1)] ${
                fullscreenWide ? "max-w-[96vw]" : "max-w-5xl"
              }`}
            >
              <div className="br-card-header flex flex-wrap items-center justify-between gap-3 border-b px-5 py-3.5">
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
                    Click any control or stacked section to inspect details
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

              <div className="br-scroll-area flex-1 overflow-y-auto p-4 sm:p-6">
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
      <div className="br-card-header flex flex-wrap items-center justify-between gap-3 border-b px-4 py-3 sm:px-5">
        <div>
          <h2
            id="skeleton-heading"
            className="text-sm font-bold tracking-tight text-slate-900 sm:text-[15px]"
          >
            Screen skeleton
          </h2>
          <p className="text-xs text-slate-500">
            Click controls or expandable sections to inspect what they show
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
            <ExpandIcon className="h-3.5 w-3.5" />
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
