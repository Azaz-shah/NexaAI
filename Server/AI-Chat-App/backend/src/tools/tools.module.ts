import { Module } from '@nestjs/common';
import { RagModule } from '../rag/rag.module.js';
import { CalculatorTool } from './calculator/calculator.tool.js';
import { DateTimeTool } from './date-time/date-time.tool.js';
import { DocumentSearchTool } from './documents/document-search.tool.js';
import type { AgentTool } from './interfaces/tool.js';
import { ToolsRegistry } from './tools.registry.js';
import { WebSearchTool } from './web-search/web-search.tool.js';

/**
 * Owns the tool layer. Adding a tool = create its folder, implement
 * `AgentTool`, then add its class in BOTH spots marked "ADD TOOL HERE"
 * below (providers + factory inject list). The registry, loop,
 * validation and frontend need no changes.
 */
@Module({
  imports: [RagModule],
  providers: [
    // ---- ADD TOOL HERE (1/2): instantiate the tool class ----
    CalculatorTool,
    DateTimeTool,
    DocumentSearchTool,
    WebSearchTool,
    {
      provide: ToolsRegistry,
      useFactory: (...tools: AgentTool[]) => ToolsRegistry.from(tools),
      // ---- ADD TOOL HERE (2/2): inject the tool class ----
      inject: [
        CalculatorTool,
        DateTimeTool,
        DocumentSearchTool,
        WebSearchTool,
      ],
    },
  ],
  exports: [ToolsRegistry],
})
export class ToolsModule {}
