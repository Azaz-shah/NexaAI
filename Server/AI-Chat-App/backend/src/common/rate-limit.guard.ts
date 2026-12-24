import {
  CanActivate,
  ExecutionContext,
  HttpException,
  HttpStatus,
  Injectable,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type { Request } from 'express';
import { intConfig } from './config.js';

interface Window {
  hits: number[];
}

/**
 * Sliding-window rate limiter, in memory (single-instance deployments).
 *
 * Defaults: AGENT_RATE_LIMIT_MAX requests per AGENT_RATE_LIMIT_WINDOW_MS
 * window, per client IP. Keyed by IP so one client cannot exhaust the
 * budget of everyone else. Counters reset on restart — acceptable for
 * this project's scale; swap for a Redis-backed guard when horizontal
 * scaling arrives.
 */
@Injectable()
export class RateLimitGuard implements CanActivate {
  private readonly windows = new Map<string, Window>();
  private readonly max: number;
  private readonly windowMs: number;

  constructor(config: ConfigService) {
    this.max = intConfig(config, 'AGENT_RATE_LIMIT_MAX', 30);
    this.windowMs = intConfig(config, 'AGENT_RATE_LIMIT_WINDOW_MS', 60_000);
  }

  canActivate(context: ExecutionContext): boolean {
    const request = context.switchToHttp().getRequest<Request>();
    const key = request.ip ?? 'unknown';
    const now = Date.now();

    const window = this.windows.get(key) ?? { hits: [] };
    window.hits = window.hits.filter((t) => now - t < this.windowMs);

    if (window.hits.length >= this.max) {
      this.windows.set(key, window);
      throw new HttpException(
        'Too many agent requests. Please slow down and try again shortly.',
        HttpStatus.TOO_MANY_REQUESTS,
      );
    }

    window.hits.push(now);
    this.windows.set(key, window);
    this.sweep(now);
    return true;
  }

  /** Bounds map size so idle IPs do not leak memory. */
  private sweep(now: number): void {
    if (this.windows.size < 10_000) {
      return;
    }
    for (const [key, window] of this.windows) {
      if (window.hits.every((t) => now - t >= this.windowMs)) {
        this.windows.delete(key);
      }
    }
  }
}
