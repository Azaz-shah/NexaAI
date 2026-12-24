import { Injectable } from '@nestjs/common';
import { z } from 'zod';
import type { AgentTool, ToolResult } from '../interfaces/tool.js';

export const dateTimeSchema = z.object({
  timezone: z
    .string()
    .min(1)
    .max(64)
    .optional()
    .describe(
      'IANA timezone name, e.g. "Europe/Berlin" or "America/New_York". ' +
        'Omit to use UTC.',
    ),
});

export type DateTimeArgs = z.output<typeof dateTimeSchema>;

/** One part of the tool's structured output. */
interface DateTimeParts {
  iso: string;
  date: string;
  time: string;
  weekday: string;
  timezone: string;
}

/**
 * Current date/time, timezone-aware via `Intl`. An invalid timezone is a
 * structured error the model can relay, not a crash.
 */
@Injectable()
export class DateTimeTool implements AgentTool<typeof dateTimeSchema> {
  readonly name = 'current_datetime';
  readonly description =
    'Get the current date and time. Optionally pass an IANA timezone ' +
    '(e.g. "Asia/Tokyo"); without one the result is in UTC. Returns ISO ' +
    'timestamp, date, time and weekday.';
  readonly schema = dateTimeSchema;
  readonly approval = 'auto' as const;

  async execute({ timezone }: DateTimeArgs): Promise<ToolResult> {
    const zone = timezone ?? 'UTC';
    const now = new Date();

    let parts: DateTimeParts;
    try {
      parts = formatInZone(now, zone);
    } catch {
      return {
        output: {
          error: `Unknown timezone "${zone}". Use an IANA name such as "UTC", "Europe/London" or "Asia/Kolkata".`,
        },
      };
    }

    return { output: { ...parts, unixMs: now.getTime() } };
  }
}

function formatInZone(date: Date, timeZone: string): DateTimeParts {
  // Intl throws RangeError for an unknown IANA zone — that is our validator.
  const dateFmt = new Intl.DateTimeFormat('en-CA', {
    timeZone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  });
  const timeFmt = new Intl.DateTimeFormat('en-GB', {
    timeZone,
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hour12: false,
  });
  const weekdayFmt = new Intl.DateTimeFormat('en-GB', {
    timeZone,
    weekday: 'long',
  });

  return {
    iso: date.toISOString(),
    date: dateFmt.format(date),
    time: timeFmt.format(date),
    weekday: weekdayFmt.format(date),
    timezone: timeZone,
  };
}
