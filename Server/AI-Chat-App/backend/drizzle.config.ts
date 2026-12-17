import { defineConfig } from 'drizzle-kit';

// Drizzle Kit loads `.env` from the directory it runs in, so DATABASE_URL
// from backend/.env is available here without ConfigModule.
export default defineConfig({
  dialect: 'postgresql',
  schema: './src/db/schema.ts',
  out: './drizzle',
  dbCredentials: {
    url: process.env.DATABASE_URL!,
  },
});
