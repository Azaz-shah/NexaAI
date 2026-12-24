import { Injectable } from '@nestjs/common';
import type { AgentEvent, AgentRequest } from './agent.dto.js';
import { AgentLoopService } from './agent-loop.service.js';

/**
 * Thin entry point around the loop: keeps the controller free of agent
 * logic and gives one seam for cross-cutting concerns (logging, future
 * metrics) without touching the loop itself.
 */
@Injectable()
export class AgentsService {
  constructor(private readonly loop: AgentLoopService) {}

  run(request: AgentRequest): AsyncGenerator<AgentEvent, void, undefined> {
    return this.loop.run(request);
  }
}
