import {
  BadGatewayException,
  ServiceUnavailableException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';

const { generateContentMock, embedContentMock, ApiErrorMock } = vi.hoisted(
  () => {
    class ApiErrorMock extends Error {
      status: number;

      constructor(status: number, message = 'gemini boom') {
        super(message);
        this.status = status;
      }
    }

    return {
      generateContentMock: vi.fn(),
      embedContentMock: vi.fn(),
      ApiErrorMock,
    };
  },
);

vi.mock('@google/genai', () => ({
  ApiError: ApiErrorMock,
  GoogleGenAI: class MockGoogleGenAI {
    models = {
      generateContent: generateContentMock,
      embedContent: embedContentMock,
    };
  },
}));

const { GeminiService } = await import('./gemini.service.js');

const configWith = (values: Record<string, string | undefined>) =>
  ({ get: (key: string) => values[key] }) as unknown as ConfigService;

describe('GeminiService', () => {
  beforeEach(() => {
    generateContentMock.mockReset();
    embedContentMock.mockReset();
  });

  it('creates the client with the configured API key', () => {
    const service = new GeminiService(
      configWith({ GEMINI_API_KEY: 'test-key' }),
    );

    expect(() => service.getClient()).not.toThrow();
    // The client is cached after the first call.
    expect(service.getClient()).toBe(service.getClient());
  });

  it('throws 503 when the API key is missing', () => {
    const service = new GeminiService(configWith({}));

    expect(() => service.getClient()).toThrow(ServiceUnavailableException);
  });

  it('uses GEMINI_MODEL or the default chat model', () => {
    expect(
      new GeminiService(configWith({ GEMINI_MODEL: 'gemini-test' })).chatModel,
    ).toBe('gemini-test');
    expect(new GeminiService(configWith({})).chatModel).toBe(
      'gemini-2.5-flash',
    );
  });

  it('maps a rate limit to 503', () => {
    const service = new GeminiService(configWith({ GEMINI_API_KEY: 'k' }));

    expect(service.toHttpException(new ApiErrorMock(429))).toBeInstanceOf(
      ServiceUnavailableException,
    );
  });

  it('maps a rejected API key to 503', () => {
    const service = new GeminiService(configWith({ GEMINI_API_KEY: 'k' }));

    expect(service.toHttpException(new ApiErrorMock(403))).toBeInstanceOf(
      ServiceUnavailableException,
    );
  });

  it('maps other provider failures to 502 with the fallback message', () => {
    const service = new GeminiService(configWith({ GEMINI_API_KEY: 'k' }));

    const exception = service.toHttpException(
      new ApiErrorMock(500),
      'custom fallback',
    );
    expect(exception).toBeInstanceOf(BadGatewayException);
    expect(exception.message).toBe('custom fallback');
  });

  it('maps unexpected errors to 502', () => {
    const service = new GeminiService(configWith({ GEMINI_API_KEY: 'k' }));

    expect(service.toHttpException(new Error('boom'))).toBeInstanceOf(
      BadGatewayException,
    );
  });
});
