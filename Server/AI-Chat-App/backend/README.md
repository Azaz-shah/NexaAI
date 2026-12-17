# Nexa AI — RAG Chat Backend

A NestJS backend for the Nexa AI chat app with **Retrieval-Augmented Generation (RAG)**: users upload documents (PDF / Markdown / TXT) through the UI, the server parses, chunks, embeds and indexes them in PostgreSQL + pgvector, and every chat question is grounded in the most relevant passages with **inline citations** back to the source document.

Built with [NestJS](https://docs.nestjs.com), [Drizzle ORM](https://orm.drizzle.team) (via [`@nestjs/drizzle`](https://docs.nestjs.com/data/drizzle)), [pgvector](https://github.com/pgvector/pgvector) and the [Google Gemini API](https://ai.google.dev).

---

## Table of contents

1. [How RAG works in this project](#how-rag-works-in-this-project)
2. [Architecture](#architecture)
3. [Tech stack and why](#tech-stack-and-why)
4. [Data model](#data-model)
5. [Ingestion pipeline](#ingestion-pipeline)
6. [Retrieval and chat flow](#retrieval-and-chat-flow)
7. [API reference](#api-reference)
8. [Frontend integration](#frontend-integration)
9. [Setup and running](#setup-and-running)
10. [Database and migrations](#database-and-migrations)
11. [Configuration reference](#configuration-reference)
12. [Testing](#testing)
13. [Troubleshooting](#troubleshooting)
14. [Project structure](#project-structure)

---

## How RAG works in this project

**Without RAG** (what this project had originally): a stateless `POST /chat` that forwarded the prompt straight to Gemini. The model had no memory of your files and could not answer questions about them.

**With RAG** (what is implemented now):

1. **Index time** — a file uploaded in the UI is parsed into text, split into overlapping chunks, embedded with Gemini embeddings, and stored in Postgres alongside its metadata.
2. **Query time** — each chat prompt is embedded with the *same* model, the most similar chunks are retrieved by cosine similarity, and they are injected into the prompt as a numbered `<context>` block.
3. **Answer time** — Gemini answers *grounded* in that context and cites passages as `[1]`, `[2]`, … The API returns both the reply and the `sources[]` array so the UI can show clickable citation chips with a snippet, filename and relevance score.

If nothing relevant is indexed (or retrieval fails entirely), the chat degrades gracefully to a normal, non-grounded answer instead of erroring.

---

## Architecture

```
┌─────────────────────────── Next.js client (port 3000) ───────────────────────────┐
│  chat.tsx ── Library drawer ── documents.tsx (upload / list / delete)           │
│     │                    │                                                       │
│     │  POST /chat        │  POST/GET/DELETE /documents                           │
└─────┼────────────────────┼───────────────────────────────────────────────────────┘
      │                    │
      ▼                    ▼
┌──────────────────────── NestJS backend (port 3001) ─────────────────────────────┐
│                                                                                 │
│  ChatController ──► ChatService ──► RetrievalService ──► EmbeddingsService       │
│        │                                │                    │                 │
│        │                                │                    ▼                 │
│        │                                │              GeminiService            │
│        │                                │           (embedContent /             │
│        │                                │          generateContent)             │
│        ▼                                ▼                                       │
│  Gemini (answer)              PostgreSQL + pgvector (port 5433)                 │
│                               documents  +  chunks (HNSW cosine index)          │
│                                                                                 │
│  DocumentsController ──► DocumentsService ──► file-parser ──► chunking           │
│                                             ──► EmbeddingsService ──► Drizzle    │
└─────────────────────────────────────────────────────────────────────────────────┘
```

**Ingestion (write path):** `POST /documents` → `file-parser` (PDF via `unpdf`, MD/TXT as plain text) → `chunking` (paragraph-aware, word-boundary fallback, overlap) → `EmbeddingsService` (batched, retried) → Drizzle insert into `documents` + `chunks`.

**Retrieval (read path):** `POST /chat` → embed the prompt → pgvector cosine-distance query (HNSW index, top-K, min-score filter) → numbered `<context>` block → Gemini with RAG system instructions → `{ reply, sources[] }`.

---

## Tech stack and why

| Choice | Reason |
|---|---|
| **PostgreSQL + pgvector** | Chunks and their embeddings live next to your relational data; cosine similarity with an **HNSW** index is fast and needs no extra vector DB service. |
| **Drizzle ORM v1 (rc) + `@nestjs/drizzle`** | First-party Nest integration, TypeScript-first schema, and SQL-level control for the `vector` column and `<=>` cosine operator. |
| **Gemini `gemini-embedding-001`** | Same provider as chat, so no extra account/SDK. Output truncated to **768 dimensions** (`outputDimensionality`) — Google's recommended sizes are 768/1536/3072; 768 keeps storage and index small. |
| **`gemini-2.5-flash`** (default chat model) | Fast, cheap, strong instruction-following for grounded answers with citations. |
| **`unpdf`** | Pure-JS PDF text extraction — no native binaries, works everywhere Node runs. |
| **Zod schemas** | Request validation (`prompt`, UUID params) with Standard Schema, no decorator metadata. |
| **Vitest** | Unit tests beside the code (`*.spec.ts`), e2e in `test/`. |
| **Docker Compose (pgvector/pg17)** | Reproducible local database; migrations run automatically at app startup. |

---

## Data model

Defined in [`src/db/schema.ts`](src/db/schema.ts):

### `documents` — one row per uploaded file

| Column | Type | Notes |
|---|---|---|
| `id` | uuid PK | generated |
| `filename` | varchar(255) | original file name |
| `mime_type` | varchar(100) | e.g. `application/pdf` |
| `size_bytes` | integer | upload size |
| `chunk_count` | integer | how many chunks were indexed |
| `created_at` | timestamptz | default `now()` |

### `chunks` — text pieces with their embedding vectors

| Column | Type | Notes |
|---|---|---|
| `id` | uuid PK | generated |
| `document_id` | uuid FK → `documents.id` | `ON DELETE CASCADE` (deleting a doc removes its chunks) |
| `chunk_index` | integer | zero-based position in the document |
| `content` | text | the chunk text |
| `embedding` | `vector(768)` | **must match `EMBEDDING_DIMENSIONS`** |

**Index:** `chunks_embedding_idx` — HNSW on `embedding` using `vector_cosine_ops` (cosine distance `<=>`).

> ⚠️ Changing `EMBEDDING_DIMENSIONS` (or the embedding model's output size) requires a new migration **and** re-uploading every document, because the column type is baked into the schema.

---

## Ingestion pipeline

Implemented in [`src/rag/`](src/rag/):

### 1. Parse — `file-parser.ts`
- **PDF** → `unpdf` extracts text page by page.
- **Markdown / TXT** (and any other text-like type) → decoded as UTF-8.
- Unsupported binary types are rejected with a clear error.

### 2. Chunk — `chunking.ts`
- Paragraph-aware splitting: breaks on blank lines first, then falls back to word boundaries so words are never cut in half.
- Defaults: **800 characters** per chunk with **150 characters** of overlap (`RAG_CHUNK_SIZE`, `RAG_CHUNK_OVERLAP`).
- Overlap keeps meaning continuous across chunk boundaries so a fact straddling two chunks is still retrievable.

### 3. Embed — `embeddings.service.ts`
- `gemini-embedding-001` via `models.embedContent`, task type `RETRIEVAL_DOCUMENT` for files and `RETRIEVAL_QUERY` for questions (Google's recommended separation).
- Batched calls (**50 texts per request**) to stay within API limits.
- **3 attempts with exponential backoff** on 429 / 5xx errors.
- `outputDimensionality: 768` on every call.

### 4. Store — `documents.service.ts`
- Inserts the `documents` row, then bulk-inserts its chunks with their vectors in one transaction.
- The `chunk_count` is updated after indexing.
- Deleting a document cascades to all of its chunks.

---

## Retrieval and chat flow

Implemented in [`src/rag/retrieval.service.ts`](src/rag/retrieval.service.ts) and [`src/chat/chat.service.ts`](src/chat/chat.service.ts):

1. **Empty-corpus shortcut** — if `documents` is empty, skip the embedding API call entirely and answer without context.
2. **Embed the prompt** — `RETRIEVAL_QUERY` task type, same model/dimensions as ingestion.
3. **Similarity search** — cosine distance (`embedding <=> $vector`) ordered ascending, limited to `RAG_TOP_K` (default **5**), joined with `documents` to get filenames.
4. **Score filter** — distance is converted to similarity (`score = 1 - distance`) and rows below `RAG_MIN_SCORE` (default **0.3**) are dropped, so irrelevant files don't pollute the answer.
5. **Prompt assembly** — retrieved passages become a numbered block:

   ```
   <context>
   [1] handbook.pdf (part 3)
   <chunk text>

   ---

   [2] notes.md (part 1)
   <chunk text>
   </context>

   Question: <prompt>
   ```

   The system prompt gains `RAG_INSTRUCTIONS`: base the answer on the context, cite with `[1]`/`[2]`, admit when the documents don't cover the question, and never invent citations.
6. **Graceful degradation** — any retrieval failure is logged as a warning and the request continues as a plain chat (empty `sources[]`); only Gemini failures surface as HTTP errors.
7. **Response mapping** — each source becomes a `ChatSource` with a **240-character snippet** for UI previews.

---

## API reference

Base URL: `http://localhost:3001` (configurable via `PORT`; browser access is restricted by `CORS_ORIGIN`).

### `POST /chat` — RAG-enabled chat

```http
POST /chat
Content-Type: application/json

{ "prompt": "What does the handbook say about vacation policy?" }
```

```json
{
  "reply": "According to the handbook, employees accrue … [1]",
  "sources": [
    {
      "documentId": "0f3a…",
      "filename": "handbook.pdf",
      "chunkIndex": 3,
      "snippet": "Vacation policy: full-time employees accrue 1.25 days per month…",
      "score": 0.71
    }
  ]
}
```

- `prompt`: 1–8000 characters (Zod-validated).
- `sources`: **empty array** when nothing relevant was indexed — the answer is then ungrounded.
- `score`: cosine similarity in `[-1, 1]`; higher is closer to the question.

### `POST /documents` — upload & index a file

```http
POST /documents
Content-Type: multipart/form-data

file=@notes.md
```

- Field name must be **`file`**.
- Max size **10 MiB**; supported: **PDF, Markdown, TXT**.
- Returns `201 Created` with the document summary:

```json
{
  "id": "9c1e…",
  "filename": "notes.md",
  "mimeType": "text/markdown",
  "sizeBytes": 4821,
  "chunkCount": 7,
  "createdAt": "2026-12-15T16:00:00.000Z"
}
```

### `GET /documents` — list indexed documents

Returns `DocumentSummary[]` (same shape as above).

### `DELETE /documents/:id` — remove a document

Deletes the document and all of its chunks (cascade). Returns `200` with an empty body; `400` on a non-UUID id.

---

## Frontend integration

In [`Client/my-app`](../../../Client/my-app):

| File | Role |
|---|---|
| [`app/lib/api.ts`](../../../Client/my-app/app/lib/api.ts) | Shared `API_URL` (`NEXT_PUBLIC_CHAT_API_URL` or `http://localhost:3001`), `Source`/`DocumentInfo` types, `apiFetch` helper that surfaces server error messages. |
| [`app/components/documents.tsx`](../../../Client/my-app/app/components/documents.tsx) | Document manager: drag-and-drop/click upload with progress, indexed-file list (name, size, chunk count, date), delete button. |
| [`app/components/chat.tsx`](../../../Client/my-app/app/components/chat.tsx) | Chat UI with a **Library** button that opens the document drawer, and **source chips** under each answer — expand a chip to see the snippet, filename, part number and score. |

---

## Setup and running

### Prerequisites

- Node.js 20+ (tested on Node 24)
- Docker Desktop (for the local Postgres + pgvector)
- A Google Gemini API key ([get one here](https://aistudio.google.com/apikey))

### 1. Start the database

From the **repo root** (`D:\NexaAI`):

```bash
docker compose up -d
docker compose ps     # nexaai-postgres should be "healthy"
```

This runs `pgvector/pgvector:pg17` as container **`nexaai-postgres`** on **localhost:5433** with user/password/db all `nexaai` (data persisted in the `nexaai-pgdata` volume).

> The mapped port is **5433** because a native Windows PostgreSQL service commonly occupies 5432 — see [Troubleshooting](#troubleshooting).

### 2. Configure the backend

```bash
cd Server/AI-Chat-App/backend
cp .env.example .env
# then edit .env and set GEMINI_API_KEY
```

### 3. Run the backend

```bash
npm install
npm run start:dev     # watch mode; migrations run automatically at startup
```

The API is now on `http://localhost:3001`. Startup applies any pending Drizzle migrations (creates the `drizzle` schema, tables, vector extension and HNSW index).

### 4. Run the frontend

```bash
cd Client/my-app
npm install
npm run dev           # http://localhost:3000
```

Then open the app, click **Library**, upload a file, and ask a question about it.

---

## Database and migrations

Drizzle Kit manages the schema:

| Script | Purpose |
|---|---|
| `npm run db:generate` | Generate a migration from schema changes into [`drizzle/`](drizzle/) |
| `npm run db:migrate` | Apply pending migrations manually |
| `npm run db:push` | Push the schema directly (dev convenience) |

- **Migrations also run automatically at app startup** (`migrate()` inside `DrizzleModule.forRootAsync`), so a fresh `docker compose up` + `npm run start:dev` is enough.
- The initial migration ([`drizzle/20261215112515_cultured_blue_shield/migration.sql`](drizzle/20261215112515_cultured_blue_shield/migration.sql)) includes `CREATE EXTENSION IF NOT EXISTS vector;`, both tables and the HNSW index.
- Schema changes go through `src/db/schema.ts` → `db:generate` → commit the generated folder.

---

## Configuration reference

All variables live in [`.env`](.env) (see [`.env.example`](.env.example)):

| Variable | Default | Purpose |
|---|---|---|
| `GEMINI_API_KEY` | — | **Required.** Google AI Studio API key. |
| `GEMINI_MODEL` | `gemini-2.5-flash` | Chat model. |
| `EMBEDDING_MODEL` | `gemini-embedding-001` | Embedding model; output size must match `EMBEDDING_DIMENSIONS` (768) in `src/db/schema.ts`. |
| `DATABASE_URL` | `postgresql://nexaai:nexaai@localhost:5433/nexaai` | Postgres connection string. |
| `RAG_TOP_K` | `5` | Max chunks retrieved per prompt. |
| `RAG_MIN_SCORE` | `0.3` | Minimum cosine similarity for a chunk to count as context. Raise to be stricter, lower to be looser. |
| `RAG_CHUNK_SIZE` | `800` | Chunk size in characters (affects new uploads only). |
| `RAG_CHUNK_OVERLAP` | `150` | Overlap between consecutive chunks, in characters. |
| `PORT` | `3001` | Backend port. |
| `CORS_ORIGIN` | `http://localhost:3000` | Origin allowed to call the API from the browser. |
| `NEXT_PUBLIC_CHAT_API_URL` | `http://localhost:3001` | *(Frontend)* backend base URL. |

**Tuning tips**
- Answers cite too much noise → raise `RAG_MIN_SCORE` (e.g. `0.5`) or lower `RAG_TOP_K`.
- Answers miss details → raise `RAG_TOP_K`, or re-upload with a smaller `RAG_CHUNK_SIZE` for finer-grained retrieval.
- Changing chunking/embedding settings only affects **new uploads**; re-upload existing files to re-index them.

---

## Testing

```bash
npm test          # unit tests (Vitest) — beside the code as *.spec.ts
npm run test:e2e  # e2e tests in test/
npm run test:cov  # coverage
```

Current suite: **30 unit tests + 4 e2e tests, all passing.**

What's covered:

| Area | Tests |
|---|---|
| `GeminiService` | client creation, error mapping to HTTP exceptions |
| `ChatService` | RAG prompt assembly, source citation mapping, retrieval-failure degradation, Gemini error handling |
| `ChatController` | request validation / response contract |
| `chunking` | paragraph splits, word-boundary fallback, overlap behaviour |
| `DocumentsService` | ingestion flow, listing, deletion cascade |
| e2e (`test/app.e2e-spec.ts`) | full HTTP routes with the Drizzle token **overridden to a DB-less mock** (`'DrizzleModuleOptions'` → `{ db: dbMock }`), so e2e runs without Postgres or Gemini |

Linting: `npm run lint` (oxlint, type-aware). Note: type-aware linting may fail locally with a `tsgolint.exe` spawn error on some Windows setups — plain `npx oxlint src/ test/` works as a fallback.

---

## Troubleshooting

**`password authentication failed for user "nexaai"` (SQLSTATE 28P01)**
Two Postgres servers are fighting over port 5432 — almost always a native Windows/Linux PostgreSQL service alongside the Docker container. The backend then authenticates against the *native* server, which has no `nexaai` user.
- This project already maps Docker to **5433** (`docker-compose.yml`) and `DATABASE_URL` points there.
- Verify with `netstat -ano | findstr :5432` (or `docker compose ps` + `netstat -ano | findstr :5433`).

**`EADDRINUSE :::3001`**
A previous backend/watch process is still running. Kill it:
`Get-CimInstance Win32_Process | Where-Object { $_.CommandLine -like "*start:dev*" } | ForEach-Object { Stop-Process -Id $_.ProcessId -Force }`

**Backend exits at boot with a DB error**
Docker isn't running or the container isn't healthy yet — start it with `docker compose up -d` from the repo root and wait for `healthy`.

**Migration errors about folder format**
Only Drizzle v1-style migration folders (timestamped folder containing `migration.sql`) are accepted by the runtime migrator. Regenerate with `npm run db:generate`.

**Uploads rejected**
- Field name must be `file`.
- Max 10 MiB.
- Only PDF / Markdown / TXT are parsed.

**Answers ignore my documents**
- Check `GET /documents` — is the file indexed (`chunkCount > 0`)?
- Scores below `RAG_MIN_SCORE` are dropped; lower it temporarily to see what's being retrieved.
- Re-upload after changing `RAG_CHUNK_*` settings (existing rows aren't re-chunked).

---

## Project structure

```
backend/
├── drizzle.config.ts                  # Drizzle Kit config (reads DATABASE_URL)
├── drizzle/                           # generated migrations
│   └── 20261215112515_cultured_blue_shield/migration.sql
├── src/
│   ├── app.module.ts                  # Drizzle + startup migrate(), Gemini + RAG modules
│   ├── main.ts                        # bootstrap, CORS, PORT
│   ├── db/
│   │   └── schema.ts                  # documents + chunks tables, EMBEDDING_DIMENSIONS
│   ├── gemini/
│   │   ├── gemini.service.ts          # single GoogleGenAI client, chat + embed, error mapping
│   │   └── gemini.module.ts
│   ├── rag/
│   │   ├── file-parser.ts             # PDF (unpdf) / MD / TXT → text
│   │   ├── chunking.ts                # paragraph-aware chunking with overlap
│   │   ├── embeddings.service.ts      # batched, retried embedContent calls
│   │   ├── documents.service.ts       # ingest / list / delete (transactional)
│   │   ├── retrieval.service.ts       # cosine top-K + min-score filtering
│   │   ├── documents.controller.ts    # POST/GET/DELETE /documents
│   │   └── rag.module.ts
│   └── chat/
│       ├── chat.service.ts            # RAG-augmented prompt → Gemini → { reply, sources }
│       ├── chat.controller.ts         # POST /chat
│       └── chat.dto.ts                # Zod schema, ChatSource, ChatResponse
├── test/
│   └── app.e2e-spec.ts                # DB-less e2e (Drizzle token overridden)
└── .env.example                       # all configuration, documented
```

Repo root:

```
D:\NexaAI\
├── docker-compose.yml                 # pgvector/pg17 → nexaai-postgres on port 5433
├── Client/my-app/                     # Next.js chat UI (Library drawer + source chips)
└── Server/AI-Chat-App/backend/        # this NestJS RAG backend
```

---

## License

Nest is [MIT licensed](https://github.com/nestjs/nest/blob/master/LICENSE).
