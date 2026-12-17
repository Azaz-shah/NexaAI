import {
  BadGatewayException,
  HttpException,
  Injectable,
  Logger,
  ServiceUnavailableException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { ApiError, GoogleGenAI } from '@google/genai';

const DEFAULT_MODEL = 'gemini-2.5-flash';

// System instructions are only available on v1beta; the SDK defaults to v1.
const API_VERSION = 'v1beta';

/**
 * Owns the single `GoogleGenAI` client and the mapping from Gemini API errors
 * to HTTP exceptions, so every feature that talks to Gemini (chat, embeddings)
 * shares one configuration and one error vocabulary.
 */
@Injectable()
export class GeminiService {
  private readonly logger = new Logger(GeminiService.name);
  private client?: GoogleGenAI;

  constructor(private readonly config: ConfigService) {}

  /** The chat completion model, from GEMINI_MODEL or the default. */
  get chatModel(): string {
    return this.config.get<string>('GEMINI_MODEL') ?? DEFAULT_MODEL;
  }

  getClient(): GoogleGenAI {
    if (this.client) {
      return this.client;
    }

    const apiKey = this.config.get<string>('GEMINI_API_KEY');
    if (!apiKey) {
      throw new ServiceUnavailableException(
        'GEMINI_API_KEY is not configured. Add it to backend/.env.',
      );
    }

    this.client = new GoogleGenAI({
      apiKey,
      httpOptions: { apiVersion: API_VERSION },
    });
    return this.client;
  }

  /** Maps an error thrown while calling Gemini to an HTTP exception. */
  toHttpException(
    error: unknown,
    fallbackMessage = 'Gemini could not answer the request.',
  ): HttpException {
    if (error instanceof ApiError) {
      this.logger.error(
        `Gemini request failed (status ${error.status}): ${error.message}`,
      );

      if (error.status === 401 || error.status === 403) {
        return new ServiceUnavailableException(
          'The Gemini API key was rejected.',
        );
      }
      if (error.status === 429) {
        return new ServiceUnavailableException(
          'Gemini rate limit reached. Try again shortly.',
        );
      }
      return new BadGatewayException(fallbackMessage);
    }

    this.logger.error(
      'Unexpected error while calling Gemini',
      error instanceof Error ? error.stack : String(error),
    );
    return new BadGatewayException(fallbackMessage);
  }
}
