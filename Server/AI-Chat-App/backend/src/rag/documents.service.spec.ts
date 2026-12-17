import { BadRequestException, NotFoundException } from '@nestjs/common';
import type { ConfigService } from '@nestjs/config';
import type { EmbeddingsService } from './embeddings.service.js';

const { embedDocumentsMock, extractTextMock } = vi.hoisted(() => ({
  embedDocumentsMock: vi.fn(),
  extractTextMock: vi.fn(),
}));

vi.mock('./file-parser.js', () => ({
  SUPPORTED_EXTENSIONS: ['.pdf', '.md', '.markdown', '.txt'],
  getExtension: (filename: string) => {
    const match = /\.([a-z0-9]+)$/i.exec(filename.trim());
    return match ? `.${match[1].toLowerCase()}` : '';
  },
  extractFileText: extractTextMock,
}));

const { DocumentsService } = await import('./documents.service.js');

const configWith = (values: Record<string, string | undefined>) =>
  ({ get: (key: string) => values[key] }) as unknown as ConfigService;

const fileWith = (overrides: Partial<Express.Multer.File> = {}) =>
  ({
    originalname: 'notes.txt',
    mimetype: 'text/plain',
    buffer: Buffer.from('hello'),
    size: 5,
    ...overrides,
  }) as Express.Multer.File;

/** Minimal insert/returning/transaction chain for the mocked db. */
function mockDb(options?: {
  insertedDocument?: Record<string, unknown>;
  deleted?: Record<string, unknown>[];
  listed?: Record<string, unknown>[];
}) {
  // `.returning()` yields the full row, so the default mirrors what the
  // service inserted.
  const inserted = options?.insertedDocument ?? {
    id: 'doc-1',
    filename: 'notes.txt',
    mimeType: 'text/plain',
    sizeBytes: 5,
    chunkCount: 1,
    createdAt: new Date('2026-01-01T00:00:00Z'),
  };
  const valuesMock = vi.fn().mockReturnValue({
    returning: vi.fn().mockResolvedValue([inserted]),
  });
  const insertMock = vi.fn(() => ({ values: valuesMock }));
  const selectChain = {
    from: vi.fn().mockReturnValue({
      orderBy: vi.fn().mockResolvedValue(options?.listed ?? []),
    }),
  };
  const deleteChain = {
    where: vi.fn().mockReturnValue({
      returning: vi
        .fn()
        .mockResolvedValue(options?.deleted ?? [{ id: 'doc-1' }]),
    }),
  };

  const db = {
    insert: insertMock,
    select: vi.fn(() => selectChain),
    delete: vi.fn(() => deleteChain),
    transaction: vi.fn(async (callback: (tx: unknown) => Promise<unknown>) =>
      callback({ insert: insertMock }),
    ),
  };

  return { db, insertMock, valuesMock };
}

describe('DocumentsService', () => {
  beforeEach(() => {
    embedDocumentsMock.mockReset();
    extractTextMock.mockReset();
  });

  it('chunks, embeds and stores an uploaded file', async () => {
    extractTextMock.mockResolvedValue('Some document text.');
    embedDocumentsMock.mockResolvedValue([[0.1, 0.2]]);
    const { db, valuesMock } = mockDb();
    const service = new DocumentsService(
      db as never,
      { embedDocuments: embedDocumentsMock } as unknown as EmbeddingsService,
      configWith({}),
    );

    const summary = await service.ingest(fileWith());

    expect(summary).toEqual({
      id: 'doc-1',
      filename: 'notes.txt',
      mimeType: 'text/plain',
      sizeBytes: 5,
      chunkCount: 1,
      createdAt: new Date('2026-01-01T00:00:00Z'),
    });
    expect(embedDocumentsMock).toHaveBeenCalledWith(
      ['Some document text.'],
      'notes.txt',
    );
    // Document row first, then its chunks with the returned embedding.
    expect(valuesMock).toHaveBeenNthCalledWith(1, {
      filename: 'notes.txt',
      mimeType: 'text/plain',
      sizeBytes: 5,
      chunkCount: 1,
    });
    expect(valuesMock).toHaveBeenNthCalledWith(2, [
      expect.objectContaining({
        documentId: 'doc-1',
        chunkIndex: 0,
        content: 'Some document text.',
        embedding: [0.1, 0.2],
      }),
    ]);
  });

  it('rejects unsupported file types before touching the parser', async () => {
    const service = new DocumentsService(
      {} as never,
      {} as EmbeddingsService,
      configWith({}),
    );

    await expect(
      service.ingest(fileWith({ originalname: 'photo.png' })),
    ).rejects.toBeInstanceOf(BadRequestException);
    expect(extractTextMock).not.toHaveBeenCalled();
  });

  it('rejects empty files', async () => {
    const service = new DocumentsService(
      {} as never,
      {} as EmbeddingsService,
      configWith({}),
    );

    await expect(service.ingest(fileWith({ size: 0 }))).rejects.toBeInstanceOf(
      BadRequestException,
    );
  });

  it('rejects files without extractable text', async () => {
    extractTextMock.mockResolvedValue('   \n ');
    const service = new DocumentsService(
      {} as never,
      {} as EmbeddingsService,
      configWith({}),
    );

    await expect(
      service.ingest(fileWith({ originalname: 'scan.pdf' })),
    ).rejects.toBeInstanceOf(BadRequestException);
  });

  it('lists documents ordered oldest first', async () => {
    const row = {
      id: 'doc-1',
      filename: 'notes.txt',
      mimeType: 'text/plain',
      sizeBytes: 5,
      chunkCount: 1,
      createdAt: new Date('2026-01-01T00:00:00Z'),
    };
    const { db } = mockDb({ listed: [row] });
    const service = new DocumentsService(
      db as never,
      {} as EmbeddingsService,
      configWith({}),
    );

    await expect(service.list()).resolves.toEqual([
      {
        id: 'doc-1',
        filename: 'notes.txt',
        mimeType: 'text/plain',
        sizeBytes: 5,
        chunkCount: 1,
        createdAt: new Date('2026-01-01T00:00:00Z'),
      },
    ]);
  });

  it('throws 404 when deleting a document that does not exist', async () => {
    const { db } = mockDb({ deleted: [] });
    const service = new DocumentsService(
      db as never,
      {} as EmbeddingsService,
      configWith({}),
    );

    await expect(service.remove('nope')).rejects.toBeInstanceOf(
      NotFoundException,
    );
  });
});
