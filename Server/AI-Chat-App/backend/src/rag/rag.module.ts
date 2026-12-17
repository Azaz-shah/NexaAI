import { Module } from '@nestjs/common';
import { GeminiModule } from '../gemini/gemini.module.js';
import { DocumentsController } from './documents.controller.js';
import { DocumentsService } from './documents.service.js';
import { EmbeddingsService } from './embeddings.service.js';
import { RetrievalService } from './retrieval.service.js';

@Module({
  imports: [GeminiModule],
  controllers: [DocumentsController],
  providers: [DocumentsService, EmbeddingsService, RetrievalService],
  exports: [RetrievalService],
})
export class RagModule {}
