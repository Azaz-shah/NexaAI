import { Module, StandardSchemaValidationPipe } from '@nestjs/common';
import { ConfigModule, ConfigService } from '@nestjs/config';
import { APP_PIPE } from '@nestjs/core';
import { DrizzleModule } from '@nestjs/drizzle';
import { join } from 'node:path';
import { drizzle } from 'drizzle-orm/node-postgres';
import { migrate } from 'drizzle-orm/node-postgres/migrator';
import { AppController } from './app.controller.js';
import { AppService } from './app.service.js';
import { ChatModule } from './chat/chat.module.js';
import { GeminiModule } from './gemini/gemini.module.js';
import { RagModule } from './rag/rag.module.js';
import { AgentsModule } from './agents/agents.module.js';

// src/app.module.ts and dist/app.module.js both sit one level below the
// project root, where the drizzle/ migrations folder lives.
const MIGRATIONS_FOLDER = join(import.meta.dirname, '..', 'drizzle');

@Module({
  imports: [
    ConfigModule.forRoot({ isGlobal: true }),
    DrizzleModule.forRootAsync({
      imports: [ConfigModule],
      useFactory: async (config: ConfigService) => {
        const db = drizzle(config.getOrThrow<string>('DATABASE_URL'));
        // Applies pending SQL migrations (including `CREATE EXTENSION vector`)
        // before the app starts serving requests.
        await migrate(db, { migrationsFolder: MIGRATIONS_FOLDER });
        return { db };
      },
      inject: [ConfigService],
    }),
    GeminiModule,
    ChatModule,
    RagModule,
    AgentsModule,
  ],
  controllers: [AppController],
  providers: [
    AppService,
    // Global so `@Body({ schema })` / `@Param('id', { schema })` are validated.
    { provide: APP_PIPE, useClass: StandardSchemaValidationPipe },
  ],
})
export class AppModule {}
