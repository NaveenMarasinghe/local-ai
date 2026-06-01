# Architecture — Local AI Dashboard

## System Overview

```
┌──────────────────────────────────────────────────────────────────────────────────┐
│                            Browser (localhost:4200)                               │
│                                                                                  │
│  ┌──────────────┐   ┌─────────────────────────────────────────────────────────┐ │
│  │  Auth Pages  │   │       Dashboard + Chat UI + Templates (admin)           │ │
│  │  (Login /    │   │  ┌──────────────┐  ┌───────────────┐  ┌──────────────┐  │ │
│  │  Register)   │   │  │  Sidebar /   │  │  Chat Panel   │  │  Templates   │  │ │
│  └──────┬───────┘   │  │  Navigation  │  │  (SSE stream) │  │  (admin UI)  │  │ │
│         │           │  └──────────────┘  └───────┬───────┘  └──────┬───────┘  │ │
│         │           └──────────────────────────── │ ──────────────── │ ─────────┘ │
└─────────┼────────────────────────────────────────│────────────────── │ ──────────┘
          │  JWT (in-memory)                        │ EventSource       │ JWT
          ▼                                         ▼                   ▼
┌──────────────────────────────────────┐           ┌─────────────────────────────────┐
│   NestJS API  (localhost:3000/api)    │           │  rag-api  (localhost:3002/api)   │
│                                      │           │                                 │
│  ┌──────────────┐  ┌───────────────┐ │           │  ┌─────────────────────────┐   │
│  │  AuthModule  │  │  ChatModule   │ │           │  │  TemplatesModule        │   │
│  │  /auth/login │  │  /chat/stream │ │           │  │  GET/POST/PUT/DELETE    │   │
│  │  /auth/reg.  │  │  (SSE)        │ │  JWT +    │  │  /api/templates         │   │
│  └──────┬───────┘  └───────┬───────┘ │  API-Key  │  └─────────────────────────┘   │
│         │                  │         │──────────►│  ┌─────────────────────────┐   │
│  ┌──────▼───────┐          │         │  (stream) │  │  RagModule              │   │
│  │  MongoDB     │◄─────────┤         │           │  │  POST /api/rag/stream   │   │
│  │  Atlas       │ scoped   │         │           │  └──────────┬──────────────┘   │
│  └──────────────┘ queries  │         │           │             │                  │
│                             │         │           │  ┌──────────▼──────────────┐   │
│                             │         │           │  │  MongoDB Atlas          │   │
│                             │         │           │  │  (templates collection) │   │
│                             │         │           │  └─────────────────────────┘   │
└─────────────────────────────┼─────────┘           └──────────── │ ────────────────┘
                              │                                    │  OLLAMA_API_URL
                              │ (legacy direct)                    │  WiFi / LAN
                              └────────────────────────────────────┘
                                                                   │
                                          ┌────────────────────────▼──────────────────┐
                                          │  ollama-api  (<WIFI_IP>:3001/api)          │
                                          │  NestJS wrapper — apps/ollama-api          │
                                          │  POST /api/ollama/chat/stream              │
                                          │  Configurable via OLLAMA_API_URL           │
                                          │  e.g. http://192.168.1.199:3001            │
                                          └───────────────────────────────────────────┘
                                                                   │ localhost
                                          ┌────────────────────────▼───────────────────┐
                                          │  Ollama daemon (:11434)                    │
                                          │  Model: llama3 / mistral                  │
                                          │  Runs entirely on-device                  │
                                          └────────────────────────────────────────────┘
```

### Two-Hop RAG Architecture

```
Browser / UI  (port 4200)
  │  JWT (in-memory)
  ├──────────────────────────────────────────────────────────────────────────────────┐
  │  Chat flow                                                                       │  Template management (admin)
  ▼                                                                                  ▼
api  (port 3000)                                                  rag-api  (port 3002)
  │  x-internal-api-key + forwarded JWT                            │  JWT only — CRUD endpoints
  ▼                                                                │  GET  /api/templates
rag-api  (port 3002)                                              │  POST /api/templates
  ├─► MongoDB Atlas (own collection: templates)                    │  PUT  /api/templates/:id
  ├─► [template.dataSources[n]]  (calls to api with JWT)           │  DELETE /api/templates/:id
  │     e.g. GET /api/records                                      ▼
  │          GET /api/conversations/:id/messages               MongoDB Atlas (templates)
  └─► POST /api/ollama/chat/stream (ollama-api)
            └─► Ollama daemon (:11434)
```

---

## Module Dependency Map

### `api` (port 3000)
```
AppModule
 ├── ConfigModule          (global, loads .env)
 ├── ThrottlerModule       (rate limiting)
 ├── MongooseModule        (MongoDB Atlas connection)
 ├── AuthModule
 │    ├── UsersModule
 │    ├── JwtModule
 │    └── PassportModule
 ├── ChatModule
 │    ├── OllamaModule      (forwards to rag-api via OLLAMA_API_URL)
 │    └── DataRecordsModule (user-scoped context)
 ├── ConversationsModule
 └── DataRecordsModule
```

### `rag-api` (port 3002)
```
AppModule (rag-api)
 ├── ConfigModule          (global, loads apps/rag-api/.env)
 ├── ThrottlerModule       (30 req / 60 s)
 ├── MongooseModule        (own Atlas connection — templates collection only)
 ├── AuthModule            (JwtStrategy shared JWT_SECRET with api)
 ├── HealthModule          (GET /api/health, GET /api/health/ready)
 ├── TemplatesModule
 │    └── TemplatesService  (Mongoose CRUD + in-process cache)
 └── RagModule
      ├── DataSourceFetcherService  (parallel JWT-forwarded calls to api)
      ├── ContextBuilderService     (token-budgeted messages[] assembly)
      └── OllamaForwarderService    (circuit-breaker + NDJSON → SSE)
```

---

## Database Schema (MongoDB Atlas / Mongoose)

### `api` schemas (`apps/api/src/app/database/schemas/`)

```typescript
// user.schema.ts
@Schema({ timestamps: true })
export class User {
  @Prop({ required: true, unique: true }) email: string;
  @Prop({ required: true })              passwordHash: string;
  @Prop({ default: 'user' })             roles: string;   // comma-separated: "user,admin"
}

// conversation.schema.ts
@Schema({ timestamps: true })
export class Conversation {
  @Prop({ type: MongooseSchema.Types.ObjectId, ref: 'User', required: true }) userId: Types.ObjectId;
  @Prop()                                                                      title?: string;
}

// message.schema.ts
@Schema({ timestamps: true })
export class Message {
  @Prop({ type: MongooseSchema.Types.ObjectId, ref: 'Conversation', required: true }) conversationId: Types.ObjectId;
  @Prop({ required: true, enum: ['user', 'assistant'] })                              role: string;
  @Prop({ required: true })                                                           content: string;
}

// data-record.schema.ts
@Schema({ timestamps: true })
export class DataRecord {
  @Prop({ type: MongooseSchema.Types.ObjectId, ref: 'User', required: true }) userId: Types.ObjectId;
  @Prop({ required: true })  title: string;
  @Prop({ required: true })  body: string;
  @Prop({ default: [] })     tags: string[];
}
```

### `rag-api` schemas (`apps/rag-api/src/app/database/schemas/`)

```typescript
// template.schema.ts
interface DataSource {
  label:             string;                    // section header in context block
  endpoint:          string;                    // relative path on api, e.g. "/api/records"
  method:            'GET' | 'POST';
  queryParams?:      Record<string, string>;    // static query string params
  bodyTemplate?:     Record<string, unknown>;   // static POST body (no user data injected)
  responseJsonPath?: string;                    // dot-path to extract from JSON response
  maxResults?:       number;                    // max items to include; default 10
}

@Schema({ timestamps: true })
export class Template {
  @Prop({ required: true })   name: string;         // e.g. "Sales Assistant"
  @Prop({ default: [] })      roles: string[];      // e.g. ["user", "admin"]
  @Prop({ required: true })   systemPrompt: string;
  @Prop({ default: [] })      dataSources: DataSource[];
  @Prop()                     model?: string;       // optional model override
  @Prop({ default: true })    active: boolean;      // soft-delete flag
}
// Indexes: { active: 1, roles: 1 }  (compound, for list queries)
```

---

## Environment Variables

### `api` (`apps/api/.env` or workspace root `.env`)

| Variable | Default | Description |
|----------|---------|-------------|
| `PORT` | `3000` | API listen port |
| `JWT_SECRET` | — | **Required.** Min 32 chars. |
| `JWT_EXPIRY` | `15m` | Access token lifetime |
| `MONGODB_URI` | — | **Required.** MongoDB Atlas URI |
| `OLLAMA_API_URL` | `http://localhost:3001` | URL of `ollama-api` wrapper |
| `OLLAMA_MODEL` | `llama3` | Fallback model tag |
| `ALLOWED_ORIGINS` | `http://localhost:4200` | CORS allowed origins |

### `ollama-api` (`apps/ollama-api/.env`)

| Variable | Default | Description |
|----------|---------|-------------|
| `PORT` | `3001` | ollama-api listen port |
| `OLLAMA_BASE_URL` | `http://localhost:11434` | Ollama daemon URL |
| `OLLAMA_MODEL` | `llama3` | Default model tag |

### `rag-api` (`apps/rag-api/.env`)

| Variable | Default | Description |
|----------|---------|-------------|
| `PORT` | `3002` | rag-api listen port |
| `JWT_SECRET` | — | **Required.** Shared with `api`. Min 32 chars. |
| `MONGODB_URI` | — | **Required.** MongoDB Atlas URI for templates collection |
| `INTERNAL_API_KEY` | — | **Required.** Secret for `x-internal-api-key` on stream endpoint |
| `API_BASE_URL` | `http://localhost:3000` | Base URL of `api` (data source calls) |
| `OLLAMA_API_URL` | `http://localhost:3001` | URL of `ollama-api` |
| `OLLAMA_MODEL` | `llama3` | Fallback model tag |
| `OLLAMA_STREAM_TIMEOUT_MS` | `120000` | Abort stream if Ollama silent (ms) |
| `ALLOWED_ORIGINS` | `http://localhost:3000,http://localhost:4200` | CORS allowed origins |
| `THROTTLE_TTL` | `60` | Throttler window in seconds |
| `THROTTLE_LIMIT` | `30` | Max requests per window per IP |
| `MAX_HISTORY_MESSAGES` | `10` | Max prior messages in context |
| `CONTEXT_TOKEN_BUDGET` | `2000` | Soft token limit; triggers truncation |
| `TEMPLATE_CACHE_TTL_MS` | `60000` | In-process template cache TTL (ms) |

### UI (`apps/ui/.env`)

| Variable | Default | Description |
|----------|---------|-------------|
| `VITE_RAG_API_BASE_URL` | `http://localhost:3002` | Base URL of `rag-api` for template calls |

---

## Auth & Security Flow

### JWT Lifecycle
```
POST /api/auth/login
  → validate credentials (bcrypt compare)
  → sign JWT { sub: userId, email, roles }
  → set httpOnly cookie OR return token in body
  → client stores token in memory (AuthContext)

Every protected request:
  → Authorization: Bearer <token>
  → JwtStrategy extracts & validates token
  → RolesGuard checks roles metadata
  → request.user = { userId, email, roles }
```

### Prompt Injection Middleware
```
Incoming POST /api/chat/stream
  → PromptSanitizationMiddleware runs first
  → Checks message.content against blocked patterns:
      - /ignore\s+(previous|all|above|prior)\s+instructions?/i
      - /system\s*prompt/i
      - /jailbreak/i
      - /act\s+as\b/i
      - /you\s+are\s+now\b/i
      - /disregard|override\b/i
      - /<\|.*?\|>/i      (token delimiters)
  → On match: HTTP 400 { error: "PROMPT_INJECTION_DETECTED" }, audit log
  → On pass:  forward to ChatController
```

### RBAC Data Isolation
```
ChatService.buildContext(userId, conversationId)
  → DataRecordModel.find({ userId })                              ← always scoped
  → ConversationModel.findOne({ _id: conversationId, userId })    ← ownership check
  → MessageModel.find({ conversationId })                         ← only after ownership verified
  → Never uses a caller-supplied userId; always from request.user.sub
```

---

## SSE Streaming Contract

### `api` chat endpoint
```
Client → POST /api/chat/stream
  Body: { conversationId: string, message: string }
  Headers: Authorization: Bearer <token>

Server → text/event-stream
  event: delta
  data: {"token": "Hello"}

  event: delta
  data: {"token": " world"}

  event: done
  data: {"conversationId": "clx...", "messageId": "clx..."}
```

### `rag-api` RAG stream endpoint
```
api → POST /api/rag/stream
  Headers:
    x-internal-api-key: <INTERNAL_API_KEY>
    Authorization: Bearer <user-jwt>
  Body: { conversationId, message, templateId, role }

rag-api → text/event-stream
  event: delta
  data: {"token": "Hello"}

  event: done
  data: {"conversationId": "...", "templateId": "...", "model": "...", "requestId": "..."}

  event: error
  data: {"error": "..."}
```

### Authentication tiers in `rag-api`

| Route pattern | Required credentials | Caller |
|---|---|---|
| `POST /api/rag/stream` | `x-internal-api-key` **+** Bearer JWT | `api` only |
| `* /api/templates/**` | Bearer JWT only | UI or `api` |
| `GET /api/health*` | None | Any |

---

## Frontend Feature Structure

```
apps/ui/src/app/
  features/
    auth/
      LoginPage.tsx
      RegisterPage.tsx
      AuthContext.tsx
      useAuth.ts
    chat/
      ChatPage.tsx
      MessageList.tsx
      MessageBubble.tsx
      ChatInput.tsx
      useStreamChat.ts       ← SSE hook
      conversationApi.ts
    dashboard/
      DashboardLayout.tsx
    templates/               ← NEW (admin only)
      index.ts
      TemplatesPage.tsx      ← list view with create/edit/delete
      TemplateFormPage.tsx   ← create + edit form (shared)
      components/
        DataSourceEditor.tsx ← dynamic list of data source fields
        TemplateTable.tsx
        DeleteConfirmDialog.tsx
      hooks/
        useTemplates.ts      ← TanStack Query: list
        useTemplate.ts       ← TanStack Query: single
        useCreateTemplate.ts ← mutation
        useUpdateTemplate.ts ← mutation
        useDeleteTemplate.ts ← mutation
      api/
        templates.api.ts     ← axios calls to VITE_RAG_API_BASE_URL
        templates.types.ts   ← Template, DataSource TS types
      Sidebar.tsx
      ConversationList.tsx
    data-records/
      DataRecordsPage.tsx
      DataRecordForm.tsx
  shared/
    api/
      httpClient.ts          ← axios instance with auth interceptor
    components/
      ProtectedRoute.tsx
      LoadingSpinner.tsx
```

---

## RAG Data Flow

```
User message
  → React UI  (fetch + ReadableStream)
  → POST /api/chat/stream  (JWT + RBAC guard)
  → PromptSanitizationMiddleware  (api)
  → ChatService  (api)
  → POST /api/rag/stream  (x-internal-api-key + forwarded JWT)
  → ApiKeyAuthMiddleware  (rag-api)
  → PromptSanitizationMiddleware  (rag-api)
  → JwtVerification  (rag-api)
  → RagService.stream()
       ├─ TemplatesService.findById()      → rag-api MongoDB (templates)
       ├─ DataSourceFetcherService          → parallel calls to api with JWT
       │    └─ GET/POST {API_BASE_URL}/...  → api RBAC enforces userId scoping
       ├─ ContextBuilderService             → messages[] with token budget
       └─ OllamaForwarderService            → POST ollama-api/api/ollama/chat/stream
  → NDJSON chunks → SSE (event: delta / event: done) → browser
  → Incremental token render in MessageBubble
```

### Context assembly order
1. `system` — `template.systemPrompt`
2. `system` — aggregated data context blocks (one `[CONTEXT: label]...[/CONTEXT]` per source)
3. `user`/`assistant` — conversation history (last `MAX_HISTORY_MESSAGES`, oldest first)
4. `user` — current user message

### Token budget truncation order (lowest priority first)
1. Oldest history messages
2. Excess data source items (from last source backwards)
3. System prompt — **never truncated**

---

## Ollama API — WiFi / LAN Access

The `ollama-api` app (`apps/ollama-api/`) is a thin NestJS service that wraps the local Ollama daemon and exposes it over the network. It runs on **port 3001** and is reachable from other devices on the same WiFi/LAN.

| Setting | Default | Override |
|---------|---------|----------|
| Service listen port | `3001` | `PORT` env var in `apps/ollama-api` |
| Ollama daemon URL | `http://localhost:11434` | `OLLAMA_BASE_URL` in `apps/ollama-api` |
| Client connection URL | `http://192.168.1.199:3001` | `OLLAMA_API_URL` in `apps/api` `.env` |

> **IP is not fixed.** Set `OLLAMA_API_URL` in the API's `.env` to whatever LAN address the machine hosting `ollama-api` is currently assigned.

### Quick smoke-test over WiFi
```bash
curl -X POST http://<WIFI_IP>:3001/api/ollama/chat/stream \
  -H "Content-Type: application/json" \
  -H "Accept: text/event-stream" \
  --no-buffer \
  -d '{"model":"llama3","messages":[{"role":"user","content":"ping"}]}'
```

---

## Rate Limiting Tiers

| Service | Route group | Limit | Window |
|---------|-------------|-------|--------|
| `api` | `/api/auth/*` | 5 requests | 30 s |
| `api` | All other routes | 30 requests | 60 s |
| `rag-api` | All routes | 30 requests | 60 s |

Limits enforced by `@nestjs/throttler` per IP. Configurable via `THROTTLE_TTL` / `THROTTLE_LIMIT` env vars in `rag-api`.

---

## `rag-api` Module Structure

```
apps/rag-api/
  src/
    main.ts                              ← bootstrap: helmet, CORS, global pipes, graceful shutdown
    app/
      app.module.ts                      ← MongooseModule.forRootAsync (rag-api's own connection)
      database/
        schemas/
          template.schema.ts
      health/
        health.controller.ts             ← GET /api/health, GET /api/health/ready
        health.module.ts
        health.service.ts                ← probes MongoDB + api + ollama-api
      templates/
        templates.controller.ts          ← CRUD (JWT-guarded; write routes admin-only)
        templates.module.ts
        templates.service.ts             ← Mongoose CRUD + in-process cache
        dto/
          create-template.dto.ts
          update-template.dto.ts
      rag/
        rag.controller.ts                ← POST /api/rag/stream
        rag.module.ts
        rag.service.ts                   ← orchestrator: template → fetch → build → stream
        dto/
          rag-stream.dto.ts
        middleware/
          api-key-auth.middleware.ts     ← validates x-internal-api-key (stream endpoint only)
          prompt-sanitization.middleware.ts
        services/
          data-source-fetcher.service.ts ← parallel JWT-forwarded calls to api
          context-builder.service.ts     ← messages[] with token budget
          ollama-forwarder.service.ts    ← circuit-breaker + NDJSON → SSE pipe
```
