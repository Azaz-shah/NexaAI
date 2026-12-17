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
