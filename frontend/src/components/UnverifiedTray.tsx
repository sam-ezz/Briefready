import type { UnverifiedItem } from "../types/state";
import { AlertIcon } from "./Icons";

interface UnverifiedTrayProps {
  items: UnverifiedItem[];
  onAddAsUserMarked: (item: UnverifiedItem) => void;
}

/**
 * "Not found in client's words" tray.
 * Never displays or stores a failed quote. Adding an item marks it unclear with origin "user".
 */
export function UnverifiedTray({
  items,
  onAddAsUserMarked,
}: UnverifiedTrayProps) {
  if (items.length === 0) return null;

  return (
    <section
      aria-labelledby="unverified-heading"
      data-testid="unverified-tray"
      className="rounded-2xl border-2 border-dashed border-slate-300 bg-[#fafaf7] p-4"
    >
      <div className="mb-3 flex items-start gap-2.5 border-b border-slate-200 pb-2.5">
        <AlertIcon className="mt-0.5 h-4 w-4 shrink-0 text-amber-700" />
        <div>
          <h2
            id="unverified-heading"
            className="text-sm font-bold tracking-tight text-slate-900"
          >
            Not found in client’s words
          </h2>
          <p className="text-xs text-slate-600">
            These suggestions could not be matched uniquely in the client’s text,
            so they are not shown as confirmed.
          </p>
        </div>
      </div>

      <ul className="space-y-2">
        {items.map((item) => (
          <li
            key={item.id}
            className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-200 bg-white p-3 shadow-2xs"
          >
            <div className="min-w-0 flex-1">
              <p className="text-sm font-bold text-slate-900">{item.label}</p>
              <p className="mt-0.5 text-xs text-slate-600">{item.question}</p>
            </div>
            <button
              type="button"
              onClick={() => onAddAsUserMarked(item)}
              className="br-btn-secondary shrink-0 px-3 py-1.5 text-xs font-semibold"
            >
              Add as Marked by you
            </button>
          </li>
        ))}
      </ul>
    </section>
  );
}
