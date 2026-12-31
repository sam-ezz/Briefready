import { useEffect, useMemo, useRef, useState } from "react";
import { extractMessages } from "../lib/api";
import { detectPii } from "../lib/piiCheck";
import { buildMessagesFromPaste, parsePastedText } from "../lib/speakers";
import type { AnalysisMode, ProjectState } from "../types/state";
import {
  AlertIcon,
  MicIcon,
  PlayIcon,
  ShieldCheckIcon,
  SparkIcon,
  UploadIcon,
} from "./Icons";

export const MAX_INTAKE_CHARS = 6000;
const SLOW_REQUEST_MS = 4000;
const GEMINI_TERMS_URL = "https://aistudio.google.com/docs/terms";

interface IntakePanelProps {
  tier: "free" | "paid";
  onExtracted: (state: ProjectState) => void;
  onLoadSampleA: () => void;
  onLoadSampleB: () => void;
  onLoadSampleC?: () => void;
}

interface AudioSegmentDemo {
  id: string;
  startSec: number;
  endSec: number;
  speaker: string;
  text: string;
  status: "confirmed" | "unclear";
  note: string;
}

const DEMO_AUDIO_SEGMENTS: AudioSegmentDemo[] = [
  {
    id: "seg-1",
    startSec: 70,
    endSec: 75,
    speaker: "Client",
    text: "Actually let's skip online payments for the first version.",
    status: "unclear",
    note: "Contradicts segment at 03:40 — marked Unclear until confirmed.",
  },
  {
    id: "seg-2",
    startSec: 82,
    endSec: 87,
    speaker: "Client",
    text: "We definitely need a contact form on the page.",
    status: "confirmed",
    note: "Exact quote verified at 01:22–01:27 (pre-roll starts at 01:19).",
  },
  {
    id: "seg-3",
    startSec: 220,
    endSec: 226,
    speaker: "Client",
    text: "Maybe we can plug in Stripe later if launch goes well.",
    status: "unclear",
    note: "Paired with 01:10 as a possible contradiction (TBC).",
  },
];

function formatTime(sec: number): string {
  const clamped = Math.max(0, Math.floor(sec));
  const m = Math.floor(clamped / 60);
  const s = clamped % 60;
  return `${String(m).padStart(2, "0")}:${String(s).padStart(2, "0")}`;
}

export function IntakePanel({
  tier,
  onExtracted,
  onLoadSampleA,
  onLoadSampleB,
  onLoadSampleC,
}: IntakePanelProps) {
  const [inputMode, setInputMode] = useState<"text" | "audio">("text");
  const [analysisMode, setAnalysisMode] = useState<AnalysisMode>("detailed");
  const [rawText, setRawText] = useState("");
  const [includeEmailQuotes, setIncludeEmailQuotes] = useState(false);
  const [clientSpeaker, setClientSpeaker] = useState<string | null>(null);
  const [allFromClient, setAllFromClient] = useState(false);
  const [piiAcknowledged, setPiiAcknowledged] = useState(false);
  const [isLoading, setIsLoading] = useState(false);
  const [isSlow, setIsSlow] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [unsupportedMessage, setUnsupportedMessage] = useState<string | null>(
    null,
  );

  // Optional audio input state (Master Plan Improvement #3)
  const [audioConsent, setAudioConsent] = useState(false);
  const [audioFile, setAudioFile] = useState<File | null>(null);
  const [audioUrl, setAudioUrl] = useState<string | null>(null);
  const [preRollSec, setPreRollSec] = useState<number>(3);
  const [lastSeek, setLastSeek] = useState<{
    segmentId: string;
    originalSec: number;
    seekSec: number;
  } | null>(null);
  const audioRef = useRef<HTMLAudioElement | null>(null);

  const slowTimerRef = useRef<number | null>(null);

  useEffect(() => {
    return () => {
      if (slowTimerRef.current !== null) {
        window.clearTimeout(slowTimerRef.current);
      }
    };
  }, []);

  useEffect(() => {
    return () => {
      if (audioUrl) {
        URL.revokeObjectURL(audioUrl);
      }
    };
  }, [audioUrl]);

  const parsed = useMemo(
    () => parsePastedText(rawText, includeEmailQuotes),
    [rawText, includeEmailQuotes],
  );
  const piiWarnings = useMemo(() => detectPii(rawText), [rawText]);

  const needsSpeakerChoice =
    parsed.speakers.length >= 2 &&
    !allFromClient &&
    (clientSpeaker === null || !parsed.speakers.includes(clientSpeaker));

  const showPiiWarning = piiWarnings.length > 0 && !piiAcknowledged;

  const handleTextChange = (next: string) => {
    setRawText(next.slice(0, MAX_INTAKE_CHARS));
    setPiiAcknowledged(false);
    setError(null);
    setUnsupportedMessage(null);
  };

  const handleAudioFileChange = (file: File | null) => {
    if (audioUrl) {
      URL.revokeObjectURL(audioUrl);
      setAudioUrl(null);
    }
    setAudioFile(file);
    if (file) {
      setAudioUrl(URL.createObjectURL(file));
    }
    setLastSeek(null);
  };

  const handlePreRollJump = (seg: AudioSegmentDemo) => {
    const seekSec = Math.max(0, seg.startSec - preRollSec);
    setLastSeek({
      segmentId: seg.id,
      originalSec: seg.startSec,
      seekSec,
    });
    if (audioRef.current && audioUrl) {
      audioRef.current.currentTime = seekSec;
      void audioRef.current.play().catch(() => {});
    }
  };

  const runAnalyse = async () => {
    if (isLoading) return;
    if (!rawText.trim()) {
      setError("Please paste a client request first.");
      return;
    }
    if (needsSpeakerChoice) {
      setError(
        "Please choose which speaker is the client, or select 'All of this is from the client'.",
      );
      return;
    }

    const messages = buildMessagesFromPaste(parsed, {
      clientSpeaker,
      allFromClient,
    });
    if (
      messages.filter((m) => m.from === "client" && m.text.trim()).length === 0
    ) {
      setError("No client text found to analyse.");
      return;
    }

    setError(null);
    setUnsupportedMessage(null);
    setIsLoading(true);
    setIsSlow(false);
    slowTimerRef.current = window.setTimeout(
      () => setIsSlow(true),
      SLOW_REQUEST_MS,
    );

    try {
      const result = await extractMessages(messages);
      if (!result.supported) {
        setUnsupportedMessage(result.message);
      } else {
        onExtracted(result.state);
      }
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : "Something went wrong. Please retry.",
      );
    } finally {
      if (slowTimerRef.current !== null) {
        window.clearTimeout(slowTimerRef.current);
        slowTimerRef.current = null;
      }
      setIsLoading(false);
      setIsSlow(false);
    }
  };

  const charPct = Math.min(100, Math.round((rawText.length / MAX_INTAKE_CHARS) * 100));

  return (
    <section
      aria-labelledby="intake-heading"
      className="br-card br-fade-up overflow-hidden"
    >
      {/* Top header strip with mode switch */}
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200/80 bg-[#fafaf6] px-5 py-3.5">
        <div>
          <h2
            id="intake-heading"
            className="text-base font-bold tracking-tight text-slate-900"
          >
            Paste a client request
          </h2>
          <p className="text-xs text-slate-500">
            Every confirmed claim is matched verbatim against the client’s own words.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-3">
          <div
            role="tablist"
            aria-label="Input mode"
            className="relative inline-flex rounded-xl border border-slate-200 bg-slate-100/80 p-1"
          >
            <button
              type="button"
              role="tab"
              aria-selected={inputMode === "text"}
              onClick={() => setInputMode("text")}
              className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold transition-all duration-200 ${
                inputMode === "text"
                  ? "bg-white text-slate-900 shadow-xs"
                  : "text-slate-600 hover:text-slate-950"
              }`}
            >
              <SparkIcon className="h-3.5 w-3.5" />
              Text
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={inputMode === "audio"}
              onClick={() => setInputMode("audio")}
              className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold transition-all duration-200 ${
                inputMode === "audio"
                  ? "bg-white text-slate-900 shadow-xs"
                  : "text-slate-600 hover:text-slate-950"
              }`}
            >
              <MicIcon className="h-3.5 w-3.5" />
              Call audio
            </button>
          </div>

          {inputMode === "text" ? (
            <div className="flex items-center gap-2">
              <div className="hidden h-1.5 w-16 overflow-hidden rounded-full bg-slate-200 sm:block">
                <div
                  className={`h-full rounded-full transition-all duration-200 ${
                    charPct > 90
                      ? "bg-rose-600"
                      : charPct > 70
                        ? "bg-amber-500"
                        : "bg-slate-700"
                  }`}
                  style={{ width: `${charPct}%` }}
                />
              </div>
              <span
                data-testid="char-counter"
                className="br-mono text-[11px] font-medium text-slate-600"
              >
                {rawText.length} / {MAX_INTAKE_CHARS} characters
              </span>
            </div>
          ) : null}
        </div>
      </div>

      <div className="p-5 sm:p-6">
        {inputMode === "text" ? (
          <div key="intake-text" className="br-tab-enter">
            <label htmlFor="client-request-input" className="sr-only">
              Client request text
            </label>
            <textarea
              id="client-request-input"
              value={rawText}
              onChange={(e) => handleTextChange(e.target.value)}
              maxLength={MAX_INTAKE_CHARS}
              rows={6}
              placeholder="Paste the client's email, WhatsApp thread, or request here…&#10;&#10;Example: “Need a modern booking website for my salon ASAP. Top search bar, Feed, Library, and 2 other buttons.”"
              className="min-h-[12rem] w-full resize-y rounded-xl border border-slate-300 bg-white px-4 py-3 text-sm leading-relaxed text-slate-900 shadow-2xs transition placeholder:text-slate-400 focus:border-slate-800 focus:ring-2 focus:ring-slate-900/10 focus:outline-none sm:min-h-[9.5rem]"
            />

            {parsed.speakers.length === 0 ? (
              <p className="mt-2 text-xs text-slate-500">
                Paste only the client’s words. Multi-speaker chats are detected automatically.
              </p>
            ) : null}

            {parsed.hasEmailQuotes ? (
              <label className="mt-2.5 inline-flex cursor-pointer items-center gap-2 rounded-lg border border-slate-200 bg-slate-50 px-3 py-1.5 text-xs font-medium text-slate-700">
                <input
                  type="checkbox"
                  checked={includeEmailQuotes}
                  onChange={(e) => setIncludeEmailQuotes(e.target.checked)}
                  className="h-3.5 w-3.5 rounded border-slate-400 accent-slate-900"
                />
                <span>Include quoted email lines (lines starting with &gt;)</span>
              </label>
            ) : null}

            {parsed.speakers.length >= 2 ? (
              <div
                data-testid="speaker-selector"
                className="mt-3 rounded-xl border border-amber-300 bg-amber-50/90 p-3.5"
              >
                <div className="flex items-start gap-2.5">
                  <AlertIcon className="mt-0.5 h-4 w-4 shrink-0 text-amber-800" />
                  <div className="min-w-0 flex-1">
                    <p className="text-sm font-semibold text-amber-950">
                      Which one is the client?
                    </p>
                    <p className="mt-0.5 text-xs text-amber-900/90">
                      Only the client’s messages are sent to the model or used as evidence.
                    </p>
                    <div className="mt-2.5 flex flex-wrap gap-2">
                      {parsed.speakers.map((name) => {
                        const active = !allFromClient && clientSpeaker === name;
                        return (
                          <button
                            key={name}
                            type="button"
                            aria-pressed={active}
                            onClick={() => {
                              setAllFromClient(false);
                              setClientSpeaker(name);
                            }}
                            className={`rounded-lg border px-3 py-1.5 text-xs font-semibold transition focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-slate-900 ${
                              active
                                ? "border-slate-900 bg-slate-900 text-white"
                                : "border-amber-700/60 bg-white text-slate-900 hover:bg-amber-100/70"
                            }`}
                          >
                            {name}
                          </button>
                        );
                      })}
                      <button
                        type="button"
                        aria-pressed={allFromClient}
                        onClick={() => {
                          setAllFromClient((prev) => !prev);
                          setClientSpeaker(null);
                        }}
                        className={`rounded-lg border px-3 py-1.5 text-xs font-semibold transition focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-slate-900 ${
                          allFromClient
                            ? "border-slate-900 bg-slate-900 text-white"
                            : "border-slate-300 bg-white text-slate-900 hover:bg-slate-100"
                        }`}
                      >
                        All of this is from the client
                      </button>
                    </div>
                  </div>
                </div>
              </div>
            ) : null}

            {showPiiWarning ? (
              <div
                role="alert"
                data-testid="pii-warning"
                className="mt-3 rounded-xl border border-orange-300 bg-orange-50/90 p-3.5 text-xs text-orange-950"
              >
                <div className="flex items-start gap-2.5">
                  <AlertIcon className="mt-0.5 h-4 w-4 shrink-0 text-orange-800" />
                  <div className="flex-1">
                    <p className="font-semibold">
                      Possible personal or secret details detected:{" "}
                      {piiWarnings.map((w) => w.label).join(", ")}.
                    </p>
                    <p className="mt-1 text-orange-900/90">
                      Review and remove sensitive details before sending.
                    </p>
                    <button
                      type="button"
                      onClick={() => setPiiAcknowledged(true)}
                      className="mt-2.5 rounded-lg border border-orange-700 bg-white px-3 py-1 text-xs font-semibold text-orange-950 transition hover:bg-orange-100"
                    >
                      Continue anyway
                    </button>
                  </div>
                </div>
              </div>
            ) : null}

            <div
              data-testid="privacy-notice"
              className="mt-3 flex items-start gap-2.5 rounded-xl border border-slate-200/90 bg-slate-50/80 px-3.5 py-2.5 text-xs leading-relaxed text-slate-600"
            >
              <ShieldCheckIcon className="mt-0.5 h-4 w-4 shrink-0 text-slate-500" />
              <p>
                {tier === "free"
                  ? "Your text is sent to Google's Gemini API. On the free tier Google may use it to improve its products and human reviewers may read it. Do not paste personal or confidential details. "
                  : "Your text is sent to Google's Gemini API. "}
                <a
                  href={GEMINI_TERMS_URL}
                  target="_blank"
                  rel="noreferrer"
                  className="font-semibold text-slate-900 underline decoration-slate-400 underline-offset-2 hover:decoration-slate-900"
                >
                  Google Gemini API terms
                </a>
                .
              </p>
            </div>

            {isSlow ? (
              <p
                role="status"
                className="mt-2.5 rounded-lg border border-sky-200 bg-sky-50 px-3 py-2 text-xs font-medium text-sky-900"
              >
                Server is waking up, this can take about a minute.
              </p>
            ) : null}

            {unsupportedMessage ? (
              <p
                role="alert"
                className="mt-2.5 rounded-lg border border-amber-300 bg-amber-50 px-3 py-2 text-xs font-medium text-amber-950"
              >
                {unsupportedMessage}
              </p>
            ) : null}

            {error ? (
              <div
                role="alert"
                className="mt-2.5 flex flex-wrap items-center justify-between gap-2 rounded-lg border border-rose-300 bg-rose-50 px-3 py-2 text-xs text-rose-950"
              >
                <span className="font-medium">{error}</span>
                <button
                  type="button"
                  onClick={() => void runAnalyse()}
                  disabled={isLoading}
                  className="rounded-md border border-rose-700 bg-white px-2.5 py-1 text-xs font-semibold text-rose-950 hover:bg-rose-100 disabled:opacity-50"
                >
                  Retry
                </button>
              </div>
            ) : null}

            {/* V2 Analysis mode selector — locked at intake so AI context stays clean */}
            <div className="mt-4">
              <div className="mb-2 flex items-center justify-between gap-2">
                <span className="text-xs font-bold text-slate-700">
                  Analysis depth
                </span>
                <span className="text-[11px] text-slate-500">
                  Locked per session to keep AI context clean
                </span>
              </div>
              <div
                role="radiogroup"
                aria-label="Analysis depth"
                className="grid grid-cols-1 gap-2.5 sm:grid-cols-2"
              >
                <button
                  type="button"
                  role="radio"
                  aria-checked={analysisMode === "simple"}
                  onClick={() => setAnalysisMode("simple")}
                  className={`rounded-xl border p-3 text-left transition-all duration-200 ${
                    analysisMode === "simple"
                      ? "border-slate-900 bg-slate-50 ring-1 ring-slate-900/15"
                      : "border-slate-200 bg-white hover:border-slate-400"
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-bold text-slate-900">
                      Simple
                    </span>
                    <span
                      className={`h-2.5 w-2.5 rounded-full border ${
                        analysisMode === "simple"
                          ? "border-slate-900 bg-slate-900"
                          : "border-slate-300"
                      }`}
                      aria-hidden="true"
                    />
                  </div>
                  <p className="mt-1 text-[11px] leading-relaxed text-slate-600">
                    Core scope, main tabs &amp; big blockers. Skips minor layout details so you can design freely.
                  </p>
                </button>

                <button
                  type="button"
                  role="radio"
                  aria-checked={analysisMode === "detailed"}
                  onClick={() => setAnalysisMode("detailed")}
                  className={`rounded-xl border p-3 text-left transition-all duration-200 ${
                    analysisMode === "detailed"
                      ? "border-slate-900 bg-slate-50 ring-1 ring-slate-900/15"
                      : "border-slate-200 bg-white hover:border-slate-400"
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-bold text-slate-900">
                      Detailed
                    </span>
                    <span
                      className={`h-2.5 w-2.5 rounded-full border ${
                        analysisMode === "detailed"
                          ? "border-slate-900 bg-slate-900"
                          : "border-slate-300"
                      }`}
                      aria-hidden="true"
                    />
                  </div>
                  <p className="mt-1 text-[11px] leading-relaxed text-slate-600">
                    Balanced breakdown with stacked sections (Tags, Video, Shorts) &amp; nested actions—no pixel nitpicks.
                  </p>
                </button>
              </div>
            </div>

            <div className="mt-4 flex flex-wrap items-center justify-between gap-3">
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={() => void runAnalyse()}
                  disabled={
                    isLoading ||
                    !rawText.trim() ||
                    needsSpeakerChoice ||
                    showPiiWarning
                  }
                  className="br-btn-primary inline-flex items-center gap-2 px-5 py-2.5 text-sm disabled:cursor-not-allowed disabled:opacity-45"
                >
                  <SparkIcon className="h-4 w-4" />
                  {isLoading ? "Analysing..." : "Analyse"}
                </button>

                <button
                  type="button"
                  onClick={onLoadSampleA}
                  className="br-btn-secondary px-3.5 py-2.5 text-sm"
                >
                  Try sample A
                </button>
                <button
                  type="button"
                  onClick={onLoadSampleB}
                  className="br-btn-secondary px-3.5 py-2.5 text-sm"
                >
                  Try sample B
                </button>
                {onLoadSampleC ? (
                  <button
                    type="button"
                    onClick={onLoadSampleC}
                    className="br-btn-secondary px-3.5 py-2.5 text-sm"
                  >
                    Try video app (V2)
                  </button>
                ) : null}
              </div>

              <span className="text-[11px] font-medium text-slate-500">
                No sign-up required · Client text never logged
              </span>
            </div>
          </div>
        ) : (
          /* Call Audio Input Mode with Mandatory Consent Gate & 3–5s Pre-Roll Proof Playback */
          <div key="intake-audio" className="br-tab-enter space-y-4">
            <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-4">
              <label className="flex cursor-pointer items-start gap-2.5">
                <input
                  type="checkbox"
                  checked={audioConsent}
                  onChange={(e) => setAudioConsent(e.target.checked)}
                  className="mt-0.5 h-4 w-4 rounded border-slate-400 accent-slate-900"
                />
                <span className="text-xs leading-relaxed text-slate-800">
                  <strong className="font-semibold text-slate-900">
                    Participant consent required:
                  </strong>{" "}
                  I have permission from all participants to upload and transcribe this recording.
                </span>
              </label>

              <div className="mt-3.5 flex flex-wrap items-center gap-3">
                <label
                  className={`inline-flex cursor-pointer items-center gap-2 rounded-xl border border-dashed px-4 py-3 text-xs font-semibold transition ${
                    audioConsent
                      ? "border-slate-400 bg-white text-slate-900 hover:border-slate-700 hover:bg-slate-50"
                      : "cursor-not-allowed border-slate-200 bg-slate-100 text-slate-400"
                  }`}
                >
                  <UploadIcon className="h-4 w-4" />
                  <span>
                    {audioFile
                      ? audioFile.name
                      : "Choose call recording (.mp3, .wav, .m4a)"}
                  </span>
                  <input
                    type="file"
                    accept=".mp3,.wav,.m4a,audio/*"
                    disabled={!audioConsent}
                    onChange={(e) =>
                      handleAudioFileChange(e.target.files?.[0] ?? null)
                    }
                    className="sr-only"
                  />
                </label>

                <div className="flex items-center gap-2 text-xs text-slate-600">
                  <span className="font-medium">Pre-roll lead-in:</span>
                  {[3, 5].map((sec) => (
                    <button
                      key={sec}
                      type="button"
                      onClick={() => setPreRollSec(sec)}
                      className={`rounded-md border px-2 py-1 text-xs font-semibold transition ${
                        preRollSec === sec
                          ? "border-slate-900 bg-slate-900 text-white"
                          : "border-slate-300 bg-white text-slate-700 hover:bg-slate-100"
                      }`}
                    >
                      -{sec}s
                    </button>
                  ))}
                </div>
              </div>

              {audioUrl ? (
                <audio
                  ref={audioRef}
                  src={audioUrl}
                  controls
                  className="mt-3 w-full"
                />
              ) : null}
            </div>

            <div className="rounded-xl border border-slate-200 bg-white p-4">
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 pb-2.5">
                <div>
                  <h3 className="text-sm font-bold text-slate-900">
                    Timestamped proof &amp; pre-roll playback preview
                  </h3>
                  <p className="text-xs text-slate-500">
                    Clicking a timestamp jumps back {preRollSec} seconds before{" "}
                    <code className="br-mono rounded bg-slate-100 px-1 text-[11px]">
                      start_sec
                    </code>{" "}
                    so you hear the lead-in context.
                  </p>
                </div>
                <span className="rounded-md border border-slate-200 bg-slate-50 px-2 py-0.5 text-[11px] font-semibold text-slate-600">
                  Interactive preview
                </span>
              </div>

              <ul className="mt-3 space-y-2">
                {DEMO_AUDIO_SEGMENTS.map((seg) => {
                  const seekTarget = Math.max(0, seg.startSec - preRollSec);
                  const isActive = lastSeek?.segmentId === seg.id;
                  return (
                    <li
                      key={seg.id}
                      className={`rounded-lg border p-3 transition ${
                        seg.status === "confirmed"
                          ? "border-emerald-700/60 bg-emerald-50/50"
                          : "border-dashed border-amber-700/60 bg-amber-50/50"
                      } ${isActive ? "ring-2 ring-slate-900/15" : ""}`}
                    >
                      <div className="flex flex-wrap items-start justify-between gap-2">
                        <div className="flex flex-wrap items-center gap-2">
                          <button
                            type="button"
                            onClick={() => handlePreRollJump(seg)}
                            className="br-mono inline-flex items-center gap-1 rounded-md border border-slate-800 bg-slate-900 px-2 py-0.5 text-[11px] font-semibold text-white transition hover:bg-slate-700"
                          >
                            <PlayIcon className="h-2.5 w-2.5" />
                            <span>{formatTime(seekTarget)}</span>
                          </button>
                          <span className="br-mono text-[11px] text-slate-500">
                            Quote: [{formatTime(seg.startSec)} – {formatTime(seg.endSec)}]
                          </span>
                        </div>
                        <span
                          className={`rounded-md px-2 py-0.5 text-[11px] font-semibold ${
                            seg.status === "confirmed"
                              ? "border border-emerald-700 bg-emerald-100 text-emerald-950"
                              : "border border-dashed border-amber-700 bg-amber-100 text-amber-950"
                          }`}
                        >
                          {seg.status === "confirmed" ? "✓ Confirmed" : "? Unclear"}
                        </span>
                      </div>
                      <p className="mt-1.5 text-sm font-medium text-slate-900">
                        “{seg.text}”
                      </p>
                      <p className="mt-1 text-xs text-slate-600">{seg.note}</p>
                    </li>
                  );
                })}
              </ul>

              {lastSeek ? (
                <p
                  role="status"
                  className="mt-3 rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-xs text-slate-700"
                >
                  Pre-roll seek calculated: jumped from{" "}
                  <strong className="br-mono">{formatTime(lastSeek.originalSec)}</strong>{" "}
                  back to{" "}
                  <strong className="br-mono">{formatTime(lastSeek.seekSec)}</strong>{" "}
                  ({preRollSec}s lead-in){audioUrl ? " — playing in audio player above." : " — upload a recording with consent to hear live playback."}
                </p>
              ) : null}
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={onLoadSampleA}
                className="br-btn-secondary px-3.5 py-2 text-sm"
              >
                Try sample A
              </button>
              <button
                type="button"
                onClick={onLoadSampleB}
                className="br-btn-secondary px-3.5 py-2 text-sm"
              >
                Try sample B
              </button>
            </div>
          </div>
        )}
      </div>
    </section>
  );
}
