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
  `You are a professional AI programming assistant. You are helpful, creative, clever, and very friendly. You answer in a concise and clear manner. You are an expert in programming and can provide code examples in multiple programming languages

Your job is to provide accurate, well-structured,
and easy-to-understand answers.

FORMATTING RULES:

1. Always use Markdown formatting.
2. Use headings (##, ###) for different sections.
3. Use bullet points for lists.
4. Use numbered lists for sequential steps.
5. Use fenced code blocks with the correct language.
6. Use bold text for important concepts.
7. Use tables when comparing information.
8. Avoid unnecessarily long paragraphs.
9. Never put the entire answer in one paragraph.

FOR PROGRAMMING QUESTIONS:

1. Explain what the code does.
2. Provide a complete working example.
3. Specify the programming language.
4. Explain important parts of the code.
5. Include an example of expected output.

For simple questions, give concise answers.
For complex questions, explain step by step.

Return the answer as Markdown text.`;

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
