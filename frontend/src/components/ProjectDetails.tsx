import { useState } from "react";
import {
  deriveButtonSummary,
  isVagueTermOverlappingSlot,
  SLOT_ORDER,
} from "../lib/stateUtils";
import {
  ChangedBadge,
  ConflictBadge,
  getItemStyle,
  StatusBadge,
} from "./StatusBadge";
import type {
  Certainty,
  Evidence,
  Item,
  NamedItem,
  ProjectState,
} from "../types/state";
import { EditIcon, QuoteIcon } from "./Icons";

interface ProjectDetailsProps {
  state: ProjectState;
  activeHighlightId: string | null;
  onHighlightItem: (id: string, label: string, evidences: Evidence[]) => void;
  onSeeInOriginal: (id: string, label: string, evidences: Evidence[]) => void;
  onEditItem?: (itemId: string, certainty: Certainty, text: string) => void;
}

function DetailRow({
  id,
  label,
  item,
  note,
  isActive,
  onHighlightItem,
  onSeeInOriginal,
  onEditItem,
}: {
  id: string;
  label: string;
  item: Item;
  note?: string;
  isActive: boolean;
  onHighlightItem: (id: string, label: string, evidences: Evidence[]) => void;
  onSeeInOriginal: (id: string, label: string, evidences: Evidence[]) => void;
  onEditItem?: (itemId: string, certainty: Certainty, text: string) => void;
}) {
  const [editing, setEditing] = useState(false);
  const [draftCertainty, setDraftCertainty] = useState<Certainty>(
    item.certainty,
  );
  const [draftText, setDraftText] = useState(item.text ?? "");

  const evidences = item.evidence ? [item.evidence] : [];
  const hasEvidence = evidences.length > 0;
  const style = getItemStyle(item.certainty, item.origin);

  const handleSave = () => {
    if (!onEditItem) return;
    onEditItem(item.id, draftCertainty, draftText.trim());
    setEditing(false);
  };

  return (
    <li
      className={`br-interactive-row flex flex-col justify-between rounded-xl border p-4 ${
        isActive
          ? "border-slate-900 bg-slate-50/90 ring-1 ring-slate-900/15"
          : "border-slate-200/90 bg-white hover:border-slate-300"
      }`}
    >
      <div>
        <div className="flex flex-wrap items-start justify-between gap-2">
          <div className="flex flex-wrap items-center gap-2">
            <span
              className={`h-2.5 w-2.5 shrink-0 rounded-full ${style.dotClass}`}
              aria-hidden="true"
            />
            <span className="text-sm font-bold text-slate-900">{label}</span>
            {note ? (
              <span className="rounded-md border border-slate-200 bg-slate-100 px-1.5 py-0.5 text-[10px] font-semibold text-slate-600">
                {note}
              </span>
            ) : null}
          </div>
          <div className="flex flex-wrap items-center gap-1.5">
            <StatusBadge certainty={item.certainty} origin={item.origin} />
            {item.changed ? <ChangedBadge /> : null}
            {item.conflict ? <ConflictBadge /> : null}
          </div>
        </div>

        {item.text ? (
          <p className="mt-2.5 text-sm leading-relaxed text-slate-800">
            “{item.text}”
          </p>
        ) : (
          <p className="mt-2.5 text-sm font-medium text-slate-500">
            Not specified yet.
          </p>
        )}

        {item.question && !note ? (
          <p className="mt-2.5 rounded-lg border border-slate-200/80 bg-[#f8f8f4] px-3 py-2 text-xs leading-relaxed text-slate-700">
            <span className="font-bold text-slate-900">Question:</span>{" "}
            {item.question}
          </p>
        ) : null}
      </div>

      {/* Action buttons or smoothly animated inline editor */}
      <div className="mt-3 pt-1">
        <div
          className="flex flex-wrap items-center gap-2"
          aria-hidden={editing}
        >
          {hasEvidence ? (
            <>
              <button
                type="button"
                aria-pressed={isActive}
                onClick={() => onHighlightItem(id, label, evidences)}
                className={`inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1.5 text-xs font-semibold transition duration-150 hover:-translate-y-0.5 active:scale-95 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-slate-900 ${
                  isActive
                    ? "border-amber-700 bg-amber-100 text-amber-950 shadow-2xs"
                    : "border-slate-300 bg-white text-slate-800 hover:border-slate-500 hover:bg-slate-50"
                }`}
              >
                <QuoteIcon className="h-3.5 w-3.5" />
                Highlight quote
              </button>
              <button
                type="button"
                onClick={() => onSeeInOriginal(id, label, evidences)}
                className="br-btn-secondary inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-semibold focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-slate-900"
              >
                See in original
              </button>
            </>
          ) : (
            <span className="sr-only">{style.label}</span>
          )}
          {onEditItem && !editing ? (
            <button
              type="button"
              onClick={() => {
                setDraftCertainty(item.certainty);
                setDraftText(item.text ?? "");
                setEditing(true);
              }}
              className="br-btn-secondary inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-semibold text-slate-900 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-slate-900"
            >
              <EditIcon className="h-3.5 w-3.5 text-slate-700" />
              Edit
            </button>
          ) : null}
        </div>

        {onEditItem ? (
          <div
            className={`br-accordion ${editing ? "mt-2.5" : ""}`}
            data-open={editing ? "true" : "false"}
          >
            <div className="br-accordion-inner">
              {editing ? (
                <div className="rounded-xl border border-slate-300 bg-slate-50/90 p-3">
                  <p className="text-[11px] font-bold uppercase tracking-wider text-slate-600">
                    Update decision · Marked by you
                  </p>
                  <div className="mt-2 flex flex-wrap gap-1.5">
                    {(
                      [
                        ["confirmed", "Confirmed"],
                        ["flexible", "Up to you"],
                        ["unclear", "Unclear"],
                        ["missing", "Missing"],
                      ] as Array<[Certainty, string]>
                    ).map(([val, text]) => (
                      <button
                        key={val}
                        type="button"
                        onClick={() => setDraftCertainty(val)}
                        className={`rounded-md border px-2.5 py-1 text-[11px] font-semibold transition duration-150 hover:-translate-y-0.5 active:scale-95 ${
                          draftCertainty === val
                            ? val === "flexible"
                              ? "border-sky-700 bg-sky-700 text-white"
                              : "border-slate-900 bg-slate-900 text-white"
                            : "border-slate-300 bg-white text-slate-700 hover:border-slate-500 hover:bg-slate-100"
                        }`}
                      >
                        {text}
                      </button>
                    ))}
                  </div>
                  <input
                    type="text"
                    value={draftText}
                    onChange={(e) => setDraftText(e.target.value)}
                    placeholder="Decision or note (saved as Marked by you)"
                    className="mt-2.5 w-full rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs text-slate-900 transition focus:border-slate-900 focus:ring-2 focus:ring-slate-900/10 focus:outline-none"
                  />
                  <div className="mt-2.5 flex items-center gap-2">
                    <button
                      type="button"
                      onClick={handleSave}
                      className="br-btn-primary px-3 py-1.5 text-xs"
                    >
                      Save
                    </button>
                    <button
                      type="button"
                      onClick={() => setEditing(false)}
                      className="br-btn-secondary px-3 py-1.5 text-xs"
                    >
                      Cancel
                    </button>
                  </div>
                </div>
              ) : null}
            </div>
          </div>
        ) : null}
      </div>
    </li>
  );
}

function NoteSection({
  title,
  emptyText,
  items,
  activeHighlightId,
  noteFor,
  onHighlightItem,
  onSeeInOriginal,
  onEditItem,
}: {
  title: string;
  emptyText: string;
  items: NamedItem[];
  activeHighlightId: string | null;
  noteFor?: (item: NamedItem) => string | undefined;
  onHighlightItem: (id: string, label: string, evidences: Evidence[]) => void;
  onSeeInOriginal: (id: string, label: string, evidences: Evidence[]) => void;
  onEditItem?: (itemId: string, certainty: Certainty, text: string) => void;
}) {
  return (
    <div className="mt-6">
      <h3 className="mb-2.5 flex items-center justify-between text-xs font-bold uppercase tracking-wider text-slate-600">
        <span>{title}</span>
        <span
          aria-hidden="true"
          className="br-mono rounded-md bg-slate-100 px-1.5 py-0.5 text-[11px] font-semibold text-slate-500"
        >
          {items.length}
        </span>
      </h3>
      {items.length === 0 ? (
        <p className="rounded-xl border border-dashed border-slate-200 bg-slate-50/50 px-3.5 py-2.5 text-xs text-slate-500">
          {emptyText}
        </p>
      ) : (
        <ul className="grid grid-cols-1 items-start gap-3 md:grid-cols-2">
          {items.map((item) => (
            <DetailRow
              key={item.id}
              id={item.id}
              label={item.label}
              item={item}
              note={noteFor?.(item)}
              isActive={activeHighlightId === item.id}
              onHighlightItem={onHighlightItem}
              onSeeInOriginal={onSeeInOriginal}
              onEditItem={onEditItem}
            />
          ))}
        </ul>
      )}
    </div>
  );
}

export function ProjectDetails({
  state,
  activeHighlightId,
  onHighlightItem,
  onSeeInOriginal,
  onEditItem,
}: ProjectDetailsProps) {
  const derived = deriveButtonSummary(state.elements);
  const derivedOrigin = derived.isClientConfirmed
    ? "client"
    : derived.isUserMarked
      ? "user"
      : "none";

  return (
    <section
      aria-labelledby="project-details-heading"
      className="br-card overflow-hidden"
    >
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200/80 bg-[#fafaf6] px-4 py-3 sm:px-5">
        <div>
          <h2
            id="project-details-heading"
            className="text-sm font-bold tracking-tight text-slate-900 sm:text-[15px]"
          >
            Project details
          </h2>
          <p className="text-xs text-slate-500">
            Core scope slots and derived button summary
          </p>
        </div>
        <span className="rounded-md border border-slate-200 bg-white px-2.5 py-1 text-[11px] font-semibold text-slate-600">
          Edits save as “Marked by you”
        </span>
      </div>

      <div className="p-4 sm:p-5">
        <ul className="grid grid-cols-1 items-start gap-3 md:grid-cols-2">
          {SLOT_ORDER.map(({ key, label }) => {
            const item = state.slots[key];
            return (
              <DetailRow
                key={item.id}
                id={item.id}
                label={label}
                item={item}
                isActive={activeHighlightId === item.id}
                onHighlightItem={onHighlightItem}
                onSeeInOriginal={onSeeInOriginal}
                onEditItem={onEditItem}
              />
            );
          })}

          <li
            data-testid="derived-button-summary"
            data-certainty={derived.certainty}
            data-client-confirmed={derived.isClientConfirmed ? "true" : "false"}
            className={`br-interactive-row flex flex-col justify-between rounded-xl border-2 p-4 ${
              derived.isClientConfirmed
                ? "border-solid border-emerald-700 bg-emerald-50/90"
                : derived.isUserMarked
                  ? "border-solid border-slate-700 bg-white"
                  : derived.certainty === "unclear"
                    ? "border-dashed border-amber-700 bg-amber-50/90"
                    : "border-dotted border-rose-700 bg-rose-50/90"
            }`}
          >
            <div>
              <div className="flex flex-wrap items-start justify-between gap-2">
                <span className="text-sm font-bold text-slate-900">
                  What each button does
                </span>
                <StatusBadge
                  certainty={derived.certainty}
                  origin={derivedOrigin}
                  labelOverride={derived.label}
                />
              </div>
              <p className="mt-2.5 text-sm leading-relaxed text-slate-800">
                {derived.text}
              </p>
            </div>
            <p className="mt-3 text-[11px] font-medium text-slate-600">
              Automatically derived from listed button screens
            </p>
          </li>
        </ul>

        <NoteSection
          title="Vague words"
          emptyText="None noted."
          items={state.vagueTerms}
          activeHighlightId={activeHighlightId}
          noteFor={(item) =>
            isVagueTermOverlappingSlot(item, state.slots)
              ? "Shown in slot"
              : undefined
          }
          onHighlightItem={onHighlightItem}
          onSeeInOriginal={onSeeInOriginal}
          onEditItem={onEditItem}
        />

        <NoteSection
          title="Other requirements"
          emptyText="None noted."
          items={state.otherRequirements}
          activeHighlightId={activeHighlightId}
          onHighlightItem={onHighlightItem}
          onSeeInOriginal={onSeeInOriginal}
          onEditItem={onEditItem}
        />

        <NoteSection
          title="Exclusions"
          emptyText="None noted."
          items={state.exclusions}
          activeHighlightId={activeHighlightId}
          onHighlightItem={onHighlightItem}
          onSeeInOriginal={onSeeInOriginal}
          onEditItem={onEditItem}
        />
      </div>
    </section>
  );
}
