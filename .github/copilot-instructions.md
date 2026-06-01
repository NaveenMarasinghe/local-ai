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
| Local LLM | Ollama (HTTP API on local wifi hosted) |
| Database | MongoDB Atlas via Mongoose (`@nestjs/mongoose`) |
| Auth | JWT (Passport.js), bcrypt |
| Monorepo | Nx 22 workspace |

---

## Monorepo Layout

```
apps/
  api/           ← NestJS backend  (port 3000, prefix /api)
  api-e2e/       ← Jest API integration tests
  ollama-api/    ← NestJS Ollama WiFi/LAN wrapper (port 3001, prefix /api)
  ollama-api-e2e/← Jest integration tests for ollama-api
  ui/            ← React Vite frontend (port 4200)
  ui-e2e/        ← Playwright browser tests
```

All shared TypeScript paths are declared in `tsconfig.base.json`.

> **`ollama-api`** is a thin NestJS service that wraps the local Ollama daemon and exposes `POST /api/ollama/chat/stream` over WiFi/LAN. The main `api` app calls it via `OLLAMA_API_URL` — it never talks to the Ollama daemon directly.

---

## Coding Conventions

### General
- **TypeScript strict mode** is enabled. Do not use `any`; prefer explicit types or generics.
- Use `class-validator` + `class-transformer` DTOs for every incoming request body.
- Every controller method must be covered by a guard; there are no public endpoints except `/api/auth/login` and `/api/auth/register`.
- Keep modules focused: one module per domain (auth, chat, users, data-records).
- Define database schemas using `@nestjs/mongoose` decorators in `apps/api/src/app/database/schemas/`.

### Backend (NestJS)
- Place each domain under `apps/api/src/app/<domain>/`.
- Module structure: `<domain>.module.ts`, `<domain>.controller.ts`, `<domain>.service.ts`, `dto/`, `guards/`, `strategies/`.
- Use NestJS `@UseGuards(JwtAuthGuard, RolesGuard)` on every protected route.
- Streaming responses to the frontend use **Server-Sent Events (SSE)** via `@Sse()` — never WebSockets for this feature.
- Database access goes through injected Mongoose models (`@InjectModel`); raw queries are forbidden.
- All user-scoped queries **must** filter by `userId` derived from the verified JWT payload — never from user-supplied input.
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
- Every Mongoose query that touches business data **must** include a `{ userId: currentUser }` filter.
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

### Two-hop architecture
```
api (port 3000)
  └─► ollama-api (OLLAMA_API_URL, e.g. http://192.168.1.199:3001)
        └─► Ollama daemon (OLLAMA_BASE_URL, default http://localhost:11434)
```

- **`api`** calls `ollama-api` via `process.env.OLLAMA_API_URL` (e.g. `http://192.168.1.199:3001`). This IP is the WiFi/LAN address of the machine hosting `ollama-api` and changes with DHCP — always update `.env` before running.
- **`ollama-api`** forwards to the Ollama daemon via its own `process.env.OLLAMA_BASE_URL` (default `http://localhost:11434`).
- Streaming endpoint: `POST /api/ollama/chat/stream` with body `{ model, messages: [{role, content}] }`.
- Response: chunked NDJSON; each line has shape `{ message: { content: string }, done: boolean }`. Parse each chunk, emit `message.content`, complete on `done === true`.
- The `OllamaService` in `api` wraps the streamed response in an RxJS `Observable<string>` consumed by the NestJS `@Sse()` endpoint.
- Model name configurable via `process.env.OLLAMA_MODEL` (default `llama3`).
- **Never** import or call any external AI SDK (`openai`, `@anthropic-ai/sdk`, `@google/generative-ai`, etc.).

---

## Data Flow Summary

```
User message
  → React UI  (fetch + ReadableStream)
  → POST /api/chat/stream  (JWT + RBAC guard)
  → PromptSanitizationMiddleware
  → ChatService.buildContext()     (fetches user-scoped records from MongoDB)
  → OllamaService.streamChat()     (POST to ollama-api via OLLAMA_API_URL)
  → ollama-api  (POST /api/ollama/chat/stream → Ollama daemon :11434)
  → NDJSON chunks back to OllamaService → RxJS Observable<string>
  → SSE (event: delta / event: done) back to browser
  → Incremental token render in MessageBubble
```

### SSE event format
```
event: delta
data: {"token": "Hello"}

event: done
data: {"conversationId": "...", "messageId": "..."}
```

---

## Environment Variables

| Variable | Default | Description |
|----------|---------|-------------|
| `PORT` | `3000` | API server port |
| `JWT_SECRET` | — | **Required**. Min 32 chars. Never commit. |
| `JWT_EXPIRY` | `15m` | Access token lifetime |
| `MONGODB_URI` | — | **Required**. MongoDB Atlas connection string |
| `OLLAMA_API_URL` | `http://localhost:3001` | URL of the `ollama-api` NestJS wrapper (set to WiFi IP in LAN mode) |
| `OLLAMA_MODEL` | `llama3` | Model tag passed in the request to `ollama-api` |
| `ALLOWED_ORIGINS` | `http://localhost:4200` | CORS allowed origins |

Create a `.env` at the workspace root (already gitignored). The `ollama-api` app uses its own `apps/ollama-api/.env`:

| Variable | Default | Description |
|----------|---------|-------------|
| `PORT` | `3001` | `ollama-api` listen port |
| `OLLAMA_BASE_URL` | `http://localhost:11434` | Ollama daemon URL (on the same machine as `ollama-api`) |
| `OLLAMA_MODEL` | `llama3` | Default model tag |

---

## Nx Commands

```bash
# Serve all apps concurrently
npx nx run-many -t serve --projects=api,ollama-api,ui

# Serve individually
npx nx serve api          # port 3000
npx nx serve ollama-api   # port 3001
npx nx serve ui           # port 4200

# Generate a new NestJS module inside the API app
npx nx g @nx/nest:module <name> --project=api --directory=app/<name>

# Run all unit tests
npx nx run-many -t test

# Run e2e tests
npx nx e2e api-e2e
npx nx e2e ollama-api-e2e
npx nx e2e ui-e2e
```
