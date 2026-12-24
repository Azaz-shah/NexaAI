"use client";

import { useEffect, useRef, useState } from "react";
import type { ComponentProps, FormEvent, KeyboardEvent } from "react";
import ReactMarkdown from "react-markdown";
import remarkGfm from "remark-gfm";
import type { Components } from "react-markdown";
import Documents from "./documents";
import {
  apiFetch,
  streamAgentChat,
  type AgentActivity,
  type Source,
} from "../lib/api";

type Role = "user" | "assistant";

/** Which backend path a message takes. */
type Mode = "chat" | "agent";

interface Message {
  id: string;
  role: Role;
  content: string;
  /** Document chunks that backed this answer, if any. */
  sources?: Source[];
  /** Agent activity trail, kept for display after the run finishes. */
  activity?: AgentActivity[];
}

const SUGGESTIONS = [
  "Explain async/await in JavaScript with an example",
  "Write a React hook that debounces a value",
  "What is the difference between SQL and NoSQL?",
];

const markdownComponents: Components = {
  p: ({ children }) => (
    <p className="mb-3 leading-7 last:mb-0">{children}</p>
  ),
  h1: ({ children }) => (
    <h1 className="mt-5 mb-3 text-xl font-semibold first:mt-0">{children}</h1>
  ),
  h2: ({ children }) => (
    <h2 className="mt-5 mb-2 text-lg font-semibold first:mt-0">{children}</h2>
  ),
  h3: ({ children }) => (
    <h3 className="mt-4 mb-2 text-base font-semibold first:mt-0">{children}</h3>
  ),
  ul: ({ children }) => (
    <ul className="mb-3 list-disc space-y-1.5 pl-5 last:mb-0">{children}</ul>
  ),
  ol: ({ children }) => (
    <ol className="mb-3 list-decimal space-y-1.5 pl-5 last:mb-0">{children}</ol>
  ),
  li: ({ children }) => <li className="leading-7">{children}</li>,
  strong: ({ children }) => (
    <strong className="font-semibold text-zinc-950 dark:text-zinc-50">
      {children}
    </strong>
  ),
  a: ({ children, href }) => (
    <a
      href={href}
      target="_blank"
      rel="noopener noreferrer"
      className="font-medium text-indigo-600 underline underline-offset-2 hover:text-indigo-500 dark:text-indigo-400"
    >
      {children}
    </a>
  ),
  blockquote: ({ children }) => (
    <blockquote className="mb-3 border-l-2 border-indigo-500/50 pl-4 text-zinc-600 last:mb-0 dark:text-zinc-400">
      {children}
    </blockquote>
  ),
  hr: () => <hr className="my-5 border-zinc-200 dark:border-zinc-800" />,
  pre: ({ children }) => (
    <pre className="mb-3 overflow-x-auto rounded-xl border border-zinc-200 bg-zinc-50 p-4 text-[0.85rem] leading-6 last:mb-0 dark:border-zinc-800 dark:bg-zinc-950">
      {children}
    </pre>
  ),
  code: ({
    className,
    children,
  }: ComponentProps<"code"> & { className?: string }) => {
    const isBlock = /language-/.test(className ?? "");
    if (isBlock) {
      return <code className={className}>{children}</code>;
    }
    return (
      <code className="rounded-md bg-zinc-200/70 px-1.5 py-0.5 font-mono text-[0.85em] dark:bg-zinc-700/60">
        {children}
      </code>
    );
  },
  table: ({ children }) => (
    <div className="mb-3 overflow-x-auto last:mb-0">
      <table className="w-full border-collapse text-sm">{children}</table>
    </div>
  ),
  thead: ({ children }) => (
    <thead className="border-b border-zinc-200 dark:border-zinc-700">
      {children}
    </thead>
  ),
  th: ({ children }) => (
    <th className="px-3 py-2 text-left font-semibold">{children}</th>
  ),
  td: ({ children }) => (
    <td className="border-t border-zinc-200 px-3 py-2 dark:border-zinc-800">
      {children}
    </td>
  ),
};

function BrandMark({ className = "" }: { className?: string }) {
  return (
    <div
      className={`grid place-items-center rounded-xl bg-gradient-to-br from-indigo-500 via-violet-500 to-fuchsia-500 text-white shadow-lg shadow-indigo-500/25 ${className}`}
    >
      <svg
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        strokeWidth="2"
        strokeLinecap="round"
        strokeLinejoin="round"
        className="h-5 w-5"
        aria-hidden="true"
      >
        <path d="M12 3v3M12 18v3M3 12h3M18 12h3M5.6 5.6l2.1 2.1M16.3 16.3l2.1 2.1M18.4 5.6l-2.1 2.1M7.7 16.3l-2.1 2.1" />
      </svg>
    </div>
  );
}

function TypingDots() {
  return (
    <div className="flex items-center gap-1.5 py-1" aria-label="Assistant is typing">
      {[0, 1, 2].map((i) => (
        <span
          key={i}
          className="h-2 w-2 animate-bounce rounded-full bg-indigo-400"
          style={{ animationDelay: `${i * 0.15}s` }}
        />
      ))}
    </div>
  );
}

/** One chip per document; the best-scoring chunk represents each document. */
function uniqueSources(sources: Source[]): Source[] {
  const byDocument = new Map<string, Source>();
  for (const source of sources) {
    if (!byDocument.has(source.documentId)) {
      byDocument.set(source.documentId, source);
    }
  }
  return [...byDocument.values()];
}

function Sources({
  messageId,
  sources,
  expandedKey,
  onToggle,
}: {
  messageId: string;
  sources: Source[];
  expandedKey: string | null;
  onToggle: (key: string | null) => void;
}) {
  const expanded = sources.find(
    (source) => `${messageId}:${source.documentId}` === expandedKey,
  );

  return (
    <div className="mt-3 border-t border-zinc-200 pt-2.5 dark:border-zinc-800">
      <p className="mb-2 text-[11px] font-semibold uppercase tracking-wide text-zinc-400 dark:text-zinc-500">
        Sources
      </p>
      <div className="flex flex-wrap gap-1.5">
        {uniqueSources(sources).map((source) => {
          const key = `${messageId}:${source.documentId}`;
          const isExpanded = expandedKey === key;
          return (
            <button
              key={key}
              type="button"
              aria-expanded={isExpanded}
              onClick={() => onToggle(isExpanded ? null : key)}
              className={`flex max-w-full items-center gap-1.5 rounded-lg border px-2 py-1 text-[11px] font-medium transition ${
                isExpanded
                  ? "border-indigo-400 bg-indigo-50 text-indigo-700 dark:border-indigo-500/60 dark:bg-indigo-500/15 dark:text-indigo-300"
                  : "border-zinc-200 text-zinc-600 hover:border-indigo-300 hover:text-indigo-600 dark:border-zinc-700 dark:text-zinc-400 dark:hover:border-indigo-500/50 dark:hover:text-indigo-300"
              }`}
            >
              <svg
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="2"
                strokeLinecap="round"
                strokeLinejoin="round"
                className="h-3 w-3 shrink-0"
                aria-hidden="true"
              >
                <path d="M4 5a2 2 0 0 1 2-2h7l5 5v11a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V5Z" />
                <path d="M13 3v5h5" />
              </svg>
              <span className="truncate">{source.filename}</span>
              <span className="shrink-0 text-[10px] opacity-70">
                {Math.round(source.score * 100)}%
              </span>
            </button>
          );
        })}
      </div>
      {expanded && (
        <div className="mt-2 rounded-xl border border-zinc-200 bg-zinc-50 p-3 text-xs leading-5 text-zinc-600 dark:border-zinc-800 dark:bg-zinc-950/60 dark:text-zinc-400">
          <p className="mb-1 font-medium text-zinc-500 dark:text-zinc-500">
            {expanded.filename} · part {expanded.chunkIndex + 1} ·{" "}
            {Math.round(expanded.score * 100)}% match
          </p>
          <p className="whitespace-pre-wrap">{expanded.snippet}</p>
        </div>
      )}
    </div>
  );
}

/** Collapsed record of which tools ran while producing an answer. */
function ActivityTrail({ activity }: { activity: AgentActivity[] }) {
  const succeeded = activity.filter((entry) => entry.status === "ok").length;

  return (
    <details className="mt-3 border-t border-zinc-200 pt-2.5 dark:border-zinc-800">
      <summary className="cursor-pointer text-[11px] font-semibold uppercase tracking-wide text-zinc-400 transition hover:text-zinc-600 dark:text-zinc-500 dark:hover:text-zinc-300">
        Agent activity · {succeeded}/{activity.length} tools
      </summary>
      <div className="mt-2 flex flex-wrap gap-1.5">
        {activity.map((entry, index) => (
          <span
            key={`${entry.tool}-${index}`}
            className={`inline-flex items-center gap-1.5 rounded-lg border px-2 py-1 text-[11px] font-medium ${
              entry.status === "ok"
                ? "border-emerald-200 bg-emerald-50 text-emerald-700 dark:border-emerald-500/40 dark:bg-emerald-500/15 dark:text-emerald-300"
                : "border-red-200 bg-red-50 text-red-700 dark:border-red-900/60 dark:bg-red-950/40 dark:text-red-300"
            }`}
          >
            {entry.status === "ok" ? (
              <svg
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="3"
                strokeLinecap="round"
                strokeLinejoin="round"
                className="h-2.5 w-2.5"
                aria-hidden="true"
              >
                <path d="M20 6 9 17l-5-5" />
              </svg>
            ) : (
              <svg
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="3"
                strokeLinecap="round"
                className="h-2.5 w-2.5"
                aria-hidden="true"
              >
                <path d="M18 6 6 18M6 6l12 12" />
              </svg>
            )}
            {entry.label}
            {typeof entry.durationMs === "number" && (
              <span className="opacity-70">{entry.durationMs}ms</span>
            )}
          </span>
        ))}
      </div>
    </details>
  );
}

export default function Chat() {
  const [messages, setMessages] = useState<Message[]>([]);
  const [input, setInput] = useState("");
  const [isSending, setIsSending] = useState(false);
  const [isLibraryOpen, setIsLibraryOpen] = useState(false);
  const [expandedSource, setExpandedSource] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [mode, setMode] = useState<Mode>("chat");
  const [agentSteps, setAgentSteps] = useState<string[]>([]);
  const [agentActivity, setAgentActivity] = useState<AgentActivity[]>([]);
  const bottomRef = useRef<HTMLDivElement>(null);
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  // Short-term agent memory key; regenerated on "New chat". Left empty
  // during prerender — generated lazily on first send (event handler only).
  const conversationIdRef = useRef<string>("");

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: "smooth", block: "end" });
  }, [messages, isSending, agentSteps, agentActivity]);

  useEffect(() => {
    const textarea = textareaRef.current;
    if (!textarea) return;
    textarea.style.height = "auto";
    textarea.style.height = `${Math.min(textarea.scrollHeight, 192)}px`;
  }, [input]);

  async function sendPrompt(rawPrompt: string) {
    const prompt = rawPrompt.trim();
    if (!prompt || isSending) return;

    setError(null);
    setInput("");
    setMessages((current) => [
      ...current,
      { id: crypto.randomUUID(), role: "user", content: prompt },
    ]);
    setIsSending(true);

    try {
      if (mode === "agent") {
        await runAgent(prompt);
      } else {
        await runNormalChat(prompt);
      }
    } catch (sendError) {
      setError(
        sendError instanceof Error
          ? sendError.message
          : "Could not reach the chat server.",
      );
    } finally {
      setIsSending(false);
      setAgentSteps([]);
      setAgentActivity([]);
      textareaRef.current?.focus();
    }
  }

  /** Normal Chat Mode: unchanged single request/response path. */
  async function runNormalChat(prompt: string) {
    const payload = await apiFetch<{ reply: string; sources?: Source[] }>(
      "/chat",
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ prompt }),
      },
    );

    if (!payload.reply) {
      throw new Error("The server returned an empty reply.");
    }

    setMessages((current) => [
      ...current,
      {
        id: crypto.randomUUID(),
        role: "assistant",
        content: payload.reply,
        sources: payload.sources ?? [],
      },
    ]);
  }

  /**
   * AI Agent Mode: streams SSE activity (steps + tool status), then the
   * final answer. The activity trail is attached to the message so it
   * stays visible after the run.
   */
  async function runAgent(prompt: string) {
    // Generate on first use inside the event path (never during prerender).
    conversationIdRef.current ||= crypto.randomUUID();
    const steps: string[] = [];
    const activity: AgentActivity[] = [];

    await streamAgentChat(
      { prompt, conversationId: conversationIdRef.current },
      {
        onStep: ({ message }) => {
          steps.push(message);
          setAgentSteps([...steps]);
        },
        onToolStart: (entry) => {
          activity.push(entry);
          setAgentActivity([...activity]);
        },
        onToolEnd: ({ tool, ok, durationMs }) => {
          // Update the most recent running entry for this tool.
          for (let i = activity.length - 1; i >= 0; i--) {
            if (activity[i].tool === tool && activity[i].status === "running") {
              activity[i] = {
                ...activity[i],
                status: ok ? "ok" : "failed",
                durationMs,
              };
              break;
            }
          }
          setAgentActivity([...activity]);
        },
        onDone: ({ reply, sources }) => {
          setMessages((current) => [
            ...current,
            {
              id: crypto.randomUUID(),
              role: "assistant",
              content: reply,
              sources: sources ?? [],
              activity: [...activity],
            },
          ]);
        },
        onError: (message) => {
          throw new Error(message);
        },
      },
    );
  }

  function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    void sendPrompt(input);
  }

  function handleKeyDown(event: KeyboardEvent<HTMLTextAreaElement>) {
    if (event.key === "Enter" && !event.shiftKey && !event.nativeEvent.isComposing) {
      event.preventDefault();
      void sendPrompt(input);
    }
  }

  const isEmpty = messages.length === 0 && !isSending;

  return (
    <div className="flex h-dvh flex-col bg-zinc-50 text-zinc-900 dark:bg-zinc-950 dark:text-zinc-100">
      <header className="border-b border-zinc-200/80 bg-white/80 backdrop-blur dark:border-zinc-800/80 dark:bg-zinc-950/80">
        <div className="mx-auto flex w-full max-w-3xl items-center justify-between gap-4 px-4 py-3 sm:px-6">
          <div className="flex items-center gap-3">
            <BrandMark className="h-9 w-9" />
            <div>
              <h1 className="text-sm font-semibold tracking-tight">Nexa AI</h1>
              <p className="flex items-center gap-1.5 text-xs text-zinc-500 dark:text-zinc-400">
                <span className="h-1.5 w-1.5 rounded-full bg-emerald-500" />
                Powered by Gemini
              </p>
            </div>
          </div>
          <div className="flex items-center gap-2">
            <div
              role="radiogroup"
              aria-label="Chat mode"
              className="flex rounded-lg border border-zinc-200 p-0.5 dark:border-zinc-800"
            >
              {(
                [
                  ["chat", "Normal Chat"],
                  ["agent", "AI Agent"],
                ] as const
              ).map(([value, label]) => (
                <button
                  key={value}
                  type="button"
                  role="radio"
                  aria-checked={mode === value}
                  disabled={isSending}
                  onClick={() => setMode(value)}
                  className={`rounded-md px-2.5 py-1 text-[11px] font-medium transition disabled:cursor-not-allowed ${
                    mode === value
                      ? "bg-gradient-to-br from-indigo-500 to-violet-600 text-white shadow-sm"
                      : "text-zinc-500 hover:text-zinc-800 dark:text-zinc-400 dark:hover:text-zinc-100"
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>
            <button
              type="button"
              onClick={() => setIsLibraryOpen(true)}
              className="flex items-center gap-1.5 rounded-lg border border-zinc-200 px-3 py-1.5 text-xs font-medium text-zinc-600 transition hover:bg-zinc-100 hover:text-zinc-900 dark:border-zinc-800 dark:text-zinc-400 dark:hover:bg-zinc-900 dark:hover:text-zinc-100"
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
                <path d="M4 19.5A2.5 2.5 0 0 1 6.5 17H20" />
                <path d="M6.5 2H20v20H6.5A2.5 2.5 0 0 1 4 19.5v-15A2.5 2.5 0 0 1 6.5 2Z" />
              </svg>
              Library
            </button>
            {messages.length > 0 && (
              <button
                type="button"
                onClick={() => {
                  setMessages([]);
                  setError(null);
                  setInput("");
                  setExpandedSource(null);
                  setAgentSteps([]);
                  setAgentActivity([]);
                  // Fresh short-term memory for the new conversation.
                  conversationIdRef.current = crypto.randomUUID();
                  textareaRef.current?.focus();
                }}
                className="rounded-lg border border-zinc-200 px-3 py-1.5 text-xs font-medium text-zinc-600 transition hover:bg-zinc-100 hover:text-zinc-900 dark:border-zinc-800 dark:text-zinc-400 dark:hover:bg-zinc-900 dark:hover:text-zinc-100"
              >
                New chat
              </button>
            )}
          </div>
        </div>
      </header>

      <main className="flex-1 overflow-y-auto">
        <div className="mx-auto flex w-full max-w-3xl flex-col gap-6 px-4 py-6 sm:px-6">
          {isEmpty ? (
            <div className="flex flex-col items-center justify-center gap-6 py-16 text-center sm:py-24">
              <BrandMark className="h-14 w-14 rounded-2xl" />
              <div className="space-y-2">
                <h2 className="text-2xl font-semibold tracking-tight sm:text-3xl">
                  How can I help you today?
                </h2>
                <p className="mx-auto max-w-sm text-sm leading-6 text-zinc-500 dark:text-zinc-400">
                  Ask a question, paste some code, or pick one of the examples
                  below to get started.
                </p>
              </div>
              <div className="grid w-full gap-2 sm:grid-cols-3">
                {SUGGESTIONS.map((suggestion) => (
                  <button
                    key={suggestion}
                    type="button"
                    onClick={() => void sendPrompt(suggestion)}
                    className="rounded-xl border border-zinc-200 bg-white p-3 text-left text-xs leading-5 text-zinc-600 transition hover:-translate-y-0.5 hover:border-indigo-300 hover:text-zinc-900 hover:shadow-md dark:border-zinc-800 dark:bg-zinc-900 dark:text-zinc-400 dark:hover:border-indigo-500/50 dark:hover:text-zinc-100"
                  >
                    {suggestion}
                  </button>
                ))}
              </div>
            </div>
          ) : (
            messages.map((message) =>
              message.role === "user" ? (
                <div key={message.id} className="flex justify-end">
                  <div className="max-w-[85%] whitespace-pre-wrap rounded-2xl rounded-br-md bg-gradient-to-br from-indigo-500 to-violet-600 px-4 py-3 text-sm leading-6 text-white shadow-sm">
                    {message.content}
                  </div>
                </div>
              ) : (
                <div key={message.id} className="flex gap-3">
                  <BrandMark className="mt-0.5 h-8 w-8 shrink-0 rounded-lg" />
                  <div className="min-w-0 flex-1 rounded-2xl rounded-tl-md border border-zinc-200 bg-white px-4 py-3 text-sm shadow-sm dark:border-zinc-800 dark:bg-zinc-900">
                    <ReactMarkdown
                      remarkPlugins={[remarkGfm]}
                      components={markdownComponents}
                    >
                      {message.content}
                    </ReactMarkdown>
                    {message.activity && message.activity.length > 0 && (
                      <ActivityTrail activity={message.activity} />
                    )}
                    {message.sources && message.sources.length > 0 && (
                      <Sources
                        messageId={message.id}
                        sources={message.sources}
                        expandedKey={expandedSource}
                        onToggle={setExpandedSource}
                      />
                    )}
                  </div>
                </div>
              ),
            )
          )}

          {isSending && mode === "agent" && (
            <div className="flex gap-3" aria-live="polite">
              <BrandMark className="mt-0.5 h-8 w-8 shrink-0 rounded-lg" />
              <div className="min-w-0 flex-1 rounded-2xl rounded-tl-md border border-zinc-200 bg-white px-4 py-3 text-sm shadow-sm dark:border-zinc-800 dark:bg-zinc-900">
                <p className="mb-2 text-[11px] font-semibold uppercase tracking-wide text-zinc-400 dark:text-zinc-500">
                  Agent activity
                </p>
                <ul className="space-y-1.5">
                  {agentSteps.map((step, index) => (
                    <li
                      key={`${index}-${step}`}
                      className="flex items-center gap-2 text-xs leading-5 text-zinc-600 dark:text-zinc-400"
                    >
                      <span
                        className="h-1.5 w-1.5 shrink-0 rounded-full bg-indigo-400"
                        aria-hidden="true"
                      />
                      {step}
                    </li>
                  ))}
                </ul>
                {agentActivity.length > 0 && (
                  <div className="mt-2 flex flex-wrap gap-1.5">
                    {agentActivity.map((entry, index) => (
                      <span
                        key={`${entry.tool}-${index}`}
                        className={`inline-flex items-center gap-1.5 rounded-lg border px-2 py-1 text-[11px] font-medium ${
                          entry.status === "running"
                            ? "border-indigo-300 bg-indigo-50 text-indigo-600 dark:border-indigo-500/50 dark:bg-indigo-500/15 dark:text-indigo-300"
                            : entry.status === "ok"
                              ? "border-emerald-200 bg-emerald-50 text-emerald-700 dark:border-emerald-500/40 dark:bg-emerald-500/15 dark:text-emerald-300"
                              : "border-red-200 bg-red-50 text-red-700 dark:border-red-900/60 dark:bg-red-950/40 dark:text-red-300"
                        }`}
                      >
                        {entry.status === "running" ? (
                          <span
                            className="h-2.5 w-2.5 animate-spin rounded-full border-2 border-indigo-300 border-t-indigo-600"
                            aria-hidden="true"
                          />
                        ) : entry.status === "ok" ? (
                          <svg
                            viewBox="0 0 24 24"
                            fill="none"
                            stroke="currentColor"
                            strokeWidth="3"
                            strokeLinecap="round"
                            strokeLinejoin="round"
                            className="h-2.5 w-2.5"
                            aria-hidden="true"
                          >
                            <path d="M20 6 9 17l-5-5" />
                          </svg>
                        ) : (
                          <svg
                            viewBox="0 0 24 24"
                            fill="none"
                            stroke="currentColor"
                            strokeWidth="3"
                            strokeLinecap="round"
                            className="h-2.5 w-2.5"
                            aria-hidden="true"
                          >
                            <path d="M18 6 6 18M6 6l12 12" />
                          </svg>
                        )}
                        {entry.label}
                        {typeof entry.durationMs === "number" && (
                          <span className="opacity-70">
                            {entry.durationMs}ms
                          </span>
                        )}
                      </span>
                    ))}
                  </div>
                )}
              </div>
            </div>
          )}

          {isSending && mode === "chat" && (
            <div className="flex gap-3" aria-live="polite">
              <BrandMark className="mt-0.5 h-8 w-8 shrink-0 rounded-lg" />
              <div className="rounded-2xl rounded-tl-md border border-zinc-200 bg-white px-4 py-2 shadow-sm dark:border-zinc-800 dark:bg-zinc-900">
                <TypingDots />
              </div>
            </div>
          )}

          {error && (
            <div
              role="alert"
              className="flex items-start justify-between gap-3 rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700 dark:border-red-900/60 dark:bg-red-950/40 dark:text-red-300"
            >
              <p className="leading-6">{error}</p>
              <button
                type="button"
                onClick={() => setError(null)}
                className="shrink-0 text-xs font-medium underline underline-offset-2 hover:no-underline"
              >
                Dismiss
              </button>
            </div>
          )}

          <div ref={bottomRef} />
        </div>
      </main>

      <div className="border-t border-zinc-200/80 bg-white/80 backdrop-blur dark:border-zinc-800/80 dark:bg-zinc-950/80">
        <form
          onSubmit={handleSubmit}
          className="mx-auto w-full max-w-3xl px-4 pb-4 pt-3 sm:px-6"
        >
          <div className="flex items-end gap-2 rounded-2xl border border-zinc-300 bg-white p-2 shadow-sm transition focus-within:border-indigo-400 focus-within:ring-4 focus-within:ring-indigo-500/10 dark:border-zinc-700 dark:bg-zinc-900 dark:focus-within:border-indigo-500">
            <textarea
              ref={textareaRef}
              value={input}
              onChange={(event) => setInput(event.target.value)}
              onKeyDown={handleKeyDown}
              rows={1}
              maxLength={8000}
              autoFocus
              placeholder={
                mode === "agent"
                  ? "Give the agent a task…"
                  : "Message Nexa AI…"
              }
              aria-label="Message"
              className="max-h-48 flex-1 resize-none bg-transparent px-2 py-2 text-sm leading-6 outline-none placeholder:text-zinc-400 dark:placeholder:text-zinc-500"
            />
            <button
              type="submit"
              disabled={isSending || input.trim().length === 0}
              aria-label="Send message"
              className="grid h-10 w-10 shrink-0 place-items-center rounded-xl bg-gradient-to-br from-indigo-500 to-violet-600 text-white shadow-sm transition hover:brightness-110 disabled:cursor-not-allowed disabled:opacity-40"
            >
              <svg
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="2"
                strokeLinecap="round"
                strokeLinejoin="round"
                className="h-5 w-5"
                aria-hidden="true"
              >
                <path d="M12 19V5M5 12l7-7 7 7" />
              </svg>
            </button>
          </div>
          <p className="mt-2 text-center text-[11px] text-zinc-400 dark:text-zinc-500">
            Press <kbd className="font-sans font-medium">Enter</kbd> to send ·{" "}
            <kbd className="font-sans font-medium">Shift + Enter</kbd> for a new
            line
          </p>
        </form>
      </div>

      {isLibraryOpen && (
        <>
          <div
            className="fixed inset-0 z-40 bg-zinc-950/30 backdrop-blur-[1px]"
            onClick={() => setIsLibraryOpen(false)}
            aria-hidden="true"
          />
          <aside
            role="dialog"
            aria-label="Knowledge base"
            className="fixed inset-y-0 right-0 z-50 flex w-full max-w-sm flex-col border-l border-zinc-200 bg-white shadow-2xl dark:border-zinc-800 dark:bg-zinc-950"
          >
            <Documents onClose={() => setIsLibraryOpen(false)} />
          </aside>
        </>
      )}
    </div>
  );
}
