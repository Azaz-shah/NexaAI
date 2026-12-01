import {
  BadGatewayException,
  ServiceUnavailableException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';

const { generateContentMock, ApiErrorMock } = vi.hoisted(() => {
  class ApiErrorMock extends Error {
    status: number;

    constructor(status: number, message = 'gemini boom') {
      super(message);
      this.status = status;
    }
  }

  return { generateContentMock: vi.fn(), ApiErrorMock };
});

vi.mock('@google/genai', () => ({
  ApiError: ApiErrorMock,
  GoogleGenAI: class MockGoogleGenAI {
    models = { generateContent: generateContentMock };
  },
}));

const { ChatService } = await import('./chat.service.js');

const configWith = (values: Record<string, string | undefined>) =>
  ({ get: (key: string) => values[key] }) as unknown as ConfigService;

describe('ChatService', () => {
  beforeEach(() => {
    generateContentMock.mockReset();
  });

  it('sends the prompt to Gemini and returns the reply', async () => {
    generateContentMock.mockResolvedValue({ text: '  Hi there!  ' });
    const service = new ChatService(
      configWith({ GEMINI_API_KEY: 'test-key', GEMINI_MODEL: 'gemini-test' }),
    );

    await expect(service.reply('Hello')).resolves.toBe('Hi there!');
    expect(generateContentMock).toHaveBeenCalledWith(
      expect.objectContaining({ model: 'gemini-test', contents: 'Hello' }),
    );
  });

  it('falls back to the default model when GEMINI_MODEL is not set', async () => {
    generateContentMock.mockResolvedValue({ text: 'ok' });
    const service = new ChatService(configWith({ GEMINI_API_KEY: 'test-key' }));

    await service.reply('Hello');
    expect(generateContentMock).toHaveBeenCalledWith(
      expect.objectContaining({ model: 'gemini-2.5-flash' })
    );
  });

  it('throws 503 without calling Gemini when the API key is missing', async () => {
    const service = new ChatService(configWith({}));

    await expect(service.reply('Hello')).rejects.toBeInstanceOf(
      ServiceUnavailableException,
    );
    expect(generateContentMock).not.toHaveBeenCalled();
  });

  it('maps a rate limit from Gemini to 503', async () => {
    generateContentMock.mockRejectedValue(new ApiErrorMock(429));
    const service = new ChatService(configWith({ GEMINI_API_KEY: 'test-key' }));

    await expect(service.reply('Hello')).rejects.toBeInstanceOf(
      ServiceUnavailableException,
    );
  });

  it('maps a rejected API key to 503', async () => {
    generateContentMock.mockRejectedValue(new ApiErrorMock(403));
    const service = new ChatService(configWith({ GEMINI_API_KEY: 'test-key' }));

    await expect(service.reply('Hello')).rejects.toBeInstanceOf(
      ServiceUnavailableException,
    );
  });

  it('maps other provider failures to 502', async () => {
    generateContentMock.mockRejectedValue(new ApiErrorMock(500));
    const service = new ChatService(configWith({ GEMINI_API_KEY: 'test-key' }));

    await expect(service.reply('Hello')).rejects.toBeInstanceOf(
      BadGatewayException,
    );
  });

  it('maps an empty reply to 502', async () => {
    generateContentMock.mockResolvedValue({ text: '   ' });
    const service = new ChatService(configWith({ GEMINI_API_KEY: 'test-key' }));

    await expect(service.reply('Hello')).rejects.toBeInstanceOf(
      BadGatewayException,
    );
  });
});
