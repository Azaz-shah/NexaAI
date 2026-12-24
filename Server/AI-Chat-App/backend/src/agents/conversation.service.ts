import { Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type { Content } from '@google/genai';
import { intConfig } from '../common/config.js';

/** One conversation's short-term memory: one entry per conversation id. */
interface Conversation {
  /** Gemini-format history, including functionCall/functionResponse parts. */
  turns: Content[][];
  updatedAt: number;
}

/**
 * Short-term conversation state for the agent (in-memory, per the agreed
 * design). This is deliberately SEPARATE from long-term memory: entries
 * expire, are capped, and are lost on restart — nothing here is a durable
 * user record. Swapping this for a Postgres-backed implementation later
 * only requires changing this class; `AgentLoopService` depends only on
 * its `get`/`save` surface.
 *
 * History is stored as whole turns (a user message plus everything the
 * model and tools produced for it) so trimming never splits a
 * functionCall from its functionResponse.
 */
@Injectable()
export class ConversationService {
  private readonly store = new Map<string, Conversation>();
  private readonly maxTurns: number;
  private readonly ttlMs: number;

  constructor(config: ConfigService) {
    this.maxTurns = intConfig(config, 'AGENT_HISTORY_MAX_TURNS', 20);
    this.ttlMs = intConfig(config, 'AGENT_HISTORY_TTL_MS', 30 * 60 * 1000);
  }

  /** Returns the stored history for `conversationId`, or [] when new/expired. */
  get(conversationId: string | undefined): Content[][] {
    if (!conversationId) {
      return [];
    }
    const entry = this.store.get(conversationId);
    if (!entry) {
      return [];
    }
    if (Date.now() - entry.updatedAt > this.ttlMs) {
      this.store.delete(conversationId);
      return [];
    }
    return entry.turns;
  }

  /** Appends one completed turn, dropping the oldest beyond the cap. */
  save(conversationId: string | undefined, turn: Content[]): void {
    if (!conversationId || turn.length === 0) {
      return;
    }
    const entry = this.store.get(conversationId);
    const turns = entry?.turns ?? [];
    turns.push(turn);
    while (turns.length > this.maxTurns) {
      turns.shift();
    }
    this.store.set(conversationId, { turns, updatedAt: Date.now() });
    this.sweep();
  }

  /** Drops conversations idle past the TTL; bounds the map's size. */
  private sweep(): void {
    const now = Date.now();
    for (const [id, entry] of this.store) {
      if (now - entry.updatedAt > this.ttlMs) {
        this.store.delete(id);
      }
    }
  }
}
