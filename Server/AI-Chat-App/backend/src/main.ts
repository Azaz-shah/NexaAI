import { NestFactory } from '@nestjs/core';
import { AppModule } from './app.module.js';

async function bootstrap() {
  const app = await NestFactory.create(AppModule);
  // Comma-separated allow-list, e.g. "http://localhost:3000,http://localhost:3002".
  // Loaded from CORS_ORIGIN in .env.
  const origins = (
    process.env.CORS_ORIGIN ??
    'http://localhost:3000,http://localhost:3002'
  )
    .split(',')
    .map((origin) => origin.trim())
    .filter(Boolean);
  app.enableCors({ origin: origins });
  await app.listen(process.env.PORT ?? 3001);
}
await bootstrap();
