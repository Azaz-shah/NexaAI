import { z } from 'zod';

export const chatRequestSchema = z.object({
  prompt: z
    .string()
    .trim()
    .min(1, 'prompt must not be empty')
    .max(8000, 'prompt must be 8000 characters or fewer'),
});

export type ChatRequest = z.infer<typeof chatRequestSchema>;

/** A document chunk that backed the answer, for citation in the UI. */
export interface ChatSource {
  documentId: string;
  filename: string;
  /** Zero-based position of the chunk inside its document. */
  chunkIndex: number;
  /** Leading characters of the chunk, for previewing the source. */
  snippet: string;
  /** Cosine similarity to the prompt, in [-1, 1]. */
  score: number;
}

export interface ChatResponse {
  reply: string;
  /** Empty when nothing relevant was indexed for this prompt. */
  sources: ChatSource[];
}
