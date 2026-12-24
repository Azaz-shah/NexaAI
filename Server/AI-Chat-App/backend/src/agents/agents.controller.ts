import {
  Body,
  Controller,
  Header,
  HttpCode,
  HttpStatus,
  Post,
  UseGuards,
} from '@nestjs/common';
import { RateLimitGuard } from '../common/rate-limit.guard.js';
import { AgentsService } from './agents.service.js';
import {
  agentRequestSchema,
  type AgentEvent,
  type AgentRequest,
} from './agent.dto.js';

/** One SSE frame: `data: <json>\n\n`. */
function frame(event: AgentEvent): string {
  return `data: ${JSON.stringify(event)}\n\n`;
}

@Controller('agents')
@UseGuards(RateLimitGuard)
export class AgentsController {
  constructor(private readonly agents: AgentsService) {}

  /**
   * POST /agents/chat — streams agent activity as Server-Sent Events.
   *
   * The async generator is sent as it yields (Nest streaming responses),
   * so the frontend sees each step the moment it happens. Errors raised
   * before the first frame go through Nest's exception filters; later
   * failures are caught by the loop and emitted as an `error` frame, so
   * the client always receives a terminal `done` or `error`.
   */
  @Post('chat')
  @HttpCode(HttpStatus.OK)
  @Header('Content-Type', 'text/event-stream; charset=utf-8')
  @Header('Cache-Control', 'no-cache')
  async *chat(
    @Body({ schema: agentRequestSchema }) body: AgentRequest,
  ): AsyncGenerator<string, void, undefined> {
    for await (const event of this.agents.run(body)) {
      yield frame(event);
    }
  }
}
