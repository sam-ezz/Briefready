import { useEffect, useRef } from "react";
import { buildHighlightSegments } from "../lib/highlight";
import type { Evidence, Message } from "../types/state";
import { QuoteIcon, ShieldCheckIcon } from "./Icons";

interface OriginalMessagesProps {
  messages: Message[];
  evidences: Evidence[];
  scrollRequestId: number;
  activeLabel: string | null;
}

export function OriginalMessages({
  messages,
  evidences,
  scrollRequestId,
  activeLabel,
}: OriginalMessagesProps) {
  const firstQuoteRef = useRef<HTMLElement | null>(null);

  useEffect(() => {
    if (scrollRequestId > 0 && firstQuoteRef.current) {
      if (typeof firstQuoteRef.current.scrollIntoView === "function") {
        firstQuoteRef.current.scrollIntoView({
          behavior: "smooth",
          block: "center",
        });
      }
    }
  }, [scrollRequestId, evidences]);

  // Pick the first message containing any evidence so ref attachment stays pure.
  const firstQuoteMessageId =
    messages.find((m) => evidences.some((ev) => ev.messageId === m.id))?.id ??
    null;

  return (
    <section
      aria-labelledby="original-messages-heading"
      className="br-card flex flex-col overflow-hidden lg:max-h-[calc(100vh-8.75rem)]"
    >
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200/80 bg-[#fafaf6] px-4 py-3 sm:px-5">
        <div className="flex items-center gap-2">
          <QuoteIcon className="h-4 w-4 text-slate-600" />
          <h2
            id="original-messages-heading"
            className="text-sm font-bold tracking-tight text-slate-900 sm:text-[15px]"
          >
            Original messages
          </h2>
        </div>

        {activeLabel ? (
          <span className="br-pop inline-flex max-w-full items-center gap-1.5 truncate rounded-md border border-amber-300 bg-amber-50 px-2 py-0.5 text-[11px] font-semibold text-amber-950">
            <span className="h-1.5 w-1.5 shrink-0 rounded-full bg-amber-500" aria-hidden="true" />
            Highlighting: {activeLabel}
          </span>
        ) : (
          <span className="text-[11px] font-medium text-slate-500">
            Select an item to highlight its quote
          </span>
        )}
      </div>

      <div className="br-scroll-area flex-1 space-y-3 overflow-y-auto p-4 sm:p-5">
        {messages.map((msg) => {
          const msgRanges = evidences
            .filter((ev) => ev.messageId === msg.id)
            .map((ev) => ({ start: ev.start, end: ev.end }));
          const segments = buildHighlightSegments(msg.text, msgRanges);
          const isOther = msg.from === "other";
          const isReply = msg.kind === "reply";

          return (
            <article
              key={msg.id}
              data-message-id={msg.id}
              className={`br-interactive-row rounded-xl border p-4 ${
                isOther
                  ? "border-slate-200 bg-slate-100/80 text-slate-500"
                  : isReply
                    ? "border-sky-200/90 bg-sky-50/45 text-slate-900"
                    : "border-slate-200/90 bg-white text-slate-900 shadow-2xs"
              }`}
            >
              <div className="mb-2 flex items-center justify-between gap-2">
                <div className="flex items-center gap-1.5">
                  <span
                    className={`rounded-md px-1.5 py-0.5 text-[10px] font-bold uppercase tracking-wider ${
                      isReply
                        ? "bg-sky-100 text-sky-900"
                        : "bg-slate-100 text-slate-700"
                    }`}
                  >
                    {msg.kind === "request" ? "Request" : "Reply"}
                  </span>
                  <span aria-hidden="true" className="text-slate-300">
                    ·
                  </span>
                  <span className="text-[11px] font-semibold text-slate-600">
                    {isOther ? "Other (context only)" : "Client"}
                  </span>
                </div>
                {msgRanges.length > 0 ? (
                  <span className="br-mono br-pop rounded bg-amber-100 px-1.5 py-0.5 text-[10px] font-semibold text-amber-900">
                    {msgRanges.length} {msgRanges.length === 1 ? "match" : "matches"}
                  </span>
                ) : null}
              </div>

              <p className="whitespace-pre-wrap text-[14px] leading-relaxed">
                {segments.map((seg, idx) => {
                  if (seg.tier === "quote") {
                    const attach =
                      seg.isFirstQuote && msg.id === firstQuoteMessageId;
                    return (
                      <mark
                        key={idx}
                        ref={attach ? firstQuoteRef : undefined}
                        className="quote-mark"
                        data-testid="highlight-quote"
                      >
                        {seg.text}
                      </mark>
                    );
                  }
                  if (seg.tier === "sentence") {
                    return (
                      <mark
                        key={idx}
                        className="sentence-mark"
                        data-testid="highlight-sentence"
                      >
                        {seg.text}
                      </mark>
                    );
                  }
                  return <span key={idx}>{seg.text}</span>;
                })}
              </p>
            </article>
          );
        })}
      </div>

      <div className="flex items-start gap-2 border-t border-slate-200/80 bg-[#fafaf6] px-4 py-2.5 text-[11px] leading-relaxed text-slate-600 sm:px-5">
        <ShieldCheckIcon className="mt-0.5 h-3.5 w-3.5 shrink-0 text-slate-500" />
        <p>
          A quote match proves the words exist. It does not prove they were
          interpreted correctly.
        </p>
      </div>
    </section>
  );
}
