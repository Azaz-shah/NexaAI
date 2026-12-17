import {
  BadGatewayException,
  HttpException,
  Injectable,
  Logger,
} from '@nestjs/common';
import { GeminiService } from '../gemini/gemini.service.js';
import {
  RetrievalService,
  type RetrievedChunk,
} from '../rag/retrieval.service.js';
import type { ChatResponse, ChatSource } from './chat.dto.js';

const SYSTEM_PROMPT = `You are a professional AI programming assistant. You are helpful, creative, clever, and very friendly. You answer in a concise and clear manner. You are an expert in programming and can provide code examples in multiple programming languages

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

const RAG_INSTRUCTIONS = `

GROUNDED ANSWERS:

A CONTEXT block may precede the question. It contains numbered passages from
the user's uploaded documents.

1. Base your answer on the context when it is relevant.
2. Cite supporting passages inline with their numbers, like [1] or [2][3].
3. If the context is irrelevant or insufficient, say what the documents do
   not cover, then answer the question as well as you can without them.
4. Never invent citations or claim the documents say something they do not.`;

@Injectable()
export class ChatService {
  private readonly logger = new Logger(ChatService.name);

  constructor(
    private readonly gemini: GeminiService,
    private readonly retrieval: RetrievalService,
  ) {}

  async reply(prompt: string): Promise<ChatResponse> {
    const sources = await this.retrieveSources(prompt);

    try {
      const response = await this.gemini.getClient().models.generateContent({
        model: this.gemini.chatModel,
        contents:
          sources.length > 0 ? buildRagContents(prompt, sources) : prompt,
        config: {
          systemInstruction:
            sources.length > 0
              ? SYSTEM_PROMPT + RAG_INSTRUCTIONS
              : SYSTEM_PROMPT,
        },
      });

      const reply = response.text?.trim();
      if (!reply) {
        throw new BadGatewayException('Gemini returned an empty response');
      }
      return { reply, sources: sources.map(toChatSource) };
    } catch (error) {
      if (error instanceof HttpException) {
        throw error;
      }
      throw this.gemini.toHttpException(error);
    }
  }

  /**
   * Retrieves context for the prompt. Retrieval failures degrade to a
   * plain (non-grounded) answer instead of failing the whole request.
   */
  private async retrieveSources(prompt: string): Promise<RetrievedChunk[]> {
    try {
      return await this.retrieval.retrieve(prompt);
    } catch (error) {
      this.logger.warn(
        'RAG retrieval failed; answering without document context',
        error instanceof Error ? error.stack : String(error),
      );
      return [];
    }
  }
}

/** Builds the Gemini user content with the retrieved passages attached. */
function buildRagContents(prompt: string, sources: RetrievedChunk[]): string {
  const context = sources
    .map(
      (source, index) =>
        `[${index + 1}] ${source.filename} (part ${source.chunkIndex + 1})\n${source.content}`,
    )
    .join('\n\n---\n\n');

  return `<context>\n${context}\n</context>\n\nQuestion: ${prompt}`;
}

const SNIPPET_LENGTH = 240;

function toChatSource(source: RetrievedChunk): ChatSource {
  return {
    documentId: source.documentId,
    filename: source.filename,
    chunkIndex: source.chunkIndex,
    snippet:
      source.content.length > SNIPPET_LENGTH
        ? `${source.content.slice(0, SNIPPET_LENGTH).trimEnd()}…`
        : source.content,
    score: source.score,
  };
}
