import type { z } from 'zod';

/**
 * Whether a tool may run on its own, or must stop for human approval first.
 * Every tool shipping today is `auto`; future write tools (email, delete,
 * payment) declare `required` and the loop halts before executing them.
 */
export type ApprovalPolicy = 'auto' | 'required';

/** A document citation the UI can surface next to the final answer. */
export interface ToolSource {
  documentId: string;
  filename: string;
  chunkIndex: number;
  /** Leading characters of the chunk, safe to render. */
  snippet: string;
  score: number;
}

/**
 * What a tool hands back to the agent loop.
 *
 * `output` becomes the `functionResponse.response.output` payload the model
 * reads; `error` (when set instead) becomes `functionResponse.response.error`
 * so the model can recover — e.g. explain division by zero rather than
 * retrying forever.
 */
export interface ToolResult {
  output: Record<string, unknown>;
  /** Optional citations for the frontend; never blocks execution. */
  sources?: ToolSource[];
}

/**
 * The contract every tool implements. Add a tool by creating one class that
 * satisfies this interface and registering it in `tools.module.ts` — the
 * agent loop, validation, timeouts and logging never change.
 */
export interface AgentTool<TSchema extends z.ZodType = z.ZodType> {
  /** Unique Gemini function name: [a-zA-Z0-9_.:-], max 128 chars. */
  readonly name: string;
  /** What the model needs to know to decide when to call this tool. */
  readonly description: string;
  /**
   * Strict Zod schema for the arguments. The model's arguments are parsed
   * with this schema before `execute` ever runs — never trust them raw.
   */
  readonly schema: TSchema;
  /** Approval policy (see above). Defaults to treating missing as `auto`. */
  readonly approval: ApprovalPolicy;
  /**
   * When false the tool is not registered for this run (e.g. its API key is
   * missing), so the model never sees the declaration. Static tools omit it.
   */
  readonly available?: boolean;
  execute(args: z.output<TSchema>): Promise<ToolResult>;
}
