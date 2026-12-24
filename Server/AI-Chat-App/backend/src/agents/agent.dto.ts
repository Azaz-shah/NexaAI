import { z } from 'zod';
import type { ToolSource } from '../tools/interfaces/tool.js';

/** Request body for POST /agents/chat. */
export const agentRequestSchema = z.object({
  prompt: z
    .string()
    .trim()
    .min(1, 'prompt must not be empty')
    .max(8000, 'prompt must be 8000 characters or fewer'),
  /**
   * Client-generated conversation id (short-term memory key). Omit for a
   * one-shot exchange with no history.
   */
  conversationId: z
    .string()
    .regex(
      /^[a-zA-Z0-9-]{8,64}$/,
      'conversationId must be 8-64 chars of [a-zA-Z0-9-]',
    )
    .optional(),
});

export type AgentRequest = z.infer<typeof agentRequestSchema>;

/**
 * Server-sent events streamed to the frontend while the agent runs.
 * `data: <json>\n\n` frames; the final frame is always `done` or `error`.
 */
export type AgentEvent =
  /** Human-readable progress line ("Selecting calculator tool…"). */
  | { type: 'step'; message: string }
  /** A tool invocation started. */
  | { type: 'tool_start'; tool: string; label: string }
  /** A tool invocation finished (ok or not). */
  | { type: 'tool_end'; tool: string; ok: boolean; durationMs: number }
  /** A `approval: 'required'` tool wants permission; run stopped. */
  | { type: 'approval_required'; tool: string; label: string; message: string }
  /** Terminal success: the model produced its final answer. */
  | {
      type: 'done';
      reply: string;
      sources: ToolSource[];
      iterations: number;
    }
  /** Terminal failure: safe, user-facing message (never a stack trace). */
  | { type: 'error'; message: string };
