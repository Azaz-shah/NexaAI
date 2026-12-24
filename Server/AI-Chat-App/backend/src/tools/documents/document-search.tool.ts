import { Injectable } from '@nestjs/common';
import { z } from 'zod';
import {
  RetrievalService,
  type RetrievedChunk,
} from '../../rag/retrieval.service.js';
import type { AgentTool, ToolResult, ToolSource } from '../interfaces/tool.js';

export const documentSearchSchema = z.object({
  query: z
    .string()
    .trim()
    .min(1, 'query must not be empty')
    .max(2000, 'query must be 2000 characters or fewer')
    .describe('Natural-language search over the uploaded documents.'),
});

export type DocumentSearchArgs = z.output<typeof documentSearchSchema>;

/** Characters of each chunk returned to the model, to bound token use. */
const SNIPPET_LENGTH = 1000;

/**
 * Document search backed by the EXISTING RAG pipeline: this tool is a thin
 * wrapper over `RetrievalService.retrieve()` (exported by RagModule) — no
 * second retrieval implementation exists or was created.
 */
@Injectable()
export class DocumentSearchTool
  implements AgentTool<typeof documentSearchSchema>
{
  readonly name = 'search_documents';
  readonly description =
    'Search the user\'s uploaded documents (knowledge base) for passages ' +
    'relevant to a query. Returns matching excerpts with filename, part ' +
    'number and a relevance score in [0,1]. Returns an empty result list ' +
    'when nothing relevant is indexed. Always cite the filename when using ' +
    'a passage in your answer.';
  readonly schema = documentSearchSchema;
  readonly approval = 'auto' as const;

  constructor(private readonly retrieval: RetrievalService) {}

  async execute({ query }: DocumentSearchArgs): Promise<ToolResult> {
    const chunks = await this.retrieval.retrieve(query);

    const results = chunks.map((chunk) => ({
      filename: chunk.filename,
      chunkIndex: chunk.chunkIndex,
      score: chunk.score,
      // Untrusted document text: truncated and re-delivered inside the
      // function response, never as instructions (see agent system prompt).
      text: truncate(chunk.content, SNIPPET_LENGTH),
    }));

    return {
      output: {
        query,
        count: results.length,
        results,
        note:
          results.length === 0
            ? 'No relevant passages found in the knowledge base.'
            : undefined,
      },
      sources: chunks.map(toToolSource),
    };
  }
}

function truncate(text: string, max: number): string {
  return text.length > max ? `${text.slice(0, max).trimEnd()}…` : text;
}

function toToolSource(chunk: RetrievedChunk): ToolSource {
  return {
    documentId: chunk.documentId,
    filename: chunk.filename,
    chunkIndex: chunk.chunkIndex,
    snippet: truncate(chunk.content, 240),
    score: chunk.score,
  };
}
