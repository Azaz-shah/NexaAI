import type { ConfigService } from '@nestjs/config';

/**
 * Reads a positive integer from config, falling back when the value is
 * absent or malformed. Env vars arrive as strings, so everything is
 * coerced here in one place instead of at each call site.
 */
export function intConfig(
  config: ConfigService,
  key: string,
  fallback: number,
): number {
  const raw = config.get<string>(key);
  if (raw === undefined || raw === '') {
    return fallback;
  }
  const value = Number(raw);
  return Number.isFinite(value) && value > 0 ? Math.floor(value) : fallback;
}
