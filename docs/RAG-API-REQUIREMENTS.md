# RAG API — Requirements

> A dedicated **Retrieval-Augmented Generation** microservice (`apps/rag-api`, port 3002).  
> It owns the **Template** domain (schema, CRUD endpoints, MongoDB connection) and orchestrates template-driven, role-aware data fetching through `api`'s existing REST endpoints before streaming to `ollama-api`.

---

## 1. Purpose & Motivation

`rag-api` receives a chat request (with a `templateId` and `role`) from `api`, loads the
template from its own MongoDB collection, calls the data endpoints defined in the template
(on `api`, with the forwarded user JWT), aggregates the responses into a structured context,
and streams the enriched prompt to `ollama-api`.

**Ownership boundaries:**
- `rag-api` owns: Template schema, Template CRUD API, context building, Ollama forwarding.
- `api` owns: user auth, conversations, messages, data records, business data endpoints.
- Role-scoped data filtering stays in `api` — enforced by its existing guards when `rag-api` forwards the JWT.

```
Browser / UI  (port 4200)
  │  JWT (in-memory)
  ├──────────────────────────────────────────────────────────────────────────┐
  │  Chat flow                                                               │  Template management (admin)
  ▼                                                                          ▼
api  (port 3000)                                              rag-api  (port 3002)
  │  x-internal-api-key + forwarded JWT                        │  JWT only — CRUD endpoints
  ▼                                                            │  GET  /api/templates
rag-api  (port 3002)   ← NEW                                  │  POST /api/templates
  ├─► MongoDB Atlas (own collection: templates)                │  PUT  /api/templates/:id
  ├─► [template.dataSources[n]]  (calls to api with JWT)       │  DELETE /api/templates/:id
  │     e.g. GET /api/records                                  ▼
  │          GET /api/conversations/:id/messages           MongoDB Atlas (templates)
  └─► POST /api/ollama/chat/stream (ollama-api)
            └─► Ollama daemon (:11434)
```

---

## 2. Template Domain (owned by `rag-api`)

### A · Template Schema (`apps/rag-api/src/app/database/schemas/template.schema.ts`)

```typescript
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
class Template {
  name:         string;     // human-readable name, e.g. "Sales Assistant"
  roles:        string[];   // roles permitted to use this template, e.g. ["user","admin"]
  systemPrompt: string;     // Ollama system prompt injected as first message
  dataSources:  DataSource[]; // ordered list of api endpoints to call for context
  model?:       string;     // optional model override (admin-managed)
  active:       boolean;    // soft-delete; inactive templates return 404 to callers
}
```

### B · Templates API (`apps/rag-api` — exposed on port 3002)

All routes protected by `JwtAuthGuard`. Management routes additionally require `@Roles('admin')`.

| Method   | Path                           | Guard                            | Description                              |
|----------|--------------------------------|----------------------------------|------------------------------------------|
| `GET`    | `/api/templates`               | `JwtAuthGuard`                   | List active templates for caller's role  |
| `GET`    | `/api/templates/:id`           | `JwtAuthGuard`                   | Fetch a single template by ID            |
| `POST`   | `/api/templates`               | `JwtAuthGuard + @Roles('admin')` | Create a template                        |
| `PUT`    | `/api/templates/:id`           | `JwtAuthGuard + @Roles('admin')` | Update a template                        |
| `DELETE` | `/api/templates/:id`           | `JwtAuthGuard + @Roles('admin')` | Soft-delete (`active: false`)            |

- `GET /api/templates` filters by `template.roles` containing any of the caller's roles (from JWT).
- `GET /api/templates/:id` returns `404` if `active: false` or if the caller's roles do not intersect `template.roles`.
- `api` and the UI call these endpoints directly using the user's JWT — no `x-internal-api-key` required for template CRUD (it is only required for the streaming endpoint).

---

## 3. Functional Requirements (rag-api)

### FR-01 · Authentication Routing
`rag-api` exposes two security tiers depending on the route:

| Route pattern          | Required credentials                          | Caller      |
|------------------------|-----------------------------------------------|-------------|
| `POST /api/rag/stream` | `x-internal-api-key` header **+** Bearer JWT  | `api` only  |
| `*  /api/templates/**` | Bearer JWT only (no API key)                  | UI or `api` |
| `GET /api/health*`     | None                                          | Any         |

- `ApiKeyAuthMiddleware` applies **only** to `/api/rag/stream`; template and health routes are excluded.
- The JWT must be valid (signed with `JWT_SECRET`) on every non-health route.
- Requests to `/api/rag/stream` without a valid `x-internal-api-key` are rejected `401` before JWT processing.

### FR-02 · JWT Forwarding
- `api` passes the original user JWT in the `Authorization: Bearer <token>` header when calling `rag-api`.
- `rag-api` validates this JWT locally (shared `JWT_SECRET`) to extract `{ sub: userId, roles }`.
- The same JWT is forwarded unchanged when `rag-api` calls back to `api` for template and data — `api`'s own guards enforce role-scoped filtering. `rag-api` never re-interprets or overrides role logic.
- **Never** accept `userId` or `roles` from the request body.

### FR-03 · Template Retrieval
- Query `rag-api`'s own MongoDB for `Template.findById(templateId)`.
- Return `404` if the template does not exist, is `active: false`, or if the caller's roles (from JWT) do not intersect `template.roles`.
- Do not fall back to a default template on any failure — the caller must supply a valid `templateId`.
- Cache Mongoose results in-process for `TEMPLATE_CACHE_TTL_MS` (default `60_000` ms); invalidate the cache entry on `404` or after a write (create/update/delete).

### FR-04 · Data Source Execution
- For each entry in `template.dataSources`, call `{API_BASE_URL}{dataSource.endpoint}` with:
  - `Authorization: Bearer <forwarded-jwt>` — `api` enforces role-scoped filtering.
  - `dataSource.queryParams` merged into the query string.
  - `dataSource.bodyTemplate` as the JSON body for `POST` sources.
- Execute all data source calls **in parallel** (`Promise.allSettled`).
- For each settled result:
  - **Fulfilled**: extract data using `dataSource.responseJsonPath` (dot-path, default root); take up to `dataSource.maxResults` items.
  - **Rejected / non-2xx**: log a warning with `dataSource.label` and the status; continue with an empty array for that source (graceful degradation — one failed source does not abort the request).
- Never inject dynamic user data (userId, user input) into `queryParams` or `bodyTemplate` — `api`'s JWT-scoped endpoints already scope the data correctly.

### FR-05 · Context Building
- Build the `messages[]` array for Ollama in this order:
  1. **`system` role** — `template.systemPrompt`.
  2. **`system` role** — aggregated data context block (one block per data source, see format below).
  3. **`user`/`assistant` turns** — conversation history from `api` (last `MAX_HISTORY_MESSAGES`, oldest first).
  4. **`user` role** — the current user message.
- Context block format per data source:
  ```
  [CONTEXT: <dataSource.label>]
  <serialised item 1>
  <serialised item 2>
  ...
  [/CONTEXT]
  ```
- Token budget: if estimated token count exceeds `CONTEXT_TOKEN_BUDGET`, truncate in this priority (lowest first): oldest history messages → excess data source items (from last source backwards) → never truncate system prompt.
- Model: use `template.model` if set; otherwise `OLLAMA_MODEL` env var.

### FR-06 · Ollama API Forwarding
- POST `{ model, messages }` to `{OLLAMA_API_URL}/api/ollama/chat/stream`.
- Stream NDJSON response back to `api` as **Server-Sent Events**:
  ```
  event: delta
  data: {"token":"Hello"}

  event: done
  data: {"conversationId":"...","templateId":"...","model":"...","requestId":"..."}

  event: error
  data: {"error":"..."}
  ```
- Timeout: abort and emit `event: error` if no chunk received within `OLLAMA_STREAM_TIMEOUT_MS`.

### FR-07 · Prompt Injection Defence
- `PromptSanitizationMiddleware` runs on every inbound request before FR-02.
- Blocked patterns (case-insensitive):
  - `ignore\s+(previous|all|above|prior)\s+instructions?`
  - `system\s+prompt`
  - `jailbreak`
  - `act\s+as` / `you\s+are\s+now`
  - `disregard` / `override`
  - `<\|.*?\|>` (token delimiters)
  - Three or more consecutive newlines containing instruction keywords
- Return `400` with `{ "error": "PROMPT_INJECTION_DETECTED" }` on match.
- Log: timestamp, `requestId`, `userIdHash` (SHA-256 of userId), matched pattern name — **never** log raw content.

### FR-08 · Health & Readiness
- `GET /api/health` — public, no auth. Returns `{ status: "ok", uptime, version }`.
- `GET /api/health/ready` — checks MongoDB connectivity, `api` reachability, and `ollama-api` reachability; returns `503` if any dependency is unavailable.
  ```json
  { "mongodb": "up", "api": "up", "ollamaApi": "up" }
  ```
- Both endpoints bypass `ApiKeyAuthMiddleware`, JWT check, and throttler.

### FR-09 · API Contract

**Request** (sent by `api`):
```
POST /api/rag/stream
x-internal-api-key: <INTERNAL_API_KEY>
Authorization: Bearer <user-jwt>
Content-Type: application/json

{
  "conversationId": "string (MongoId)",
  "message":        "string (1–4000 chars)",
  "templateId":     "string (MongoId)",
  "role":           "string (informational only — rag-api derives authoritative role from JWT)"
}
```

> `role` in the body is used only for logging/observability. `rag-api` always uses the role from the verified JWT, never from the body.

**Response**: `text/event-stream` (SSE as in FR-06).

---

## 4. UI — Templates Management Feature

### Overview
An admin-only section in the existing React UI (`apps/ui`) for creating, editing, and deleting templates. Non-admin users cannot see or access the route.

### Routes

| Path                   | Component           | Guard           | Description                        |
|------------------------|---------------------|-----------------|------------------------------------|
| `/templates`           | `TemplatesPage`     | admin role only | List all active templates           |
| `/templates/new`       | `TemplateFormPage`  | admin role only | Create a new template               |
| `/templates/:id/edit`  | `TemplateFormPage`  | admin role only | Edit an existing template           |

- Non-admin users navigating to any `/templates/*` route are redirected to `/dashboard`.
- All routes are lazy-loaded; add to the existing React Router config.

### `TemplatesPage` — List View
- Fetches `GET {RAG_API_BASE_URL}/api/templates` with the user's JWT.
- Displays a table: **Name**, **Roles**, **Model**, **Data Sources** (count), **Active**, **Actions**.
- **Create** button (top-right) navigates to `/templates/new`.
- Per-row **Edit** and **Delete** actions.
- Delete triggers an inline confirmation before calling `DELETE /api/templates/:id`; on success removes the row optimistically via TanStack Query `invalidateQueries`.

### `TemplateFormPage` — Create / Edit Form
- On edit: fetches `GET {RAG_API_BASE_URL}/api/templates/:id` to pre-populate.
- Fields:
  - **Name** — text input, required.
  - **Roles** — multi-select or comma-separated input (`user`, `admin`, …).
  - **System Prompt** — textarea, required.
  - **Model** — optional text input (leave blank to use server default).
  - **Data Sources** — dynamic list; each entry has:
    - Label, Endpoint (relative path on `api`, e.g. `/api/records`), Method (`GET`/`POST`), Query Params (key-value editor), Max Results (number).
    - Add / Remove buttons per entry; drag to reorder.
- **Save** calls `POST /api/templates` (create) or `PUT /api/templates/:id` (edit).
- On success: navigate back to `/templates` and invalidate the templates query.
- Client-side validation mirrors server DTOs: name required, at least one role, system prompt required, each data source must have label and endpoint.

### API Layer (`apps/ui/src/app/features/templates/api/templates.api.ts`)
- All calls go to `RAG_API_BASE_URL` (Vite env var `VITE_RAG_API_BASE_URL`, default `http://localhost:3002`).
- Attach `Authorization: Bearer <token>` from `AuthContext` on every request.
- Use TanStack Query for server state:
  - `useTemplates()` — `GET /api/templates`
  - `useTemplate(id)` — `GET /api/templates/:id`
  - `useCreateTemplate()` — `POST /api/templates` mutation
  - `useUpdateTemplate()` — `PUT /api/templates/:id` mutation
  - `useDeleteTemplate()` — `DELETE /api/templates/:id` mutation

### UI Environment Variable

| Variable                | Default                   | Description                              |
|-------------------------|---------------------------|------------------------------------------|
| `VITE_RAG_API_BASE_URL` | `http://localhost:3002`   | Base URL of `rag-api` for template calls |

Add to `apps/ui/.env` (already gitignored).

---

## 5. Non-Functional Requirements

### NFR-01 · Security
- MongoDB connection scoped to the `templates` collection only — no access to `api`'s user or business data.
- `helmet()` applied globally.
- CORS restricted to `ALLOWED_ORIGINS` env var; no wildcard.
- Global `ValidationPipe` with `whitelist: true, forbidNonWhitelisted: true, transform: true`.
- `dataSource.endpoint` values are treated as opaque strings combined with `API_BASE_URL`; validate that the resolved URL starts with `API_BASE_URL` before making the call (SSRF protection).
- No user-supplied data injected into `dataSource.queryParams` or `bodyTemplate`.
- Dependencies pinned; `npm audit` runs in CI.

### NFR-02 · Rate Limiting
- `@nestjs/throttler`: **30 req / 60 s** per IP on all routes.
- Throttle limits configurable via `THROTTLE_TTL` / `THROTTLE_LIMIT`.

### NFR-03 · Performance
- Template Mongoose query: P95 **< 20 ms** (indexed `_id` lookup, in-process cache on repeat).
- All data source calls in parallel: P95 **< 300 ms** (assumes `api` local/LAN).
- First `delta` SSE event: **< 600 ms** from request receipt (excluding Ollama inference).
- Context build: **< 50 ms** (pure CPU).
- Ollama stream timeout: `OLLAMA_STREAM_TIMEOUT_MS` (default `120_000` ms).

### NFR-04 · Reliability
- **Circuit breaker** on `ollama-api` calls: open after 5 consecutive failures, half-open after 30 s.
- **Graceful degradation**: individual data source failures produce empty context sections, not request failures (FR-04).
- If the template fetch fails: propagate the failure — do not proceed without a template.
- Graceful shutdown: complete in-flight SSE streams before exiting on `SIGTERM`.

### NFR-05 · Observability
- Structured JSON logs per request: `requestId`, `userIdHash`, `templateId`, `role`, `model`, `dataSourceCount`, `dataSourceFailures`, `estimatedTokens`, `durationMs`.
- `x-request-id` UUID assigned on every request; echoed in `event: done` payload and response headers.
- Individual data source call durations logged at `DEBUG` level.

### NFR-06 · Scalability
- **Stateless** for streaming: no in-process conversation state.
- MongoDB indexes required on `Template`: `{ active: 1, roles: 1 }` for list queries; `_id` index is default.
- Template in-process cache (`TEMPLATE_CACHE_TTL_MS`) reduces repeated DB hits under load; cache is invalidated on every write.
- Future: Redis shared cache for templates across replicas.

### NFR-07 · Testability
- Unit tests: `TemplateService` (Mongoose model mocked), `DataSourceFetcherService`, `ContextBuilderService`, `PromptSanitizationMiddleware`, `OllamaForwarderService`.
- Integration tests (Jest + Supertest + `@nestjs/testing`): happy path, missing API key, invalid JWT, injection attempt, template not found (`404`), role mismatch on template, single data source failure, template CRUD (admin vs non-admin).
- **80% line coverage** minimum.
- Mongoose calls mocked with `@nestjs/testing` + in-memory MongoDB (`mongodb-memory-server`); all HTTP calls to `api` and `ollama-api` mocked with `nock` or `jest.spyOn`.

---

## 6. Module Structure

```
apps/rag-api/
  src/
    main.ts                              ← bootstrap: helmet, CORS, global pipes, graceful shutdown
    app/
      app.module.ts                      ← MongooseModule.forRootAsync (rag-api's own connection)
      database/
        schemas/
          template.schema.ts             ← Mongoose schema (§2-A)
      health/
        health.controller.ts             ← GET /api/health, GET /api/health/ready
        health.module.ts
        health.service.ts                ← probes MongoDB + api + ollama-api
      templates/
        templates.controller.ts          ← CRUD endpoints (§2-B); JWT-guarded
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
          rag-stream.dto.ts              ← { conversationId, message, templateId, role }
        middleware/
          api-key-auth.middleware.ts     ← validates x-internal-api-key (stream endpoint only)
          prompt-sanitization.middleware.ts
        services/
          data-source-fetcher.service.ts ← parallel JWT-forwarded calls to api endpoints
          context-builder.service.ts     ← assembles messages[] with token budget
          ollama-forwarder.service.ts    ← POSTs to ollama-api + circuit breaker + SSE pipe

# No template-related changes required in apps/api/

apps/ui/
  src/app/
    features/
      templates/                          ← NEW (admin only)
        index.ts
        TemplatesPage.tsx                 ← list view with create/edit/delete actions
        TemplateFormPage.tsx              ← create + edit form (shared)
        components/
          DataSourceEditor.tsx            ← dynamic list of data source fields
          TemplateTable.tsx               ← table with actions
          DeleteConfirmDialog.tsx
        hooks/
          useTemplates.ts                 ← TanStack Query: list
          useTemplate.ts                  ← TanStack Query: single
          useCreateTemplate.ts            ← mutation
          useUpdateTemplate.ts            ← mutation
          useDeleteTemplate.ts            ← mutation
        api/
          templates.api.ts                ← axios calls to VITE_RAG_API_BASE_URL
          templates.types.ts              ← Template, DataSource TS types
    app.tsx                               ← add /templates routes (lazy, admin guard)
```

---

## 7. Environment Variables

### `apps/rag-api/.env`

| Variable                  | Default                              | Description                                                    |
|---------------------------|--------------------------------------|----------------------------------------------------------------|
| `PORT`                    | `3002`                               | rag-api listen port                                            |
| `JWT_SECRET`              | —                                    | **Required**. Shared with `api`. Min 32 chars.                 |
| `MONGODB_URI`             | —                                    | **Required**. MongoDB Atlas URI for the templates collection   |
| `INTERNAL_API_KEY`        | —                                    | **Required**. Secret for `x-internal-api-key` on stream endpoint |
| `API_BASE_URL`            | `http://localhost:3000`              | Base URL of `api` (all data source calls forward JWT here)     |
| `OLLAMA_API_URL`          | `http://localhost:3001`              | URL of `ollama-api` (WiFi IP in LAN mode)                      |
| `OLLAMA_MODEL`            | `llama3`                             | Fallback model tag when template has no `model` field          |
| `OLLAMA_STREAM_TIMEOUT_MS`| `120000`                             | Abort stream if Ollama is silent for this many ms              |
| `ALLOWED_ORIGINS`         | `http://localhost:3000,http://localhost:4200` | CORS allowed origins (comma-separated)               |
| `THROTTLE_TTL`            | `60`                                 | Throttler window in seconds                                    |
| `THROTTLE_LIMIT`          | `30`                                 | Max requests per window per IP                                 |
| `MAX_HISTORY_MESSAGES`    | `10`                                 | Max prior messages to include in context                       |
| `CONTEXT_TOKEN_BUDGET`    | `2000`                               | Soft token limit; triggers context truncation when exceeded    |
| `TEMPLATE_CACHE_TTL_MS`   | `60000`                              | In-process template cache TTL in milliseconds                  |

---

## 8. Data Flow

```
POST /api/rag/stream  (from api)
  │
  ├─ ApiKeyAuthMiddleware         → reject missing/invalid x-internal-api-key (401)
  ├─ PromptSanitizationMiddleware → reject injection patterns (400)
  ├─ JwtVerification              → validate Bearer token, extract userId + roles
  ├─ ThrottlerGuard               → rate limit by IP
  │
  └─ RagController.stream(dto, userId, roles)
       │
       └─ RagService.stream(dto, userId, roles)
            │
            ├─ TemplatesService.findById(templateId, roles)
            │    └─ Template.findById()  ← rag-api's own MongoDB
            │         role check: template.roles ∩ caller.roles must be non-empty
            │
            ├─ DataSourceFetcherService.fetchAll(template.dataSources, jwt)
            │    └─ Promise.allSettled([
            │         GET {API_BASE_URL}/api/records          (jwt forwarded → api RBAC)
            │         GET {API_BASE_URL}/api/products?active=true  (jwt forwarded → api RBAC)
            │         ...all dataSources in parallel
            │       ])
            │       → api enforces userId-scoped filtering on each endpoint
            │
            ├─ ContextBuilderService.build(template.systemPrompt, fetchedData,
            │                              conversationHistory, dto.message)
            │    └─ enforce CONTEXT_TOKEN_BUDGET → messages[]
            │
            └─ OllamaForwarderService.stream(model, messages)
                 ├─ CircuitBreaker.fire(POST {OLLAMA_API_URL}/api/ollama/chat/stream)
                 └─ NDJSON chunks → SSE delta → SSE done → end

GET/POST/PUT/DELETE /api/templates  (from api or UI directly)
  │
  ├─ JwtVerification   → validate Bearer token
  ├─ RolesGuard        → admin-only for write operations
  └─ TemplatesController → TemplatesService → rag-api MongoDB
```

---

## 9. Out of Scope (v1)

- Embedding-based semantic / vector search — future `rag-api` v2.
- Conversation/message persistence — `api` owns that; `rag-api` never writes to `api`'s collections.
- Template versioning — `active` flag is the only lifecycle control.
- gRPC or WebSocket transport — HTTP/SSE suffices for the LAN-local use case.
- Per-template rate limiting — global IP throttle is sufficient for v1.
- `rag-api` having any endpoints that write to `api`'s database — all persistence flows through `api`.
