import { Body, Controller, HttpCode, HttpStatus, Post } from '@nestjs/common';
import { ChatService } from './chat.service.js';
import { chatRequestSchema, type ChatRequest, type ChatResponse } from './chat.dto.js';

@Controller('chat')
export class ChatController {
  constructor(private readonly chatService: ChatService) {}

  @Post()
  @HttpCode(HttpStatus.OK)
  async chat(
    @Body({ schema: chatRequestSchema }) body: ChatRequest,
  ): Promise<ChatResponse> {
    return { reply: await this.chatService.reply(body.prompt) };
  }
}
