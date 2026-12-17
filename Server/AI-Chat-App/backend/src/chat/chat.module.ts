import { Module } from '@nestjs/common';
import { GeminiModule } from '../gemini/gemini.module.js';
import { RagModule } from '../rag/rag.module.js';
import { ChatController } from './chat.controller.js';
import { ChatService } from './chat.service.js';

@Module({
  imports: [GeminiModule, RagModule],
  controllers: [ChatController],
  providers: [ChatService],
})
export class ChatModule {}
