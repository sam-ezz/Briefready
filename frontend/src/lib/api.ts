import type { AnalysisMode, Message, ProjectState } from "../types/state";

export interface HealthInfo {
  status: string;
  tier: "free" | "paid";
  model: string;
}

export type ExtractResult =
  | { supported: true; state: ProjectState }
  | { supported: false; message: string };

export interface ApplyReplyResult {
  state: ProjectState;
  changes: number;
}

const API_BASE = (import.meta.env.VITE_API_URL as string | undefined) ?? "";

export async function checkHealth(): Promise<HealthInfo | null> {
  try {
    const res = await fetch(`${API_BASE}/api/health`, { method: "GET" });
    if (!res.ok) return null;
    const data = (await res.json()) as HealthInfo;
    return {
      status: data.status,
      tier: data.tier === "paid" ? "paid" : "free",
      model: data.model,
    };
  } catch {
    return null;
  }
}

export async function extractMessages(
  messages: Message[],
  mode: AnalysisMode = "detailed",
): Promise<ExtractResult> {
  const res = await fetch(`${API_BASE}/api/extract`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ messages, mode }),
  });

  const payload = (await res.json().catch(() => null)) as
    | { supported?: boolean; state?: ProjectState; message?: string; error?: { message?: string } }
    | null;

  if (!res.ok) {
    const msg =
      payload?.error?.message ??
      "Could not analyse this request. Please try again.";
    throw new Error(msg);
  }

  if (!payload || typeof payload.supported !== "boolean") {
    throw new Error("Received an unexpected response from the server.");
  }

  if (!payload.supported) {
    return {
      supported: false,
      message: payload.message ?? "BriefReady only handles web and app requests",
    };
  }

  if (!payload.state) {
    throw new Error("The server did not return project state.");
  }

  return { supported: true, state: payload.state };
}

export async function applyClientReply(
  state: ProjectState,
  reply: Message,
): Promise<ApplyReplyResult> {
  const res = await fetch(`${API_BASE}/api/apply-reply`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ state, reply }),
  });

  const payload = (await res.json().catch(() => null)) as
    | { state?: ProjectState; changes?: number; error?: { message?: string } }
    | null;

  if (!res.ok) {
    const msg =
      payload?.error?.message ??
      "Could not analyse this follow-up reply. Please try again.";
    throw new Error(msg);
  }

  if (!payload?.state) {
    throw new Error("The server did not return updated project state.");
  }

  return {
    state: payload.state,
    changes: typeof payload.changes === "number" ? payload.changes : 0,
  };
}
