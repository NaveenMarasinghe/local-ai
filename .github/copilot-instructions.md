# GitHub Copilot Instructions — Local AI Dashboard

## Project Purpose
Build a secure, locally hosted AI assistant embedded in a React/NestJS web dashboard.
- **Zero data egress**: all LLM inference runs through a local Ollama instance; no calls to OpenAI, Anthropic, or any external AI API.
- **Sovereign control**: every model, embedding, and prompt stays on the local network.
- **Enterprise-grade security**: RBAC data isolation + prompt injection defence built into the API layer.

---

## Tech Stack

| Layer | Technology |
|-------|-----------|
| Frontend | React 19, Vite, TypeScript, React Router v6 |
| Backend | NestJS 11, TypeScript, Webpack |
| Local LLM | Ollama (HTTP API on `localhost:11434`) |
| Database | SQLite via Prisma ORM |
| Auth | JWT (Passport.js), bcrypt |
| Monorepo | Nx 22 workspace |

---

## Monorepo Layout

```
apps/
  api/          ← NestJS backend  (port 3000, prefix /api)
  api-e2e/      ← Jest API integration tests
  ui/           ← React Vite frontend (port 4200)
  ui-e2e/       ← Playwright browser tests
```

All shared TypeScript paths are declared in `tsconfig.base.json`.

---

## Coding Conventions

### General
- **TypeScript strict mode** is enabled. Do not use `any`; prefer explicit types or generics.
- Use `class-validator` + `class-transformer` DTOs for every incoming request body.
- Every controller method must be covered by a guard; there are no public endpoints except `/api/auth/login` and `/api/auth/register`.
- Keep modules focused: one module per domain (auth, chat, users, data-records).

### Backend (NestJS)
- Place each domain under `apps/api/src/app/<domain>/`.
- Module structure: `<domain>.module.ts`, `<domain>.controller.ts`, `<domain>.service.ts`, `dto/`, `guards/`, `strategies/`.
- Use NestJS `@UseGuards(JwtAuthGuard, RolesGuard)` on every protected route.
- Streaming responses to the frontend use **Server-Sent Events (SSE)** via `@Sse()` — never WebSockets for this feature.
- Database access goes through `PrismaService` injected into the relevant service; raw SQL is forbidden.
- Configuration (ports, secrets, Ollama URL) is loaded from environment variables via `@nestjs/config`; no hardcoded secrets.

### Frontend (React)
- Place feature code under `apps/ui/src/app/features/<feature>/`.
- Global state (auth token, user profile) lives in a React Context (`AuthContext`).
- Server state (messages, history, data records) is managed by **TanStack Query**.
- The chat stream is consumed via the `EventSource` API or `fetch` with `ReadableStream`; update the message bubble incrementally.
- Never store JWT tokens in `localStorage`; use `httpOnly` cookies via a thin `/api/auth/session` endpoint, or store only in memory with a refresh mechanism.

---

## Security Rules — Non-Negotiable

### 1. RBAC Data Isolation
- The JWT payload carries `{ sub: userId, roles: string[] }`.
- Every database query that touches business data **must** include a `WHERE userId = :currentUser` clause through the Prisma service.
- The `RolesGuard` reads `@Roles(...)` metadata and rejects requests whose JWT `roles` field does not match.
- Never trust user-supplied IDs; always derive the scoped user ID from `request.user` (the verified JWT payload).

### 2. Prompt Injection Defence
- A `PromptSanitizationMiddleware` runs before the chat controller receives any message.
- Blocked patterns (case-insensitive): `ignore (previous|all|above|prior) instructions?`, `system prompt`, `jailbreak`, `act as`, `you are now`, `disregard`, `override`, `<\|.*?\|>` (token delimiters), multi-line boundary attacks.
- If a pattern matches, return HTTP `400` with body `{ error: "PROMPT_INJECTION_DETECTED" }` — do **not** forward to Ollama.
- Log the sanitised attempt (without the raw payload) to the application logger for audit purposes.

### 3. Additional Hardening
- `@nestjs/throttler`: 30 requests / 60 seconds per IP on all routes; stricter (5 req / 30 s) on auth routes.
- `helmet()` applied globally in `main.ts`.
- CORS limited to `http://localhost:4200` in development; controlled via `ALLOWED_ORIGINS` env var.
- All DTO fields validated with `class-validator`; the global `ValidationPipe` has `whitelist: true, forbidNonWhitelisted: true`.

---

## Ollama Integration Contract

- Base URL: `process.env.OLLAMA_BASE_URL` (default `http://localhost:11434`).
- Chat endpoint: `POST /api/chat` with body `{ model, messages: [{role, content}], stream: true }`.
- The `OllamaService` pipes the chunked NDJSON response directly into the NestJS SSE `Observable`.
- Model name configurable via `process.env.OLLAMA_MODEL` (default `llama3`).
- **Never** import or call any external AI SDK (`openai`, `@anthropic-ai/sdk`, `@google/generative-ai`, etc.).

---

## Data Flow Summary

```
User message
  → React UI
  → POST /api/chat/stream  (JWT + RBAC guard)
  → PromptSanitizationMiddleware
  → ChatService.buildContext()   (fetches user-scoped records from DB)
  → OllamaService.streamChat()   (POST to local Ollama, stream=true)
  → SSE back to browser
  → Incremental text render
```

---

## Environment Variables

| Variable | Default | Description |
|----------|---------|-------------|
| `PORT` | `3000` | API server port |
| `JWT_SECRET` | — | **Required**. Min 32 chars. Never commit. |
| `JWT_EXPIRY` | `15m` | Access token lifetime |
| `DATABASE_URL` | `file:./dev.db` | Prisma SQLite path |
| `OLLAMA_BASE_URL` | `http://localhost:11434` | Local Ollama host |
| `OLLAMA_MODEL` | `llama3` | Model tag to use |
| `ALLOWED_ORIGINS` | `http://localhost:4200` | CORS allowed origins |

Create a `.env` file at the workspace root (already gitignored).

---

## Nx Commands

```bash
# Serve both apps concurrently
npx nx run-many -t serve --projects=api,ui

# Generate a new NestJS module inside the API app
npx nx g @nx/nest:module <name> --project=api --directory=app/<name>

# Run all unit tests
npx nx run-many -t test

# Run e2e tests
npx nx e2e api-e2e
npx nx e2e ui-e2e
```
