import { CalculatorTool } from './calculator.tool.js';

describe('CalculatorTool', () => {
  const tool = new CalculatorTool();

  it('adds, subtracts and multiplies', async () => {
    await expect(
      tool.execute({ operation: 'add', a: 2, b: 3 }),
    ).resolves.toEqual({ output: { operation: 'add', a: 2, b: 3, result: 5 } });
    await expect(
      tool.execute({ operation: 'subtract', a: 10, b: 4 }),
    ).resolves.toMatchObject({ output: { result: 6 } });
    await expect(
      tool.execute({ operation: 'multiply', a: 6, b: 7 }),
    ).resolves.toMatchObject({ output: { result: 42 } });
  });

  it('divides', async () => {
    await expect(
      tool.execute({ operation: 'divide', a: 10, b: 4 }),
    ).resolves.toMatchObject({ output: { result: 2.5 } });
  });

  it('reports division by zero as a structured error, not a crash', async () => {
    const result = await tool.execute({ operation: 'divide', a: 1, b: 0 });
    expect(result.output).toHaveProperty('error');
    expect(result.output).not.toHaveProperty('result');
  });

  it('rejects non-finite arguments at the schema level', () => {
    expect(tool.schema.safeParse({ operation: 'add', a: NaN, b: 1 }).success).toBe(
      false,
    );
    expect(
      tool.schema.safeParse({ operation: 'power', a: 2, b: 3 }).success,
    ).toBe(false);
    expect(tool.schema.safeParse({ operation: 'add', a: 1 }).success).toBe(false);
  });

  it('exposes a valid Gemini function name and description', () => {
    expect(tool.name).toMatch(/^[a-zA-Z0-9_.:-]{1,128}$/);
    expect(tool.description.length).toBeGreaterThan(10);
    expect(tool.approval).toBe('auto');
  });
});
