import {
  BadRequestException,
  Injectable,
  Logger,
  NotFoundException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { InjectDrizzle } from '@nestjs/drizzle';
import { eq } from 'drizzle-orm';
import type { NodePgDatabase } from 'drizzle-orm/node-postgres';
import { chunks, documents, type DocumentRow } from '../db/schema.js';
import { chunkText } from './chunking.js';
import {
  extractFileText,
  getExtension,
  SUPPORTED_EXTENSIONS,
} from './file-parser.js';
import { EmbeddingsService } from './embeddings.service.js';

const DEFAULT_CHUNK_SIZE = 800;
const DEFAULT_CHUNK_OVERLAP = 150;

/** Metadata returned for one indexed document. */
export interface DocumentSummary {
  id: string;
  filename: string;
  mimeType: string;
  sizeBytes: number;
  chunkCount: number;
  createdAt: Date;
}

/**
 * The ingestion half of RAG: parse an uploaded file, chunk it, embed the
 * chunks with Gemini, and store everything in Postgres.
 */
@Injectable()
export class DocumentsService {
  private readonly logger = new Logger(DocumentsService.name);

  constructor(
    @InjectDrizzle() private readonly db: NodePgDatabase,
    private readonly embeddings: EmbeddingsService,
    private readonly config: ConfigService,
  ) {}

  async ingest(file: Express.Multer.File): Promise<DocumentSummary> {
    const extension = getExtension(file.originalname);
    if (!SUPPORTED_EXTENSIONS.includes(extension)) {
      throw new BadRequestException(
        `Unsupported file type "${extension || file.originalname}". Upload one of: ${SUPPORTED_EXTENSIONS.join(', ')}.`,
      );
    }
    if (file.size === 0) {
      throw new BadRequestException('The uploaded file is empty.');
    }

    const text = await extractFileText(file.buffer, file.originalname);
    if (!text.trim()) {
      throw new BadRequestException(
        'No extractable text found in the file. Scanned PDFs need to be OCR-processed first.',
      );
    }

    const textChunks = chunkText(text, {
      chunkSize:
        this.config.get<number>('RAG_CHUNK_SIZE') ?? DEFAULT_CHUNK_SIZE,
      overlap:
        this.config.get<number>('RAG_CHUNK_OVERLAP') ?? DEFAULT_CHUNK_OVERLAP,
    });

    this.logger.log(
      `Indexing "${file.originalname}" (${textChunks.length} chunks)`,
    );
    const vectors = await this.embeddings.embedDocuments(
      textChunks.map((chunk) => chunk.content),
      file.originalname.slice(0, 255),
    );

    const row = await this.db.transaction(async (tx) => {
      const [document] = await tx
        .insert(documents)
        .values({
          filename: file.originalname.slice(0, 255),
          mimeType: file.mimetype || 'application/octet-stream',
          sizeBytes: file.size,
          chunkCount: textChunks.length,
        })
        .returning();

      await tx.insert(chunks).values(
        textChunks.map((chunk, index) => ({
          documentId: document.id,
          chunkIndex: chunk.index,
          content: chunk.content,
          embedding: vectors[index],
        })),
      );

      return document;
    });

    return toSummary(row);
  }

  async list(): Promise<DocumentSummary[]> {
    const rows = await this.db
      .select()
      .from(documents)
      .orderBy(documents.createdAt);
    return rows.map(toSummary);
  }

  async remove(id: string): Promise<void> {
    const deleted = await this.db
      .delete(documents)
      .where(eq(documents.id, id))
      .returning({ id: documents.id });

    if (deleted.length === 0) {
      throw new NotFoundException('Document not found.');
    }
  }
}

function toSummary(row: DocumentRow): DocumentSummary {
  return {
    id: row.id,
    filename: row.filename,
    mimeType: row.mimeType,
    sizeBytes: row.sizeBytes,
    chunkCount: row.chunkCount,
    createdAt: row.createdAt,
  };
}
