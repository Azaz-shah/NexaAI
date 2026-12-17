"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { apiFetch, type DocumentInfo } from "../lib/api";

const ACCEPTED_TYPES = ".pdf,.md,.markdown,.txt";

interface DocumentsProps {
  /** Closes the drawer when provided (rendered inside the chat layout). */
  onClose?: () => void;
}

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(0)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

function extensionOf(filename: string): string {
  const match = /\.([a-z0-9]+)$/i.exec(filename);
  return match ? match[1].toUpperCase() : "FILE";
}

export default function Documents({ onClose }: DocumentsProps) {
  const [documents, setDocuments] = useState<DocumentInfo[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [isUploading, setIsUploading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);

  const load = useCallback(async () => {
    try {
      setDocuments(await apiFetch<DocumentInfo[]>("/documents"));
      setError(null);
    } catch (loadError) {
      setError(
        loadError instanceof Error
          ? loadError.message
          : "Could not load documents.",
      );
    } finally {
      setIsLoading(false);
    }
  }, []);

  useEffect(() => {
    // Initial load only: later refreshes happen from event handlers, where
    // calling load() is fine (react-hooks/set-state-in-effect).
    let cancelled = false;
    (async () => {
      try {
        const data = await apiFetch<DocumentInfo[]>("/documents");
        if (!cancelled) {
          setDocuments(data);
          setError(null);
        }
      } catch (loadError) {
        if (!cancelled) {
          setError(
            loadError instanceof Error
              ? loadError.message
              : "Could not load documents.",
          );
        }
      } finally {
        if (!cancelled) {
          setIsLoading(false);
        }
      }
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  async function handleFiles(files: FileList | null) {
    if (!files || files.length === 0 || isUploading) return;

    setError(null);
    setIsUploading(true);
    try {
      // Sequential so each file's embedding batch is paced by the API.
      for (const file of Array.from(files)) {
        const form = new FormData();
        form.append("file", file);
        await apiFetch<DocumentInfo>("/documents", {
          method: "POST",
          body: form,
        });
      }
      await load();
    } catch (uploadError) {
      setError(
        uploadError instanceof Error
          ? uploadError.message
          : "Upload failed.",
      );
    } finally {
      setIsUploading(false);
      if (fileInputRef.current) {
        fileInputRef.current.value = "";
      }
    }
  }

  async function handleDelete(document: DocumentInfo) {
    setError(null);
    const previous = documents;
    setDocuments((current) => current.filter((item) => item.id !== document.id));
    try {
      await apiFetch<void>(`/documents/${document.id}`, { method: "DELETE" });
    } catch (deleteError) {
      setDocuments(previous);
      setError(
        deleteError instanceof Error
          ? deleteError.message
          : "Could not delete the document.",
      );
    }
  }

  return (
    <div className="flex h-full flex-col">
      <header className="flex items-center justify-between border-b border-zinc-200 px-4 py-3 dark:border-zinc-800">
        <div>
          <h2 className="text-sm font-semibold tracking-tight">
            Knowledge base
          </h2>
          <p className="text-xs text-zinc-500 dark:text-zinc-400">
            Documents your answers draw from
          </p>
        </div>
        {onClose && (
          <button
            type="button"
            onClick={onClose}
            aria-label="Close knowledge base"
            className="grid h-8 w-8 place-items-center rounded-lg text-zinc-500 transition hover:bg-zinc-100 hover:text-zinc-900 dark:text-zinc-400 dark:hover:bg-zinc-900 dark:hover:text-zinc-100"
          >
            <svg
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="2"
              strokeLinecap="round"
              className="h-4 w-4"
              aria-hidden="true"
            >
              <path d="M18 6 6 18M6 6l12 12" />
            </svg>
          </button>
        )}
      </header>

      <div className="border-b border-zinc-200 px-4 py-3 dark:border-zinc-800">
        <input
          ref={fileInputRef}
          type="file"
          accept={ACCEPTED_TYPES}
          multiple
          className="hidden"
          onChange={(event) => void handleFiles(event.target.files)}
        />
        <button
          type="button"
          disabled={isUploading}
          onClick={() => fileInputRef.current?.click()}
          className="flex w-full items-center justify-center gap-2 rounded-xl bg-gradient-to-br from-indigo-500 to-violet-600 px-3 py-2.5 text-sm font-medium text-white shadow-sm transition hover:brightness-110 disabled:cursor-not-allowed disabled:opacity-60"
        >
          {isUploading ? (
            <>
              <span className="h-3.5 w-3.5 animate-spin rounded-full border-2 border-white/40 border-t-white" />
              Indexing…
            </>
          ) : (
            <>
              <svg
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="2"
                strokeLinecap="round"
                strokeLinejoin="round"
                className="h-4 w-4"
                aria-hidden="true"
              >
                <path d="M12 16V4M7 9l5-5 5 5M4 20h16" />
              </svg>
              Upload PDF, Markdown or text
            </>
          )}
        </button>
        <p className="mt-2 text-center text-[11px] leading-4 text-zinc-400 dark:text-zinc-500">
          Files are parsed, split into chunks and embedded with Gemini.
        </p>
      </div>

      {error && (
        <div
          role="alert"
          className="mx-4 mt-3 rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs leading-5 text-red-700 dark:border-red-900/60 dark:bg-red-950/40 dark:text-red-300"
        >
          {error}
        </div>
      )}

      <div className="flex-1 overflow-y-auto px-3 py-3">
        {isLoading ? (
          <p className="px-1 py-6 text-center text-sm text-zinc-500 dark:text-zinc-400">
            Loading documents…
          </p>
        ) : documents.length === 0 ? (
          <div className="flex flex-col items-center gap-2 px-4 py-10 text-center">
            <svg
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="1.5"
              strokeLinecap="round"
              strokeLinejoin="round"
              className="h-8 w-8 text-zinc-300 dark:text-zinc-600"
              aria-hidden="true"
            >
              <path d="M4 5a2 2 0 0 1 2-2h7l5 5v11a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V5Z" />
              <path d="M13 3v5h5" />
            </svg>
            <p className="text-sm font-medium text-zinc-600 dark:text-zinc-400">
              No documents yet
            </p>
            <p className="text-xs leading-5 text-zinc-400 dark:text-zinc-500">
              Upload a file and the assistant will cite it in its answers.
            </p>
          </div>
        ) : (
          <ul className="space-y-2">
            {documents.map((document) => (
              <li
                key={document.id}
                className="group flex items-start gap-3 rounded-xl border border-zinc-200 bg-white p-3 transition hover:border-indigo-300 dark:border-zinc-800 dark:bg-zinc-900 dark:hover:border-indigo-500/50"
              >
                <span className="mt-0.5 rounded-md bg-indigo-50 px-1.5 py-0.5 text-[10px] font-semibold tracking-wide text-indigo-600 dark:bg-indigo-500/15 dark:text-indigo-400">
                  {extensionOf(document.filename)}
                </span>
                <div className="min-w-0 flex-1">
                  <p
                    className="truncate text-sm font-medium text-zinc-800 dark:text-zinc-200"
                    title={document.filename}
                  >
                    {document.filename}
                  </p>
                  <p className="mt-0.5 text-xs text-zinc-500 dark:text-zinc-400">
                    {document.chunkCount}{" "}
                    {document.chunkCount === 1 ? "chunk" : "chunks"} ·{" "}
                    {formatBytes(document.sizeBytes)} ·{" "}
                    {new Date(document.createdAt).toLocaleDateString(undefined, {
                      month: "short",
                      day: "numeric",
                      year: "numeric",
                    })}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => void handleDelete(document)}
                  aria-label={`Delete ${document.filename}`}
                  className="grid h-7 w-7 shrink-0 place-items-center rounded-lg text-zinc-400 opacity-0 transition hover:bg-red-50 hover:text-red-600 group-hover:opacity-100 focus-visible:opacity-100 dark:hover:bg-red-950/40"
                >
                  <svg
                    viewBox="0 0 24 24"
                    fill="none"
                    stroke="currentColor"
                    strokeWidth="2"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    className="h-3.5 w-3.5"
                    aria-hidden="true"
                  >
                    <path d="M4 7h16M10 11v6M14 11v6M6 7l1 13a1 1 0 0 0 1 1h8a1 1 0 0 0 1-1l1-13M9 7V4a1 1 0 0 1 1-1h4a1 1 0 0 1 1 1v3" />
                  </svg>
                </button>
              </li>
            ))}
          </ul>
        )}
      </div>
    </div>
  );
}
