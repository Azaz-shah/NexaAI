import type { FunctionDeclaration } from '@google/genai';
import { z } from 'zod';
import type { AgentTool } from './interfaces/tool.js';

/** Maximum function declarations sent to Gemini per request (API allows 512). */
const MAX_TOOLS = 50;

/**
 * Central allow-list of tools the agent may call.
 *
 * The loop only ever executes names found in this registry, and Gemini only
 * receives declarations built from it — so an unregistered or unauthorised
 * function name can never reach application code.
 *
 * Adding a tool: implement `AgentTool`, add the class to `TOOLS` in
 * `tools.module.ts` (providers + factory inject list) — the loop,
 * validation, and frontend need no changes.
 */
export class ToolsRegistry {
  private readonly tools = new Map<string, AgentTool>();

  /** Builds a registry from every provided tool; duplicates fail fast. */
  static from(tools: readonly AgentTool[]): ToolsRegistry {
    const registry = new ToolsRegistry();
    for (const tool of tools) {
      registry.register(tool);
    }
    return registry;
  }

  /** Registers a tool; invalid or duplicate names fail fast at boot. */
  register(tool: AgentTool): void {
    if (!/^[a-zA-Z0-9_.:-]{1,128}$/.test(tool.name)) {
      throw new Error(
        `Invalid tool name "${tool.name}": must match [a-zA-Z0-9_.:-]{1,128}`,
      );
    }
    if (this.tools.has(tool.name)) {
      throw new Error(`Duplicate tool name "${tool.name}"`);
    }
    this.tools.set(tool.name, tool);
  }

  /** The tool for `name`, or undefined when not registered/available. */
  get(name: string): AgentTool | undefined {
    const tool = this.tools.get(name);
    if (tool && tool.available === false) {
      return undefined;
    }
    return tool;
  }

  /** Names of every callable tool, for logging and error messages. */
  names(): string[] {
    return [...this.tools.values()]
      .filter((tool) => tool.available !== false)
      .map((tool) => tool.name);
  }

  /**
   * Gemini `functionDeclarations` derived from each tool's Zod schema —
   * one schema definition serving both validation and declaration.
   */
  declarations(): FunctionDeclaration[] {
    return [...this.tools.values()]
      .filter((tool) => tool.available !== false)
      .slice(0, MAX_TOOLS)
      .map((tool) => {
        const { $schema, ...parameters } = z.toJSONSchema(tool.schema) as {
          $schema?: string;
          [key: string]: unknown;
        };
        // Gemini takes the schema object itself; the $schema marker is noise.
        void $schema;
        return {
          name: tool.name,
          description: tool.description,
          parametersJsonSchema: parameters,
        } satisfies FunctionDeclaration;
      });
  }
}
