import { useState } from "react";
import {
  ChangedBadge,
  ConflictBadge,
  getItemStyle,
  StatusBadge,
} from "./StatusBadge";
import type { Certainty, Element, Evidence, Item } from "../types/state";
import { EditIcon, QuoteIcon } from "./Icons";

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
      className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white/95 px-2.5 py-1.5 text-xs font-semibold text-slate-900 shadow-2xs transition hover:border-slate-500 hover:bg-white focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-slate-900"
    >
      <QuoteIcon className="h-3.5 w-3.5 text-slate-600" />
      See in original
    </button>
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
}: SkeletonPanelProps) {
  const [editingId, setEditingId] = useState<string | null>(null);
  const [draftCertainty, setDraftCertainty] = useState<Certainty>("confirmed");
  const [draftText, setDraftText] = useState("");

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
  let mainTitle = "Home screen";
  let mainItem: Item = homeScreen;
  let mainEvidences: Evidence[] = homeScreen.evidence
    ? [homeScreen.evidence]
    : [];

  if (selectedElement) {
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
    mainTitle = "Other buttons";
    mainItem = unnamedButtons;
    mainEvidences = unnamedButtons.evidence ? [unnamedButtons.evidence] : [];
  }

  const mainStyle = getItemStyle(mainItem.certainty, mainItem.origin);
  const otherStyle = getItemStyle(
    unnamedButtons.certainty,
    unnamedButtons.origin,
  );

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

  return (
    <section
      aria-labelledby="skeleton-heading"
      className="br-card overflow-hidden"
    >
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200/80 bg-[#fafaf7] px-4 py-3">
        <div>
          <h2
            id="skeleton-heading"
            className="text-sm font-bold tracking-tight text-slate-900"
          >
            Screen skeleton
          </h2>
          <p className="text-[11px] text-slate-500">
            Click a box or circle to inspect what it opens
          </p>
        </div>

        {/* Compact accessible legend */}
        <div className="flex flex-wrap items-center gap-2 text-[10px] font-semibold text-slate-600">
          <span className="inline-flex items-center gap-1">
            <span className="h-2.5 w-2.5 rounded-sm border border-solid border-emerald-700 bg-emerald-100" />
            Confirmed
          </span>
          <span className="inline-flex items-center gap-1">
            <span className="h-2.5 w-2.5 rounded-sm border border-dashed border-amber-700 bg-amber-100" />
            Unclear
          </span>
          <span className="inline-flex items-center gap-1">
            <span className="h-2.5 w-2.5 rounded-sm border border-dotted border-rose-700 bg-rose-100" />
            Missing
          </span>
          <span className="inline-flex items-center gap-1">
            <span className="h-2.5 w-2.5 rounded-sm border border-solid border-slate-700 bg-white" />
            You
          </span>
        </div>
      </div>

      <div className="p-4 sm:p-5">
        {/* Tactile single-screen skeleton device frame */}
        <div className="br-device-frame mx-auto max-w-[34rem] p-3 sm:p-3.5">
          {/* Subtle frame chrome */}
          <div className="mb-2.5 flex items-center justify-between px-1">
            <div className="flex items-center gap-1.5" aria-hidden="true">
              <span className="h-2 w-2 rounded-full bg-slate-300" />
              <span className="h-2 w-2 rounded-full bg-slate-300" />
              <span className="h-2 w-2 rounded-full bg-slate-300" />
            </div>
            <span className="br-mono text-[10px] font-medium text-slate-400">
              {selectedElement ? `target: ${selectedElement.id}` : selected.kind === "other-buttons" ? "target: unnamed" : "target: home"}
            </span>
          </div>

          {/* Top area (up to 2 boxes) */}
          <div
            aria-label="Top area"
            className="mb-3 flex min-h-[3.5rem] flex-wrap items-center gap-2 rounded-xl border border-slate-200/90 bg-white p-2 shadow-2xs"
          >
            {visibleTop.length === 0 ? (
              <span className="px-2 text-xs font-medium text-slate-400">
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
                    className={`flex min-w-[8rem] flex-1 flex-col items-start rounded-lg px-3.5 py-2 text-left transition hover:-translate-y-0.5 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-slate-900 ${
                      style.surfaceClass
                    } ${
                      isSelected
                        ? "ring-2 ring-slate-900 ring-offset-2"
                        : "hover:shadow-sm"
                    }`}
                  >
                    <span className="text-sm font-bold leading-tight">
                      {el.label}
                    </span>
                    <span className="mt-0.5 flex items-center gap-1 text-[11px] font-semibold opacity-90">
                      <span aria-hidden="true">{style.symbol}</span>
                      <span>{style.label}</span>
                      {el.exists.changed ? (
                        <span className="ml-1 underline">Changed</span>
                      ) : null}
                    </span>
                  </button>
                );
              })
            )}
          </div>

          {/* Main display (aria-live="polite") */}
          <div
            aria-live="polite"
            data-testid="main-display"
            data-certainty={mainItem.certainty}
            data-origin={mainItem.origin}
            className={`mb-3 min-h-[12.5rem] rounded-xl p-4 transition-all duration-200 sm:p-5 ${mainStyle.surfaceClass}`}
          >
            <div className="flex flex-wrap items-start justify-between gap-2">
              <div>
                <p className="br-mono text-[10px] font-semibold uppercase tracking-wider opacity-70">
                  Main display
                </p>
                <h3 className="mt-0.5 text-lg font-extrabold tracking-tight">
                  {mainTitle}
                </h3>
              </div>
              <ItemMetaBadges item={mainItem} />
            </div>

            {selectedElement ? (
              <div className="mt-3 rounded-lg border border-black/10 bg-white/85 p-2.5 text-xs text-slate-900 backdrop-blur-xs">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="font-bold">
                    Button: {selectedElement.label}
                  </span>
                  <ItemMetaBadges item={selectedElement.exists} />
                </div>
                {selectedElement.exists.text ? (
                  <p className="mt-1 text-slate-700">
                    “{selectedElement.exists.text}”
                  </p>
                ) : null}
              </div>
            ) : null}

            <div className="mt-3.5 text-sm leading-relaxed">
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
                <p className="mt-2.5 rounded-lg border border-black/10 bg-white/80 px-3 py-2 text-xs font-medium text-slate-900">
                  <span className="font-bold">Question:</span> {mainItem.question}
                </p>
              ) : null}
            </div>

            {/* Inline quick edit form (two-way sync with skeleton & counts) */}
            {editingId === mainItem.id && onEditItem ? (
              <div className="mt-3 rounded-lg border border-slate-300 bg-white p-3 text-slate-900 shadow-sm">
                <p className="text-xs font-bold text-slate-900">
                  Edit decision (saved as “Marked by you”)
                </p>
                <div className="mt-2 flex flex-wrap gap-1.5">
                  {(["confirmed", "unclear", "missing"] as Certainty[]).map(
                    (c) => (
                      <button
                        key={c}
                        type="button"
                        onClick={() => setDraftCertainty(c)}
                        className={`rounded-md border px-2.5 py-1 text-[11px] font-semibold capitalize transition ${
                          draftCertainty === c
                            ? "border-slate-900 bg-slate-900 text-white"
                            : "border-slate-300 bg-white text-slate-700 hover:bg-slate-100"
                        }`}
                      >
                        {c}
                      </button>
                    ),
                  )}
                </div>
                <textarea
                  value={draftText}
                  onChange={(e) => setDraftText(e.target.value)}
                  rows={2}
                  placeholder="Write what this screen should show…"
                  className="mt-2 w-full rounded-lg border border-slate-300 px-2.5 py-1.5 text-xs text-slate-900 focus:border-slate-900 focus:outline-none"
                />
                <div className="mt-2 flex items-center gap-2">
                  <button
                    type="button"
                    onClick={saveEdit}
                    className="br-btn-primary px-3 py-1 text-xs"
                  >
                    Save as Marked by you
                  </button>
                  <button
                    type="button"
                    onClick={() => setEditingId(null)}
                    className="br-btn-secondary px-3 py-1 text-xs"
                  >
                    Cancel
                  </button>
                </div>
              </div>
            ) : (
              <div className="mt-3.5 flex flex-wrap items-center gap-2">
                <SeeInOriginalButton
                  label={selectedElement ? selectedElement.label : mainTitle}
                  evidences={mainEvidences}
                  onSeeInOriginal={onSeeInOriginal}
                />
                {onEditItem ? (
                  <button
                    type="button"
                    onClick={() => startEdit(mainItem)}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white/95 px-2.5 py-1.5 text-xs font-semibold text-slate-900 shadow-2xs transition hover:border-slate-500 hover:bg-white focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-slate-900"
                  >
                    <EditIcon className="h-3 w-3 text-slate-600" />
                    Update status
                  </button>
                ) : null}
              </div>
            )}
          </div>

          {/* Bottom navigation dock (up to 5 circles + "Other buttons" circle) */}
          <div
            aria-label="Bottom navigation"
            className="rounded-xl border border-slate-200/90 bg-white px-3 py-3.5 shadow-2xs"
          >
            <div className="flex flex-wrap items-start justify-center gap-3.5 sm:gap-5">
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
                    className="group flex w-20 flex-col items-center rounded-xl py-1 text-center focus:outline-none focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-slate-900"
                  >
                    <span
                      data-testid={`circle-${el.id}`}
                      data-certainty={el.exists.certainty}
                      data-origin={el.exists.origin}
                      className={`flex h-12 w-12 items-center justify-center rounded-full text-lg font-bold transition duration-150 group-hover:-translate-y-0.5 ${
                        style.surfaceClass
                      } ${
                        isSelected
                          ? "ring-2 ring-slate-900 ring-offset-2"
                          : "group-hover:shadow-md"
                      }`}
                    >
                      <span aria-hidden="true">{style.symbol}</span>
                    </span>
                    <span className="mt-1.5 text-xs font-bold text-slate-900">
                      {el.label}
                    </span>
                    <span className="text-[11px] font-medium leading-tight text-slate-600">
                      {style.label}
                    </span>
                    {el.exists.changed ? (
                      <span className="mt-0.5 text-[10px] font-bold text-sky-900 underline">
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
                className="group flex w-24 flex-col items-center rounded-xl py-1 text-center focus:outline-none focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-slate-900"
              >
                <span
                  data-testid="circle-other-buttons"
                  data-certainty={unnamedButtons.certainty}
                  data-origin={unnamedButtons.origin}
                  className={`flex h-12 w-12 items-center justify-center rounded-full text-lg font-bold transition duration-150 group-hover:-translate-y-0.5 ${
                    otherStyle.surfaceClass
                  } ${
                    selected.kind === "other-buttons"
                      ? "ring-2 ring-slate-900 ring-offset-2"
                      : "group-hover:shadow-md"
                  }`}
                >
                  <span aria-hidden="true">{otherStyle.symbol}</span>
                </span>
                <span className="mt-1.5 text-xs font-bold text-slate-900">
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

        {/* Overflow beyond 2 top / 5 nav */}
        {overflowAll.length > 0 ? (
          <div className="mt-4 rounded-xl border border-slate-200 bg-slate-50/80 p-3">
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
                      className={`flex w-full items-center justify-between rounded-lg border px-3 py-2 text-left text-sm transition focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-slate-900 ${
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
        ) : null}
      </div>
    </section>
  );
}
