import {
  BadGatewayException,
  HttpException,
  Injectable,
  Logger,
  ServiceUnavailableException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import {
  ApiError,
  type EmbedContentParameters,
  type EmbedContentResponse,
} from '@google/genai';
import { GeminiService } from '../gemini/gemini.service.js';
import { EMBEDDING_DIMENSIONS } from '../db/schema.js';

const DEFAULT_EMBEDDING_MODEL = 'gemini-embedding-001';

/** Contents per embedContent request; the API allows up to 100. */
const BATCH_SIZE = 50;
const MAX_ATTEMPTS = 3;

/**
 * Turns text into embedding vectors with the Gemini embeddings API.
 *
 * Documents are embedded with `RETRIEVAL_DOCUMENT` and queries with
 * `RETRIEVAL_QUERY`, which tunes the model for each side of the lookup.
 */
@Injectable()
export class EmbeddingsService {
  private readonly logger = new Logger(EmbeddingsService.name);

  constructor(
    private readonly gemini: GeminiService,
    private readonly config: ConfigService,
  ) {}

  /** The embedding model, from EMBEDDING_MODEL or the default. */
  get model(): string {
    return (
      this.config.get<string>('EMBEDDING_MODEL') ?? DEFAULT_EMBEDDING_MODEL
    );
  }

  /** Embeds a batch of document chunks, preserving input order. */
  embedDocuments(texts: string[], title?: string): Promise<number[][]> {
    return this.embedBatch(texts, 'RETRIEVAL_DOCUMENT', title);
  }

  /** Embeds a single retrieval query. */
  async embedQuery(text: string): Promise<number[]> {
    const [embedding] = await this.embedBatch([text], 'RETRIEVAL_QUERY');
    return embedding;
  }

  private async embedBatch(
    texts: string[],
    taskType: 'RETRIEVAL_DOCUMENT' | 'RETRIEVAL_QUERY',
    title?: string,
  ): Promise<number[][]> {
    const results: number[][] = [];

    for (let start = 0; start < texts.length; start += BATCH_SIZE) {
      const batch = texts.slice(start, start + BATCH_SIZE);
      const response = await this.requestWithRetry({
        model: this.model,
        contents: batch,
        config: {
          taskType,
          outputDimensionality: EMBEDDING_DIMENSIONS,
          ...(taskType === 'RETRIEVAL_DOCUMENT' && title ? { title } : {}),
        },
      });

      const embeddings = response.embeddings ?? [];
      if (embeddings.length !== batch.length) {
        throw new BadGatewayException(
          `The embedding model returned ${embeddings.length} vectors for ${batch.length} texts.`,
        );
      }

      for (const embedding of embeddings) {
        const values = embedding.values ?? [];
        if (values.length !== EMBEDDING_DIMENSIONS) {
          throw new BadGatewayException(
            `The embedding model returned ${values.length} dimensions, expected ${EMBEDDING_DIMENSIONS}. ` +
              'Check EMBEDDING_MODEL against EMBEDDING_DIMENSIONS in src/db/schema.ts.',
          );
        }
        results.push(values);
      }
    }

    return results;
  }

  /** Calls embedContent, retrying transient failures with backoff. */
  private async requestWithRetry(
    parameters: EmbedContentParameters,
  ): Promise<EmbedContentResponse> {
    let lastError: unknown;

    for (let attempt = 1; attempt <= MAX_ATTEMPTS; attempt += 1) {
      try {
        return await this.gemini.getClient().models.embedContent(parameters);
      } catch (error) {
        lastError = error;
        if (
          error instanceof HttpException ||
          !this.isTransient(error) ||
          attempt === MAX_ATTEMPTS
        ) {
          break;
        }
        const delayMs = 500 * 2 ** (attempt - 1);
        this.logger.warn(
          `Embedding request failed (attempt ${attempt}/${MAX_ATTEMPTS}), retrying in ${delayMs}ms`,
        );
        await new Promise((resolve) => setTimeout(resolve, delayMs));
      }
    }

    throw this.toEmbeddingException(lastError);
  }

  /** Rate limits and server errors are worth retrying; other errors are not. */
  private isTransient(error: unknown): boolean {
    if (error instanceof ApiError) {
      return error.status === 429 || error.status >= 500;
    }
    // Non-API errors are transport failures (timeouts, connection resets).
    return true;
  }

  private toEmbeddingException(error: unknown): unknown {
    if (error instanceof HttpException) {
      return error;
    }
    if (error instanceof ApiError) {
      if (error.status === 401 || error.status === 403) {
        return new ServiceUnavailableException(
          'The Gemini API key was rejected.',
        );
      }
      if (error.status === 429) {
        return new ServiceUnavailableException(
          'Gemini rate limit reached while embedding. Try again shortly.',
        );
      }
      this.logger.error(
        `Embedding request failed (status ${error.status}): ${error.message}`,
      );
      return new BadGatewayException(
        'Gemini could not generate embeddings for the document.',
      );
    }

    this.logger.error(
      'Unexpected error while generating embeddings',
      error instanceof Error ? error.stack : String(error),
    );
    return new BadGatewayException(
      'Gemini could not generate embeddings for the document.',
    );
  }
}
