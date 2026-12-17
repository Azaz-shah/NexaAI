import { Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { InjectDrizzle } from '@nestjs/drizzle';
import { count, eq, sql } from 'drizzle-orm';
import type { NodePgDatabase } from 'drizzle-orm/node-postgres';
import { chunks, documents } from '../db/schema.js';
import { EmbeddingsService } from './embeddings.service.js';

const DEFAULT_TOP_K = 5;
const DEFAULT_MIN_SCORE = 0.3;

/** One chunk returned by a similarity search. */
export interface RetrievedChunk {
  documentId: string;
  filename: string;
  chunkIndex: number;
  content: string;
  /** Cosine similarity in [-1, 1]; higher means closer to the query. */
  score: number;
}

/**
 * The lookup half of RAG: embed the user's question and return the most
 * similar document chunks from Postgres (pgvector cosine distance).
 */
@Injectable()
export class RetrievalService {
  private readonly logger = new Logger(RetrievalService.name);

  constructor(
    @InjectDrizzle() private readonly db: NodePgDatabase,
    private readonly embeddings: EmbeddingsService,
    private readonly config: ConfigService,
  ) {}

  async retrieve(query: string): Promise<RetrievedChunk[]> {
    const topK = this.config.get<number>('RAG_TOP_K') ?? DEFAULT_TOP_K;
    const minScore =
      this.config.get<number>('RAG_MIN_SCORE') ?? DEFAULT_MIN_SCORE;

    // Skip the embedding API call entirely when nothing has been indexed.
    const [{ total }] = await this.db
      .select({ total: count() })
      .from(documents);
    if (Number(total) === 0) {
      return [];
    }

    const vector = await this.embeddings.embedQuery(query);
    const distance = sql<number>`(${chunks.embedding} <=> ${JSON.stringify(vector)})`;

    const rows = await this.db
      .select({
        documentId: chunks.documentId,
        filename: documents.filename,
        chunkIndex: chunks.chunkIndex,
        content: chunks.content,
        distance,
      })
      .from(chunks)
      .innerJoin(documents, eq(chunks.documentId, documents.id))
      .orderBy(distance)
      .limit(topK);

    const results = rows
      .map((row) => ({
        documentId: row.documentId,
        filename: row.filename,
        chunkIndex: row.chunkIndex,
        content: row.content,
        score: round(1 - Number(row.distance)),
      }))
      .filter((row) => row.score >= minScore);

    if (results.length === 0) {
      this.logger.debug(
        `No chunks scored at or above RAG_MIN_SCORE (${minScore})`,
      );
    }
    return results;
  }
}

function round(score: number): number {
  return Math.round(score * 1000) / 1000;
}
