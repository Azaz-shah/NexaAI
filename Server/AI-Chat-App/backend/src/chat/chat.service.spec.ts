import { BadGatewayException } from '@nestjs/common';
import type { GeminiService } from '../gemini/gemini.service.js';
import type {
  RetrievedChunk,
  RetrievalService,
} from '../rag/retrieval.service.js';

const { generateContentMock } = vi.hoisted(() => ({
  generateContentMock: vi.fn(),
}));

vi.mock('@google/genai', () => ({
  ApiError: class ApiErrorMock extends Error {
    status = 500;
  },
  GoogleGenAI: class MockGoogleGenAI {
    models = { generateContent: generateContentMock };
  },
}));

const { ChatService } = await import('./chat.service.js');

const SOURCE: RetrievedChunk = {
  documentId: 'doc-1',
  filename: 'handbook.md',
  chunkIndex: 2,
  content: 'The deployment pipeline runs on every push to main.',
  score: 0.87,
};

const geminiWith = (overrides: Partial<GeminiService> = {}): GeminiService =>
  ({
    chatModel: 'gemini-test',
    getClient: () => ({ models: { generateContent: generateContentMock } }),
    toHttpException: (error: unknown) =>
      new BadGatewayException(
        error instanceof Error ? error.message : 'Gemini failed',
      ),
    ...overrides,
  }) as unknown as GeminiService;

const retrievalWith = (
  retrieve: RetrievalService['retrieve'],
): RetrievalService => ({ retrieve }) as unknown as RetrievalService;

describe('ChatService', () => {
  beforeEach(() => {
    generateContentMock.mockReset();
  });

  it('sends the prompt to Gemini and returns the reply', async () => {
    generateContentMock.mockResolvedValue({ text: '  Hi there!  ' });
    const service = new ChatService(
      geminiWith(),
      retrievalWith(vi.fn().mockResolvedValue([])),
    );

    await expect(service.reply('Hello')).resolves.toEqual({
      reply: 'Hi there!',
      sources: [],
    });
    expect(generateContentMock).toHaveBeenCalledWith(
      expect.objectContaining({ model: 'gemini-test', contents: 'Hello' }),
    );
  });

  it('uses the plain system prompt when nothing was retrieved', async () => {
    generateContentMock.mockResolvedValue({ text: 'ok' });
    const service = new ChatService(
      geminiWith(),
      retrievalWith(vi.fn().mockResolvedValue([])),
    );

    await service.reply('Hello');
    const { config } = generateContentMock.mock.calls[0][0];
    expect(config.systemInstruction).not.toContain('GROUNDED ANSWERS');
  });

  it('attaches retrieved context and cites sources when chunks match', async () => {
    generateContentMock.mockResolvedValue({ text: 'The pipeline docs say…' });
    const service = new ChatService(
      geminiWith(),
      retrievalWith(vi.fn().mockResolvedValue([SOURCE])),
    );

    const result = await service.reply('How does deploys work?');

    expect(result.sources).toEqual([
      {
        documentId: 'doc-1',
        filename: 'handbook.md',
        chunkIndex: 2,
        snippet: SOURCE.content,
        score: 0.87,
      },
    ]);

    const { contents, config } = generateContentMock.mock.calls[0][0];
    expect(contents).toContain('<context>');
    expect(contents).toContain('[1] handbook.md (part 3)');
    expect(contents).toContain(SOURCE.content);
    expect(contents).toContain('Question: How does deploys work?');
    expect(config.systemInstruction).toContain('GROUNDED ANSWERS');
  });

  it('truncates long chunks in the returned snippet', async () => {
    generateContentMock.mockResolvedValue({ text: 'ok' });
    const longChunk: RetrievedChunk = {
      ...SOURCE,
      content: 'x'.repeat(500),
    };
    const service = new ChatService(
      geminiWith(),
      retrievalWith(vi.fn().mockResolvedValue([longChunk])),
    );

    const result = await service.reply('Hello');
    expect(result.sources[0].snippet).toHaveLength(241); // 240 chars + ellipsis
    expect(result.sources[0].snippet.endsWith('…')).toBe(true);
  });

  it('answers without context when retrieval fails', async () => {
    generateContentMock.mockResolvedValue({ text: 'fallback answer' });
    const service = new ChatService(
      geminiWith(),
      retrievalWith(vi.fn().mockRejectedValue(new Error('db down'))),
    );

    const result = await service.reply('Hello');
    expect(result).toEqual({ reply: 'fallback answer', sources: [] });
    expect(generateContentMock).toHaveBeenCalledWith(
      expect.objectContaining({ contents: 'Hello' }),
    );
  });

  it('propagates client failures without calling Gemini', async () => {
    const service = new ChatService(
      geminiWith({
        getClient: () => {
          throw new BadGatewayException('GEMINI_API_KEY is not configured.');
        },
      }),
      retrievalWith(vi.fn().mockResolvedValue([])),
    );

    await expect(service.reply('Hello')).rejects.toBeInstanceOf(
      BadGatewayException,
    );
  });

  it('maps an empty reply to 502', async () => {
    generateContentMock.mockResolvedValue({ text: '   ' });
    const service = new ChatService(
      geminiWith(),
      retrievalWith(vi.fn().mockResolvedValue([])),
    );

    await expect(service.reply('Hello')).rejects.toBeInstanceOf(
      BadGatewayException,
    );
  });
});
