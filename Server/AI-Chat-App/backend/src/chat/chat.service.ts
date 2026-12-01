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

const SYSTEM_PROMPT =
  'You are the assistant of an AI chat app. Answer clearly and concisely.';

@Injectable()
export class ChatService {
  private readonly logger = new Logger(ChatService.name);
  private client?: GoogleGenAI;

  constructor(private readonly config: ConfigService) {}

  async reply(prompt: string): Promise<string> {
    try {
      const response = await this.getClient().models.generateContent({
        model: this.config.get<string>('GEMINI_MODEL') ?? DEFAULT_MODEL,
        contents: prompt,
        config: { systemInstruction: SYSTEM_PROMPT },
      });

      const reply = response.text?.trim();
      if (!reply) {
        throw new BadGatewayException('Gemini returned an empty response');
      }
      return reply;
    } catch (error) {
      if (error instanceof HttpException) {
        throw error;
      }
      throw this.toHttpException(error);
    }
  }

  private getClient(): GoogleGenAI {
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

  private toHttpException(error: unknown): HttpException {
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
      return new BadGatewayException('Gemini could not answer the request.');
    }

    this.logger.error(
      'Unexpected error while calling Gemini',
      error instanceof Error ? error.stack : String(error),
    );
    return new BadGatewayException('Gemini could not answer the request.');
  }
}
