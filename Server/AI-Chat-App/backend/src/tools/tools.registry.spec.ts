import { z } from 'zod';
import type { AgentTool } from './interfaces/tool.js';
import { ToolsRegistry } from './tools.registry.js';

const makeTool = (name: string): AgentTool => ({
  name,
  description: `Test tool ${name}`,
  schema: z.object({ q: z.string() }),
  approval: 'auto',
  execute: async () => ({ output: {} }),
});

describe('ToolsRegistry', () => {
  it('registers and returns tools by name', () => {
    const registry = ToolsRegistry.from([makeTool('alpha')]);
    expect(registry.get('alpha')?.name).toBe('alpha');
    expect(registry.names()).toEqual(['alpha']);
  });

  it('rejects unknown tool names (allow-list)', () => {
    const registry = ToolsRegistry.from([makeTool('alpha')]);
    expect(registry.get('evil_tool')).toBeUndefined();
    expect(registry.get('constructor')).toBeUndefined();
  });

  it('rejects duplicate names at boot', () => {
    expect(() =>
      ToolsRegistry.from([makeTool('alpha'), makeTool('alpha')]),
    ).toThrow(/Duplicate/);
  });

  it('rejects invalid names at boot', () => {
    expect(() => ToolsRegistry.from([makeTool('bad name!')])).toThrow(
      /Invalid tool name/,
    );
  });

  it('hides tools marked unavailable (missing API key)', () => {
    const disabled: AgentTool = { ...makeTool('alpha'), available: false };
    const registry = ToolsRegistry.from([disabled]);
    expect(registry.get('alpha')).toBeUndefined();
    expect(registry.names()).toEqual([]);
    expect(registry.declarations()).toEqual([]);
  });

  it('builds Gemini declarations from the Zod schema', () => {
    const registry = ToolsRegistry.from([makeTool('alpha')]);
    const [declaration] = registry.declarations();
    expect(declaration.name).toBe('alpha');
    expect(declaration.parametersJsonSchema).toMatchObject({
      type: 'object',
      properties: { q: { type: 'string' } },
      required: ['q'],
    });
    // The $schema marker must not leak into the declaration.
    expect(declaration.parametersJsonSchema).not.toHaveProperty('$schema');
  });
});
