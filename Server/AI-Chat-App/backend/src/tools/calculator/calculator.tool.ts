import { Injectable } from '@nestjs/common';
import { z } from 'zod';
import type { AgentTool, ToolResult } from '../interfaces/tool.js';

export const calculatorSchema = z.object({
  operation: z
    .enum(['add', 'subtract', 'multiply', 'divide'])
    .describe('The arithmetic operation to perform.'),
  a: z.number().finite().describe('First operand.'),
  b: z.number().finite().describe('Second operand.'),
});

export type CalculatorArgs = z.output<typeof calculatorSchema>;

/**
 * Pure-arithmetic tool. Division by zero is reported as a structured
 * error (not an exception) so the model can explain it instead of
 * retrying.
 */
@Injectable()
export class CalculatorTool implements AgentTool<typeof calculatorSchema> {
  readonly name = 'calculator';
  readonly description =
    'Perform basic arithmetic: addition, subtraction, multiplication and ' +
    'division. Returns the operation and its result. Division by zero ' +
    'returns an error.';
  readonly schema = calculatorSchema;
  readonly approval = 'auto' as const;

  async execute({ operation, a, b }: CalculatorArgs): Promise<ToolResult> {
    if (operation === 'divide' && b === 0) {
      return {
        output: {
          error: 'Division by zero is not defined. Use a non-zero divisor.',
        },
      };
    }

    const result = (() => {
      switch (operation) {
        case 'add':
          return a + b;
        case 'subtract':
          return a - b;
        case 'multiply':
          return a * b;
        case 'divide':
          return a / b;
      }
    })();

    if (!Number.isFinite(result)) {
      return {
        output: {
          error: `The result of ${operation}(${a}, ${b}) is not a finite number.`,
        },
      };
    }

    return { output: { operation, a, b, result } };
  }
}
