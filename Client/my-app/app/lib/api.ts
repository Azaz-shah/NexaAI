export const API_URL =
  process.env.NEXT_PUBLIC_CHAT_API_URL ?? "http://localhost:3001";

/** A document chunk that backed an answer (mirrors the backend's ChatSource). */
export interface Source {
  documentId: string;
  filename: string;
  chunkIndex: number;
  snippet: string;
  score: number;
}

/** Metadata for one indexed document (mirrors the backend's DocumentSummary). */
export interface DocumentInfo {
  id: string;
  filename: string;
  mimeType: string;
  sizeBytes: number;
  chunkCount: number;
  createdAt: string;
}

/** Calls the NestJS backend and throws the server's error message on failure. */
export async function apiFetch<T>(
  path: string,
  init?: RequestInit,
): Promise<T> {
  const response = await fetch(`${API_URL}${path}`, init);

  const payload = (await response.json().catch(() => null)) as
    | T
    | { message?: string | string[] }
    | null;

  if (!response.ok) {
    const body = payload as { message?: string | string[] } | null;
    const detail = Array.isArray(body?.message)
      ? body.message.join(" ")
      : body?.message;
    throw new Error(detail || `Request failed (${response.status})`);
  }

  return payload as T;
}

// ---------------------------------------------------------------------------
// Agent mode (POST /agents/chat — Server-Sent Events)
// ---------------------------------------------------------------------------

/** A tool invocation shown in the agent activity feed. */
export interface AgentActivity {
  tool: string;
  label: string;
  status: "running" | "ok" | "failed";
  durationMs?: number;
}

/** Progress message shown above the activity feed. */
export interface AgentStep {
  message: string;
}

export type AgentEvent =
  | { type: "step"; message: string }
  | { type: "tool_start"; tool: string; label: string }
  | { type: "tool_end"; tool: string; ok: boolean; durationMs: number }
  | { type: "approval_required"; tool: string; label: string; message: string }
  | { type: "done"; reply: string; sources?: Source[]; iterations?: number }
  | { type: "error"; message: string };

export interface AgentStreamHandlers {
  onStep: (step: AgentStep) => void;
  onToolStart: (activity: AgentActivity) => void;
  onToolEnd: (result: {
    tool: string;
    ok: boolean;
    durationMs: number;
  }) => void;
  onDone: (event: Extract<AgentEvent, { type: "done" }>) => void;
  onError: (message: string) => void;
}

/**
 * Streams one agent run. Reads `data:` frames off the fetch body and
 * dispatches them to the handlers; resolves when the server closes the
 * stream (always after a terminal `done` or `error` frame).
 */
export async function streamAgentChat(
  body: { prompt: string; conversationId?: string },
  handlers: AgentStreamHandlers,
): Promise<void> {
  let response: Response;
  try {
    response = await fetch(`${API_URL}/agents/chat`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    });
  } catch {
    throw new Error("Could not reach the chat server.");
  }

  if (!response.ok) {
    const payload = (await response.json().catch(() => null)) as {
      message?: string | string[];
    } | null;
    const detail = Array.isArray(payload?.message)
      ? payload.message.join(" ")
      : payload?.message;
    throw new Error(detail || `Request failed (${response.status})`);
  }
  if (!response.body) {
    throw new Error("The server returned no stream.");
  }

  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let buffer = "";

  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    buffer += decoder.decode(value, { stream: true });

    // SSE frames are separated by a blank line.
    const frames = buffer.split("\n\n");
    buffer = frames.pop() ?? "";

    for (const frame of frames) {
      const dataLine = frame
        .split("\n")
        .find((line) => line.startsWith("data:"));
      if (!dataLine) continue;

      let event: AgentEvent;
      try {
        event = JSON.parse(dataLine.slice(5).trim()) as AgentEvent;
      } catch {
        continue; // ignore malformed frames, keep the stream alive
      }

      switch (event.type) {
        case "step":
          handlers.onStep({ message: event.message });
          break;
        case "tool_start":
          handlers.onToolStart({
            tool: event.tool,
            label: event.label,
            status: "running",
          });
          break;
        case "tool_end":
          handlers.onToolEnd({
            tool: event.tool,
            ok: event.ok,
            durationMs: event.durationMs,
          });
          break;
        case "done":
          handlers.onDone(event);
          return;
        case "error":
          handlers.onError(event.message);
          return;
        case "approval_required":
          handlers.onError(event.message);
          return;
      }
    }
  }
}
