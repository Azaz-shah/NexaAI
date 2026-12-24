import { Module } from '@nestjs/common';
import { GeminiModule } from '../gemini/gemini.module.js';
import { ToolsModule } from '../tools/tools.module.js';
import { RateLimitGuard } from '../common/rate-limit.guard.js';
import { AgentsController } from './agents.controller.js';
import { AgentsService } from './agents.service.js';
import { AgentLoopService } from './agent-loop.service.js';
import { ConversationService } from './conversation.service.js';

/**
 * Agent mode. Depends on the EXISTING GeminiModule (shared client and
 * error vocabulary) and ToolsModule (tool registry); normal chat in
 * `ChatModule` is untouched.
 */
@Module({
  imports: [GeminiModule, ToolsModule],
  controllers: [AgentsController],
  providers: [AgentsService, AgentLoopService, ConversationService, RateLimitGuard],
  exports: [AgentsService],
})
export class AgentsModule {}
