import { z } from 'zod';
import type { ConfigService } from '@nestjs/config';
import type { GeminiService } from '../gemini/gemini.service.js';
import type { ToolSource } from '../tools/interfaces/tool.js';
import { ToolsRegistry } from '../tools/tools.registry.js';
import { CalculatorTool } from '../tools/calculator/calculator.tool.js';
import type { AgentEvent, AgentRequest } from './agent.dto.js';

const { generateContentMock } = vi.hoisted(() => ({
  generateContentMock: vi.fn(),
}));

const { AgentLoopService } = await import('./agent-loop.service.js');
const { ConversationService } = await import('./conversation.service.js');

const geminiWith = (): GeminiService =>
  ({
    chatModel: 'gemini-test',
    getClient: () => ({ models: { generateContent: generateContentMock } }),
    toHttpException: (error: unknown) =>
      new Error(error instanceof Error ? error.message : 'Gemini failed'),
  }) as unknown as GeminiService;

const configWith = (values: Record<string, string> = {}): ConfigService =>
  ({
    get: (key: string) => values[key],
  }) as unknown as ConfigService;

const REQUEST: AgentRequest = { prompt: 'What is 5 times 8?' };

function buildService(options: {
  config?: Record<string, string>;
  tools?: ToolsRegistry;
} = {}): AgentLoopService {
  return new AgentLoopService(
    geminiWith(),
    options.tools ?? ToolsRegistry.from([new CalculatorTool()]),
    new ConversationService(configWith()),
    configWith(options.config),
  );
}

/**
 * Queues scripted Gemini responses. Each call snapshots `contents` at
 * call time — the live array keeps growing as the loop appends turns,
 * so post-run assertions on the reference would see future entries.
 */
function scriptGemini(responses: unknown[]): string[][] {
  const snapshots: string[][] = [];
  for (const response of responses) {
    generateContentMock.mockImplementationOnce(async (params: {
      contents: unknown[];
    }) => {
      snapshots.push(
        JSON.parse(JSON.stringify(params.contents)) as string[],
      );
      return response;
    });
  }
  return snapshots;
}

const functionCallCandidate = (
  name: string,
  args: Record<string, unknown>,
  id = 'call-1',
) => ({
  content: {
    role: 'model' as const,
    parts: [{ functionCall: { id, name, args } }],
  },
});

const finalCandidate = (text: string) => ({
  content: { role: 'model' as const, parts: [{ text }] },
});

/** A model turn that asks for `name`, returned as a full response. */
function askFor(name: string, args: Record<string, unknown>, id = 'c1') {
  return {
    text: undefined,
    candidates: [functionCallCandidate(name, args, id)],
    functionCalls: [{ id, name, args }],
  };
}

/** A model turn with a final text answer. */
function answerWith(text: string) {
  return {
    text,
    candidates: [finalCandidate(text)],
    functionCalls: undefined,
  };
}

/** Drains the generator and collects every emitted event. */
async function collect(
  service: AgentLoopService,
  request: AgentRequest = REQUEST,
): Promise<AgentEvent[]> {
  const events: AgentEvent[] = [];
  for await (const event of service.run(request)) {
    events.push(event);
  }
  return events;
}

/** The single functionResponse part of a contents snapshot. */
function functionResponseOf(snapshot: string[]): {
  id?: string;
  name?: string;
  response?: Record<string, unknown>;
} {
  const last = snapshot.at(-1) as {
    parts?: Array<{ functionResponse?: Record<string, unknown> }>;
  };
  return (last.parts?.[0]?.functionResponse ?? {}) as ReturnType<
    typeof functionResponseOf
  >;
}

describe('AgentLoopService', () => {
  beforeEach(() => {
    generateContentMock.mockReset();
  });

  it('returns a direct answer when Gemini requests no function call', async () => {
    scriptGemini([answerWith('Hello!')]);

    const events = await collect(buildService());

    expect(events.at(-1)).toEqual({
      type: 'done',
      reply: 'Hello!',
      sources: [],
      iterations: 1,
    });
  });

  it('executes a requested tool and feeds the result back to Gemini', async () => {
    const snapshots = scriptGemini([
      askFor('calculator', { operation: 'multiply', a: 5, b: 8 }, 'call-1'),
      answerWith('5 × 8 = 40.'),
    ]);

    const events = await collect(buildService());

    expect(events).toContainEqual({
      type: 'tool_start',
      tool: 'calculator',
      label: 'Calculator',
    });
    expect(events.at(-1)).toMatchObject({ type: 'done', reply: '5 × 8 = 40.' });

    expect(generateContentMock).toHaveBeenCalledTimes(2);

    // Second call: [user prompt, model functionCall, user functionResponse]
    const second = snapshots[1];
    expect(second.map((c: { role: string }) => c.role)).toEqual([
      'user',
      'model',
      'user',
    ]);
    expect(second[1].parts[0].functionCall).toMatchObject({
      name: 'calculator',
    });
    expect(functionResponseOf(second)).toMatchObject({
      id: 'call-1',
      name: 'calculator',
      response: { output: { result: 40 } },
    });
  });

  it('sends tool declarations derived from the registry', async () => {
    scriptGemini([answerWith('ok')]);
    await collect(buildService());

    const { config } = generateContentMock.mock.calls[0][0];
    expect(config.tools[0].functionDeclarations).toEqual([
      expect.objectContaining({ name: 'calculator' }),
    ]);
  });

  it('rejects unknown tools without executing anything', async () => {
    const snapshots = scriptGemini([
      askFor('rm_rf', {}),
      answerWith('I cannot do that.'),
    ]);

    const events = await collect(buildService());

    expect(functionResponseOf(snapshots[1])).toMatchObject({
      name: 'rm_rf',
      response: { error: 'Unknown tool.' },
    });
    expect(events.at(-1)).toMatchObject({ type: 'done' });
  });

  it('validates arguments and never executes on invalid input', async () => {
    const snapshots = scriptGemini([
      askFor('calculator', { operation: 'add', a: 'five', b: 1 }),
      answerWith('Bad args.'),
    ]);

    await collect(buildService());

    const response = functionResponseOf(snapshots[1]);
    expect(response.response?.error).toMatch(/Invalid arguments/);
  });

  it('stops at the configured iteration cap instead of looping forever', async () => {
    // Every call asks for another tool — never a final answer.
    generateContentMock.mockResolvedValue(
      askFor('calculator', { operation: 'add', a: 1, b: 1 }),
    );

    const events = await collect(
      buildService({ config: { AGENT_MAX_ITERATIONS: '3' } }),
    );

    expect(generateContentMock).toHaveBeenCalledTimes(3);
    expect(events.at(-1)).toMatchObject({ type: 'error' });
    expect(events.at(-1)).toHaveProperty(
      'message',
      expect.stringContaining('3'),
    );
  });

  it('returns a tool error to the model when the tool throws', async () => {
    const failing = ToolsRegistry.from([
      {
        name: 'boom',
        description: 'always fails',
        schema: z.object({}),
        approval: 'auto',
        execute: async () => {
          throw new Error('kaput');
        },
      },
    ]);

    const snapshots = scriptGemini([
      askFor('boom', {}),
      answerWith('Recovered.'),
    ]);

    const events = await collect(buildService({ tools: failing }));

    expect(functionResponseOf(snapshots[1])).toMatchObject({
      name: 'boom',
      response: { error: 'Tool execution failed.' },
    });
    expect(events.at(-1)).toMatchObject({ type: 'done', reply: 'Recovered.' });
  });

  it('emits approval_required and executes nothing for approval tools', async () => {
    const sensitive = ToolsRegistry.from([
      {
        name: 'send_email',
        description: 'sends email',
        schema: z.object({}),
        approval: 'required',
        execute: async () => ({ output: {} }),
      },
    ]);

    generateContentMock.mockResolvedValue(askFor('send_email', {}));

    const events = await collect(buildService({ tools: sensitive }));

    expect(events.at(-1)).toMatchObject({
      type: 'approval_required',
      tool: 'send_email',
    });
    // Only ONE Gemini call: the loop stopped before executing.
    expect(generateContentMock).toHaveBeenCalledTimes(1);
  });

  it('collects document sources for the UI', async () => {
    const source: ToolSource = {
      documentId: 'doc-1',
      filename: 'handbook.md',
      chunkIndex: 2,
      snippet: 'Deploy on Fridays.',
      score: 0.9,
    };
    const docs = ToolsRegistry.from([
      {
        name: 'search_documents',
        description: 'search',
        schema: z.object({ query: z.string() }),
        approval: 'auto',
        execute: async () => ({ output: { count: 1 }, sources: [source] }),
      },
    ]);

    scriptGemini([
      askFor('search_documents', { query: 'deploys' }),
      answerWith('See handbook.md.'),
    ]);

    const events = await collect(buildService({ tools: docs }));

    expect(events.at(-1)).toMatchObject({
      type: 'done',
      sources: [expect.objectContaining({ filename: 'handbook.md' })],
    });
  });

  it('persists completed turns for the next request (short-term memory)', async () => {
    const snapshots = scriptGemini([answerWith('Hi!'), answerWith('Hi!')]);
    const service = buildService();
    const conversationId = 'conv-abcdef12';

    await collect(service, { prompt: 'Hello', conversationId });
    await collect(service, { prompt: 'Again', conversationId });

    // Second request: history (first exchange) + the new user message.
    expect(snapshots[1]).toHaveLength(3);
    expect(snapshots[1][0]).toEqual({
      role: 'user',
      parts: [{ text: 'Hello' }],
    });
    expect(snapshots[1][1]).toEqual({
      role: 'model',
      parts: [{ text: 'Hi!' }],
    });
    expect(snapshots[1][2]).toEqual({
      role: 'user',
      parts: [{ text: 'Again' }],
    });
  });

  it('keeps conversations separate', async () => {
    const snapshots = scriptGemini([answerWith('Hi!'), answerWith('Hi!')]);
    const service = buildService();

    await collect(service, {
      prompt: 'Hello',
      conversationId: 'conv-aaaa1111',
    });
    await collect(service, {
      prompt: 'Again',
      conversationId: 'conv-bbbb2222',
    });

    // The second conversation must not see the first one's history.
    expect(snapshots[1]).toHaveLength(1);
  });
});
