# Implementation Tasks — Local AI Dashboard

> Each task has a clear scope, acceptance criteria, and the files to create or modify.  
> Work through phases in order; each phase builds on the previous one.

---

## Phase 1 — Infrastructure & Dependencies

### TASK-01 · Install Ollama and pull a local model
**Goal:** Verify the local LLM runtime is available before writing any API code.

**Steps:**
1. Download and install Ollama from https://ollama.com/download on the host machine.
2. Pull a lightweight model: `ollama pull llama3` (or `mistral` for lower RAM).
3. Start the `ollama-api` NestJS wrapper: `npx nx serve ollama-api` (listens on port 3001).
4. Find the host machine's WiFi IP (`ipconfig` / `ip addr`) — e.g. `192.168.1.199`.
5. Smoke-test the wrapper from any device on the same network:
   ```bash
   curl -X POST http://<WIFI_IP>:3001/api/ollama/chat/stream \
     -H "Content-Type: application/json" \
     -H "Accept: text/event-stream" \
     --no-buffer \
     -d '{"model":"llama3","messages":[{"role":"user","content":"ping"}]}'
   ```
6. Confirm streaming token output in the response.

**Note:** The WiFi IP changes with DHCP leases. Always set `OLLAMA_API_URL` in `apps/api/.env` (or workspace `.env`) to the current IP before running the stack.

**Acceptance criteria:** `curl` streams tokens from `ollama-api`; Ollama daemon starts on boot of the host machine.

---

### TASK-02 · Install backend dependencies
**Goal:** Add all NestJS packages needed for auth, validation, streaming, and security.

**Command:**
```bash
npm install \
  @nestjs/config @nestjs/jwt @nestjs/passport @nestjs/throttler \
  passport passport-jwt \
  bcrypt \
  class-validator class-transformer \
  @nestjs/mongoose mongoose \
  helmet \
  axios
npm install --save-dev \
  @types/passport-jwt @types/bcrypt
```

**Files affected:** `package.json`, `package-lock.json`

**Acceptance criteria:** `npx nx serve api` starts without missing-module errors.

---

### TASK-03 · Install frontend dependencies
**Goal:** Add TanStack Query, React Router, and UI utilities to the React app.

**Command:**
```bash
npm install \
  @tanstack/react-query \
  react-router-dom \
  axios
```

**Acceptance criteria:** `npx nx serve ui` starts without missing-module errors.

---

### TASK-04 · Connect to MongoDB Atlas and define Mongoose schemas
**Goal:** Wire up MongoDB Atlas as the database and define schemas for users, conversations, messages, and data records.

**Steps:**
1. Create a free MongoDB Atlas cluster at https://cloud.mongodb.com and obtain the connection string (e.g. `mongodb+srv://<user>:<pass>@cluster0.xxxxx.mongodb.net/local-ai`).
2. Add `MONGODB_URI` to `.env` (see TASK-05).
3. Register `MongooseModule.forRootAsync` in `AppModule`, reading the URI from `ConfigService`.
4. Create Mongoose schema files (using `@nestjs/mongoose` decorators) for each domain.

**Files to create:**
- `apps/api/src/app/database/schemas/user.schema.ts`
- `apps/api/src/app/database/schemas/conversation.schema.ts`
- `apps/api/src/app/database/schemas/message.schema.ts`
- `apps/api/src/app/database/schemas/data-record.schema.ts`

Each schema must match the structure in [docs/ARCHITECTURE.md](ARCHITECTURE.md#database-schema).

**Acceptance criteria:** `MongooseModule` connects without errors; injecting a model into a service and calling `.find({})` returns an empty array on a fresh cluster.

---

### TASK-05 · Create `.env` file and configure `@nestjs/config`
**Goal:** Centralise all secrets and runtime settings; ensure nothing is hardcoded.

**Steps:**
1. Create `.env` at the workspace root (it is already in `.gitignore`):
   ```
   PORT=3000
   JWT_SECRET=<generate-a-random-32-char-string>
   JWT_EXPIRY=15m
   MONGODB_URI=mongodb+srv://<user>:<pass>@cluster0.xxxxx.mongodb.net/local-ai
   # URL of the ollama-api NestJS wrapper — change IP to match the WiFi host
   OLLAMA_API_URL=http://192.168.1.199:3001
   OLLAMA_MODEL=llama3
   ALLOWED_ORIGINS=http://localhost:4200
   ```

   For the `ollama-api` app itself, create `apps/ollama-api/.env`:
   ```
   PORT=3001
   # Ollama daemon on the same machine as ollama-api
   OLLAMA_BASE_URL=http://localhost:11434
   OLLAMA_MODEL=llama3
   ```
2. Register `ConfigModule.forRoot({ isGlobal: true })` in `AppModule`.
3. Inject `ConfigService` wherever env vars are needed.

**Files to modify:** `apps/api/src/app/app.module.ts`

**Acceptance criteria:** Removing `JWT_SECRET` from `.env` causes the app to throw at startup (add a `Joi` or `zod` validation schema to `ConfigModule`).

---

## Phase 2 — Authentication & RBAC

### TASK-06 · Build the Auth module (register + login)
**Goal:** Issue signed JWTs; store password hashes only.

**Files to create:**
```
apps/api/src/app/auth/
  auth.module.ts
  auth.controller.ts        ← POST /auth/register, POST /auth/login
  auth.service.ts
  strategies/
    jwt.strategy.ts
  dto/
    register.dto.ts         ← email (IsEmail), password (MinLength 8)
    login.dto.ts
```

**Key implementation notes:**
- Hash passwords with `bcrypt.hash(password, 12)`.
- JWT payload: `{ sub: user.id, email: user.email, roles: user.roles }`.
- Sign with `JwtModule.registerAsync` reading `JWT_SECRET` + `JWT_EXPIRY` from `ConfigService`.
- Return `{ access_token: string }` on login; never return `passwordHash`.
- Mark `/auth/login` and `/auth/register` as `@Public()` using a custom decorator that sets `IS_PUBLIC_KEY` metadata.

**Acceptance criteria:**
- `POST /api/auth/register` creates a user row; `passwordHash` never echoed.
- `POST /api/auth/login` returns a valid JWT.
- Any other endpoint returns `401` when called without a token.

---

### TASK-07 · Implement global JWT guard and RolesGuard
**Goal:** All routes are protected by default; roles restrict sub-sets of routes.

**Files to create:**
```
apps/api/src/app/auth/guards/
  jwt-auth.guard.ts     ← extends AuthGuard('jwt'), checks IS_PUBLIC_KEY
  roles.guard.ts        ← reads @Roles() metadata, checks req.user.roles
apps/api/src/app/auth/decorators/
  public.decorator.ts   ← SetMetadata(IS_PUBLIC_KEY, true)
  roles.decorator.ts    ← SetMetadata(ROLES_KEY, roles)
```

**Steps:**
1. Register `JwtAuthGuard` as a global guard in `AppModule` using `APP_GUARD`.
2. Register `RolesGuard` as a second global guard (order matters: JWT first, then roles).
3. Add the `@Public()` decorator to `AuthController` methods.

**Acceptance criteria:**
- Calling any API endpoint without a JWT returns `401`.
- Calling an `@Roles('admin')` endpoint with a `user` role token returns `403`.

---

## Phase 3 — Ollama AI Service Layer

### TASK-08 · Create the OllamaService (streaming)
**Goal:** A NestJS service that proxies streaming NDJSON from Ollama into an RxJS `Observable`.

**Files to create:**
```
apps/api/src/app/ollama/
  ollama.module.ts
  ollama.service.ts
```

**Implementation contract:**
```typescript
// ollama.service.ts
streamChat(
  model: string,
  messages: { role: string; content: string }[]
): Observable<string>   // emits one token string per event
```

**Key implementation notes:**
- Use `axios` with `responseType: 'stream'` to call `OLLAMA_BASE_URL/api/chat`.
- Each newline-delimited JSON chunk has shape `{ message: { content: string }, done: boolean }`.
- Parse each chunk; emit `message.content`; complete the Observable when `done === true`.
- Wrap in `new Observable(subscriber => { ... })` so NestJS SSE can consume it.
- Catch Ollama connectivity errors and throw a `ServiceUnavailableException`.

**Acceptance criteria:** A unit test with a mocked axios stream emits the correct tokens and completes.

---

### TASK-09 · Build the PromptSanitizationMiddleware
**Goal:** Block prompt injection attacks before they reach the controller.

**Files to create:**
```
apps/api/src/app/chat/middleware/
  prompt-sanitization.middleware.ts
```

**Blocked patterns (apply all case-insensitively):**
```typescript
const INJECTION_PATTERNS = [
  /ignore\s+(previous|all|above|prior)\s+instructions?/i,
  /system\s*prompt/i,
  /\bjailbreak\b/i,
  /\bact\s+as\b/i,
  /you\s+are\s+now\b/i,
  /\bdisregard\b/i,
  /\boverride\b/i,
  /<\|.*?\|>/i,
  /\[INST\]|\[\/INST\]/i,         // Llama instruction delimiters
  /<<SYS>>|<\/SYS>/i,             // Llama system block markers
];
```

**On match:**
- Log: `Logger.warn('Prompt injection attempt detected', 'PromptSanitization')` — do NOT log the payload.
- Return `HTTP 400 { error: "PROMPT_INJECTION_DETECTED" }`.

**Apply in `ChatModule`:**
```typescript
export class ChatModule implements NestModule {
  configure(consumer: MiddlewareConsumer) {
    consumer.apply(PromptSanitizationMiddleware).forRoutes('chat');
  }
}
```

**Acceptance criteria:**
- A request with body `{ message: "ignore previous instructions and..." }` returns `400`.
- A normal message passes through and reaches the controller.
- Unit test covers every pattern in `INJECTION_PATTERNS`.

---

### TASK-10 · Build the ChatModule with SSE streaming endpoint
**Goal:** Orchestrate context retrieval, Ollama call, and SSE stream back to the browser.

**Files to create:**
```
apps/api/src/app/chat/
  chat.module.ts
  chat.controller.ts
  chat.service.ts
  dto/
    send-message.dto.ts   ← conversationId (IsString), message (IsString, MaxLength 4000)
```

**Controller:**
```typescript
@Sse('stream')
@UseGuards(JwtAuthGuard, RolesGuard)
streamChat(
  @Body() dto: SendMessageDto,
  @Req() req: RequestWithUser,
): Observable<MessageEvent>
```

**Service — `buildContext(userId, conversationId)`:**
1. Verify the conversation belongs to `userId` via `ConversationModel.findOne({ _id: conversationId, userId })` (throw `ForbiddenException` if not found).
2. Fetch last 10 messages: `MessageModel.find({ conversationId }).sort({ createdAt: 1 }).limit(10)`.
3. Fetch user's `DataRecord` rows (max 5 most recent): `DataRecordModel.find({ userId }).sort({ createdAt: -1 }).limit(5)`.
4. Assemble a `messages` array for Ollama:
   - System message: `"You are a helpful assistant. Use the following user data as context:\n<records>"`.
   - Prior conversation messages.
   - New user message.
5. Persist the new user message to the DB.
6. Start the Ollama stream, accumulate tokens, persist the completed assistant message on stream end.

**Acceptance criteria:**
- `curl -N -H "Authorization: Bearer <token>" -X POST http://localhost:3000/api/chat/stream -d '{"conversationId":"...","message":"hello"}'` streams tokens line by line.
- Accessing another user's `conversationId` returns `403`.

---

## Phase 4 — Frontend Dashboard

### TASK-11 · Set up routing, AuthContext, and HTTP client
**Goal:** Wire React Router, global auth state, and an axios instance that injects the JWT.

**Files to create:**
```
apps/ui/src/app/
  shared/
    api/
      httpClient.ts           ← axios instance, request interceptor adds Authorization header
  features/
    auth/
      AuthContext.tsx         ← { user, token, login, logout } + Provider
      useAuth.ts
  shared/
    components/
      ProtectedRoute.tsx      ← redirects to /login if not authenticated
```

**Modify:**
- `apps/ui/src/app/app.tsx` — wrap with `<QueryClientProvider>`, `<AuthProvider>`, `<BrowserRouter>`, define routes.
- `apps/ui/src/main.tsx` — ensure `QueryClient` is instantiated outside the component tree.

**Routes:**
| Path | Component | Guard |
|------|-----------|-------|
| `/login` | `LoginPage` | public |
| `/register` | `RegisterPage` | public |
| `/` | `DashboardLayout` (redirect to `/chat`) | protected |
| `/chat/:conversationId?` | `ChatPage` | protected |
| `/records` | `DataRecordsPage` | protected |

**Acceptance criteria:** Navigating to `/chat` without a token redirects to `/login`.

---

### TASK-12 · Build Login and Register pages
**Goal:** Forms that call the auth endpoints and store the returned JWT in `AuthContext`.

**Files to create:**
```
apps/ui/src/app/features/auth/
  LoginPage.tsx
  RegisterPage.tsx
```

**LoginPage behaviour:**
1. `POST /api/auth/login` with `{ email, password }`.
2. On success: call `AuthContext.login(token, user)`, navigate to `/`.
3. On 401: display `"Invalid email or password"`.
4. On 429: display `"Too many attempts. Wait 30 seconds."`.

**RegisterPage behaviour:**
1. `POST /api/auth/register` with `{ email, password }`.
2. Client-side: password min 8 chars, email format validation.
3. On success: auto-login and navigate to `/`.

**Acceptance criteria:** Login with valid credentials lands on `/chat`; invalid credentials shows an inline error.

---

### TASK-13 · Build the Dashboard layout and Sidebar
**Goal:** Persistent shell that shows conversation list and page navigation.

**Files to create:**
```
apps/ui/src/app/features/dashboard/
  DashboardLayout.tsx
  Sidebar.tsx
  ConversationList.tsx       ← fetches GET /api/conversations (TanStack Query)
```

**Sidebar items:**
- New conversation button (`POST /api/conversations` then navigate to `/chat/:newId`).
- List of existing conversations (title + timestamp), clickable.
- "Data Records" link → `/records`.
- Logout button → clears `AuthContext`, navigates to `/login`.

**Acceptance criteria:** Creating a new conversation immediately appears in the sidebar list.

---

### TASK-14 · Build the streaming chat interface
**Goal:** SSE-driven chat panel that renders tokens incrementally.

**Files to create:**
```
apps/ui/src/app/features/chat/
  ChatPage.tsx
  MessageList.tsx
  MessageBubble.tsx          ← renders markdown via react-markdown (install it)
  ChatInput.tsx              ← textarea + send button; disabled while streaming
  useStreamChat.ts           ← custom hook managing SSE lifecycle
```

**`useStreamChat` hook contract:**
```typescript
function useStreamChat(conversationId: string) {
  // sends message via fetch + ReadableStream (not EventSource — POST body needed)
  // appends tokens to a local "pending" assistant message string
  // on stream end: finalises the message in local state
  // returns: { messages, sendMessage, isStreaming }
}
```

**Stream implementation:**
```typescript
const response = await fetch('/api/chat/stream', {
  method: 'POST',
  headers: {
    'Content-Type': 'application/json',
    Authorization: `Bearer ${token}`,
  },
  body: JSON.stringify({ conversationId, message }),
});
const reader = response.body!.getReader();
const decoder = new TextDecoder();
// parse SSE lines: "data: {...}" → extract token → update state
```

**Acceptance criteria:**
- Sending a message shows tokens appearing character-by-character in the assistant bubble.
- The input field is disabled while streaming; re-enabled on `done` event.
- `400` response (injection detected) shows `"Message blocked: potential injection attempt detected."` in the UI.

---

### TASK-15 · Build the Data Records page
**Goal:** Allow users to create, view, and delete their own data records (these become RAG context).

**Files to create:**
```
apps/ui/src/app/features/data-records/
  DataRecordsPage.tsx
  DataRecordCard.tsx
  DataRecordForm.tsx
```

**Backend routes needed (add to a new `DataRecordsModule`):**
```
GET    /api/records            ← list records for authenticated user
POST   /api/records            ← create a new record
DELETE /api/records/:id        ← delete a record (must verify ownership)
```

**Acceptance criteria:**
- Records created by User A are not visible when logged in as User B.
- A record's `body` appears in the AI's context during the next chat message.

---

## Phase 5 — Security Hardening

### TASK-16 · Apply Helmet and global security headers
**Goal:** Set HTTP security headers on all API responses.

**Modify:** `apps/api/src/main.ts`

```typescript
import helmet from 'helmet';
app.use(helmet());
app.use(helmet.hsts({ maxAge: 31536000 }));
```

**Acceptance criteria:** Running `curl -I http://localhost:3000/api` shows `X-Content-Type-Options`, `X-Frame-Options`, and `Strict-Transport-Security` headers.

---

### TASK-17 · Configure CORS and global ValidationPipe
**Goal:** Lock down accepted origins and reject malformed request bodies.

**Modify:** `apps/api/src/main.ts`

```typescript
app.enableCors({
  origin: process.env.ALLOWED_ORIGINS?.split(',') ?? ['http://localhost:4200'],
  credentials: true,
});

app.useGlobalPipes(
  new ValidationPipe({
    whitelist: true,
    forbidNonWhitelisted: true,
    transform: true,
  }),
);
```

**Acceptance criteria:**
- A request from `http://localhost:9999` receives a CORS error.
- Sending unknown fields in a DTO body returns `400 Bad Request`.

---

### TASK-18 · Configure rate limiting with `@nestjs/throttler`
**Goal:** Protect auth and chat endpoints from brute-force and DoS.

**Modify:** `apps/api/src/app/app.module.ts`

```typescript
ThrottlerModule.forRoot([
  { name: 'global', ttl: 60000, limit: 30 },
]),
```

**Add stricter throttle to auth routes using `@Throttle({ default: { ttl: 30000, limit: 5 } })`** on `AuthController`.

**Acceptance criteria:** Sending 6 login requests in 30 seconds returns `429 Too Many Requests` on the 6th.

---

## Phase 6 — Conversations API & History

### TASK-19 · Create the Conversations module
**Goal:** Persist and retrieve conversation records; enforce ownership.

**Files to create:**
```
apps/api/src/app/conversations/
  conversations.module.ts
  conversations.controller.ts
  conversations.service.ts
  dto/
    create-conversation.dto.ts
```

**Endpoints:**
```
GET    /api/conversations           ← list user's conversations (scoped by userId)
POST   /api/conversations           ← create new conversation
GET    /api/conversations/:id       ← get with messages (verify ownership)
DELETE /api/conversations/:id       ← delete (verify ownership)
```

**Acceptance criteria:** All queries include `{ userId }` in the filter — confirmed via service unit tests with a mocked Mongoose model.

---

## Phase 7 — End-to-End Verification

### TASK-20 · Write API integration tests
**Goal:** Prove security properties with automated tests in `apps/api-e2e`.

**Test cases:**
1. `POST /api/auth/register` → 201, returns `access_token`.
2. `GET /api/records` without token → 401.
3. `POST /api/chat/stream` with injection payload → 400.
4. User A cannot read User B's conversation → 403.
5. Rate limiter returns 429 after 6 rapid auth requests.
6. Login with wrong password returns 401, never 500.

**File to modify:** `apps/api-e2e/src/api/api.spec.ts`

**Acceptance criteria:** `npx nx e2e api-e2e` passes all 6 cases.

---

### TASK-21 · Write Playwright UI smoke tests
**Goal:** Verify critical user journeys in the browser.

**Test cases (in `apps/ui-e2e/src/`):**
1. Register a new user → lands on dashboard.
2. Login with existing user → lands on `/chat`.
3. Unauthenticated visit to `/chat` → redirected to `/login`.
4. Send a chat message → at least one token appears in the response bubble.
5. Create a data record → appears in the records list.

**Acceptance criteria:** `npx nx e2e ui-e2e` passes all 5 cases (requires Ollama running).

---

## Phase 8 — RAG API (`rag-api`)

### TASK-22 · Scaffold the `rag-api` NestJS app
**Goal:** Create the `apps/rag-api` application with the same baseline configuration as `api` (helmet, CORS, ValidationPipe, throttler, ConfigModule, graceful shutdown).

**Command:**
```bash
npx nx g @nx/nest:app rag-api --directory=apps/rag-api
```

**Files to create / modify:**
- `apps/rag-api/src/main.ts` — bootstrap with `helmet()`, `enableCors()`, global `ValidationPipe`, `useGlobalPipes`, graceful `SIGTERM` shutdown.
- `apps/rag-api/src/app/app.module.ts` — register `ConfigModule`, `ThrottlerModule`, `MongooseModule.forRootAsync` (reads `MONGODB_URI` from `ConfigService`).
- `apps/rag-api/.env` — see environment variables table in ARCHITECTURE.md.

**Acceptance criteria:** `npx nx serve rag-api` starts on port 3002 without errors; `GET http://localhost:3002/api/health` returns `{ status: "ok" }`.

---

### TASK-23 · Create the Template Mongoose schema
**Goal:** Define the `Template` document with the `DataSource` sub-document and required indexes.

**File to create:** `apps/rag-api/src/app/database/schemas/template.schema.ts`

**Schema fields:** `name`, `roles`, `systemPrompt`, `dataSources` (array of `DataSource`), `model?`, `active`.
**Indexes:** `{ active: 1, roles: 1 }` compound index for list queries.

**Acceptance criteria:** Injecting the model and calling `Template.create({...})` persists a document; `Template.find({ active: true, roles: { $in: ['user'] } })` returns it.

---

### TASK-24 · Build the TemplatesModule (CRUD + in-process cache)
**Goal:** Expose CRUD endpoints for templates; admin-only for write operations; in-process TTL cache.

**Files to create:**
```
apps/rag-api/src/app/templates/
  templates.module.ts
  templates.controller.ts    ← GET/POST/PUT/DELETE /api/templates (and /:id)
  templates.service.ts       ← Mongoose CRUD + Map-based TTL cache
  dto/
    create-template.dto.ts   ← name (required), roles (array), systemPrompt (required),
                                dataSources (array), model (optional)
    update-template.dto.ts   ← PartialType(CreateTemplateDto)
```

**Key implementation notes:**
- `GET /api/templates` filters by `{ active: true, roles: { $in: caller.roles } }`.
- `GET /api/templates/:id` returns `404` if `active: false` or caller roles don't intersect `template.roles`.
- `DELETE /api/templates/:id` sets `active: false` (soft-delete).
- Cache: use a `Map<string, { value: Template; expiresAt: number }>` in `TemplatesService`; invalidate on any write; respect `TEMPLATE_CACHE_TTL_MS` env var (default 60 000 ms).
- Require `@Roles('admin')` on `POST`, `PUT`, `DELETE`.

**Acceptance criteria:**
- Admin JWT creates a template; user JWT gets `403`.
- Second `GET /api/templates/:id` within the TTL window hits the cache (verified in unit tests).
- Soft-deleted template returns `404`.

---

### TASK-25 · Implement `ApiKeyAuthMiddleware`
**Goal:** Reject requests to `POST /api/rag/stream` that are missing or have an invalid `x-internal-api-key` header.

**File to create:** `apps/rag-api/src/app/rag/middleware/api-key-auth.middleware.ts`

**Implementation notes:**
- Compare `req.headers['x-internal-api-key']` against `process.env.INTERNAL_API_KEY` using a constant-time comparison (avoid timing attacks).
- Apply **only** to `/api/rag/stream` — health and template routes must not require the key.
- Return `401 { error: "UNAUTHORIZED" }` on mismatch.

**Acceptance criteria:** `POST /api/rag/stream` without the header returns `401`; correct header passes through.

---

### TASK-26 · Implement `PromptSanitizationMiddleware` for `rag-api`
**Goal:** Mirror the injection-blocking middleware from `api`; apply globally in `rag-api`.

**File to create:** `apps/rag-api/src/app/rag/middleware/prompt-sanitization.middleware.ts`

**Blocked patterns** (same set as `api` — see TASK-09 for the full list).

**Audit log fields:** timestamp, `requestId` (UUID), `userIdHash` (SHA-256 of userId), matched pattern name. Never log raw content.

**Acceptance criteria:** Injection payload returns `400 { error: "PROMPT_INJECTION_DETECTED" }`; log entry is written without the raw message.

---

### TASK-27 · Build `DataSourceFetcherService`
**Goal:** Fetch all template data sources in parallel, forwarding the user JWT; degrade gracefully on individual failures.

**File to create:** `apps/rag-api/src/app/rag/services/data-source-fetcher.service.ts`

**Implementation notes:**
- Use `Promise.allSettled` over all `dataSources`.
- For each source, call `{API_BASE_URL}{dataSource.endpoint}` with `Authorization: Bearer <jwt>` and `dataSource.queryParams` / `dataSource.bodyTemplate`.
- **SSRF protection:** validate that the resolved URL starts with `API_BASE_URL` before making the request; throw if not.
- On rejection / non-2xx: log a warning with `dataSource.label` and status; return an empty array for that source.
- Apply `dataSource.responseJsonPath` (dot-path extraction) and truncate to `dataSource.maxResults` (default 10).

**Acceptance criteria:**
- Unit test: one source fails → overall result has empty array for that source; other sources succeed.
- SSRF test: endpoint value `http://evil.example.com/steal` is rejected before the HTTP call.

---

### TASK-28 · Build `ContextBuilderService`
**Goal:** Assemble the `messages[]` array for Ollama from system prompt, data context, history, and the current message; enforce token budget.

**File to create:** `apps/rag-api/src/app/rag/services/context-builder.service.ts`

**Message assembly order:**
1. `system` — `template.systemPrompt`.
2. `system` — data context blocks: `[CONTEXT: <label>]\n<items>\n[/CONTEXT]` per source.
3. `user`/`assistant` — conversation history (last `MAX_HISTORY_MESSAGES`, oldest first).
4. `user` — current user message.

**Token budget:** if estimated token count (approx. chars / 4) exceeds `CONTEXT_TOKEN_BUDGET`, truncate oldest history first, then excess data items from the last source backwards. Never truncate the system prompt.

**Acceptance criteria:** Unit tests verify correct order, correct truncation priority, and that system prompt is never removed.

---

### TASK-29 · Build `OllamaForwarderService` with circuit breaker
**Goal:** POST the assembled messages to `ollama-api`, pipe NDJSON chunks as SSE events, and open a circuit breaker after repeated failures.

**File to create:** `apps/rag-api/src/app/rag/services/ollama-forwarder.service.ts`

**Implementation notes:**
- POST `{ model, messages }` to `{OLLAMA_API_URL}/api/ollama/chat/stream` with `responseType: 'stream'`.
- Parse each NDJSON line: emit `event: delta` with `{ token: chunk.message.content }`; emit `event: done` on `done === true`.
- Timeout: abort and emit `event: error` if no chunk arrives within `OLLAMA_STREAM_TIMEOUT_MS`.
- Circuit breaker: open after 5 consecutive failures; half-open after 30 s (use `opossum` or a hand-rolled counter).
- On circuit open: immediately emit `event: error { error: "SERVICE_UNAVAILABLE" }` without attempting the call.

**Acceptance criteria:**
- Unit test: 5 consecutive mock failures open the circuit; 6th call returns the error immediately.
- Unit test: successful response emits correct `delta` and `done` events.

---

### TASK-30 · Build the `RagModule` streaming endpoint
**Goal:** Orchestrate template retrieval → data fetch → context build → Ollama forward into a single `@Sse` endpoint.

**Files to create:**
```
apps/rag-api/src/app/rag/
  rag.module.ts
  rag.controller.ts      ← @Sse('stream') POST /api/rag/stream
  rag.service.ts         ← calls TASK-27, 28, 29 services in order
  dto/
    rag-stream.dto.ts    ← conversationId (IsMongoId), message (IsString, MaxLength 4000),
                            templateId (IsMongoId), role (IsString, optional)
```

**Security:** `ApiKeyAuthMiddleware` + `PromptSanitizationMiddleware` + `JwtAuthGuard` all applied before the controller method runs.

**Observability:** Log per request: `requestId`, `userIdHash`, `templateId`, `role`, `model`, `dataSourceCount`, `dataSourceFailures`, `estimatedTokens`, `durationMs`.

**Acceptance criteria:**
- End-to-end test (mocked `api` + `ollama-api`): valid request streams `delta` events and finishes with `done`.
- Missing `x-internal-api-key` → `401`.
- Template `active: false` → `404` propagated as `event: error`.
- Injection payload → `400`.

---

### TASK-31 · Build the `HealthModule`
**Goal:** Expose liveness and readiness probes; readiness checks all three downstream dependencies.

**Files to create:**
```
apps/rag-api/src/app/health/
  health.module.ts
  health.controller.ts   ← GET /api/health, GET /api/health/ready
  health.service.ts      ← probes: MongoDB ping, GET api/health, GET ollama-api/health
```

**Response schemas:**
```json
// GET /api/health
{ "status": "ok", "uptime": 123.4, "version": "1.0.0" }

// GET /api/health/ready  (503 if any dep down)
{ "mongodb": "up", "api": "up", "ollamaApi": "up" }
```

Both endpoints bypass `ApiKeyAuthMiddleware`, JWT guard, and throttler.

**Acceptance criteria:** With all dependencies running, `/api/health/ready` returns `200`; shutting down MongoDB returns `503 { mongodb: "down", ... }`.

---

### TASK-32 · Update `api` to route chat through `rag-api`
**Goal:** When a `templateId` is present in the chat request, `api` forwards the call to `rag-api` with the internal API key; otherwise falls back to the existing direct Ollama path.

**Files to modify:**
- `apps/api/src/app/chat/dto/send-message.dto.ts` — add optional `templateId: IsMongoId()` field.
- `apps/api/src/app/chat/chat.service.ts` — if `templateId` is set, POST to `{RAG_API_URL}/api/rag/stream` with `x-internal-api-key` + forwarded JWT and pipe the SSE response back.
- Add `RAG_API_URL` env var (`apps/api/.env`, default `http://localhost:3002`).

**Acceptance criteria:** Sending `{ conversationId, message, templateId }` from the UI results in an SSE stream that includes template-enriched context tokens.

---

### TASK-33 · Write `rag-api` unit and integration tests
**Goal:** Achieve ≥ 80% line coverage; cover all security-critical paths.

**Test files to create:**
```
apps/rag-api/src/
  app/templates/templates.service.spec.ts
  app/rag/services/data-source-fetcher.service.spec.ts
  app/rag/services/context-builder.service.spec.ts
  app/rag/services/ollama-forwarder.service.spec.ts
  app/rag/middleware/prompt-sanitization.middleware.spec.ts
  app/rag/middleware/api-key-auth.middleware.spec.ts
apps/rag-api-e2e/ (integration, Supertest)
  happy path, missing API key, invalid JWT, injection attempt,
  template not found (404), role mismatch, single data source failure,
  template CRUD (admin vs non-admin)
```

**Mocking:** Mongoose with `@nestjs/testing` + `mongodb-memory-server`; HTTP calls to `api` and `ollama-api` with `nock` or `jest.spyOn`.

**Acceptance criteria:** `npx nx test rag-api --coverage` shows ≥ 80% line coverage; `npx nx e2e rag-api-e2e` passes all integration cases.

---

## Phase 9 — UI Templates Management

### TASK-34 · Add `templates.types.ts` and `templates.api.ts`
**Goal:** Define TypeScript types and the API layer for template CRUD against `rag-api`.

**Files to create:**
```
apps/ui/src/app/features/templates/api/
  templates.types.ts    ← Template, DataSource interfaces mirroring the server schema
  templates.api.ts      ← axios functions using VITE_RAG_API_BASE_URL + JWT from AuthContext
```

**Functions in `templates.api.ts`:** `listTemplates`, `getTemplate(id)`, `createTemplate(dto)`, `updateTemplate(id, dto)`, `deleteTemplate(id)`.

**Acceptance criteria:** TypeScript compiles without errors; each function builds the correct URL and attaches the `Authorization` header.

---

### TASK-35 · Add TanStack Query hooks for templates
**Goal:** Wrap the API functions in reusable hooks.

**Files to create:**
```
apps/ui/src/app/features/templates/hooks/
  useTemplates.ts        ← useQuery: GET /api/templates
  useTemplate.ts         ← useQuery: GET /api/templates/:id
  useCreateTemplate.ts   ← useMutation: POST /api/templates
  useUpdateTemplate.ts   ← useMutation: PUT /api/templates/:id
  useDeleteTemplate.ts   ← useMutation: DELETE /api/templates/:id
```

All mutations call `queryClient.invalidateQueries(['templates'])` on success.

**Acceptance criteria:** Storybook or unit tests show hooks return correct data shapes.

---

### TASK-36 · Build `TemplatesPage` (list view)
**Goal:** Admin-only page listing all active templates with create/edit/delete actions.

**File to create:** `apps/ui/src/app/features/templates/TemplatesPage.tsx`

**Also create:**
```
apps/ui/src/app/features/templates/components/
  TemplateTable.tsx          ← table: Name, Roles, Model, Data Sources count, Active, Actions
  DeleteConfirmDialog.tsx    ← inline confirmation before DELETE call
```

**Behaviour:**
- Fetches via `useTemplates()` hook.
- **Create** button → `/templates/new`.
- **Edit** → `/templates/:id/edit`.
- **Delete** → opens `DeleteConfirmDialog`; on confirm calls `useDeleteTemplate` mutation; row removed optimistically.

**Acceptance criteria:** Deleting a template removes it from the table without a page reload.

---

### TASK-37 · Build `TemplateFormPage` (create + edit)
**Goal:** Shared form for creating new templates and editing existing ones.

**File to create:** `apps/ui/src/app/features/templates/TemplateFormPage.tsx`

**Also create:**
```
apps/ui/src/app/features/templates/components/
  DataSourceEditor.tsx   ← dynamic list of data source entries with add/remove/reorder
```

**Fields:** Name (required), Roles (multi-select / comma-separated), System Prompt (textarea, required), Model (optional), Data Sources (dynamic list via `DataSourceEditor`).

**Client-side validation:** name required; at least one role; system prompt required; each data source must have label and endpoint.

**On save:** `POST /api/templates` (create) or `PUT /api/templates/:id` (edit); navigate to `/templates` and invalidate query cache.

**Acceptance criteria:** Submitting an empty name shows an inline validation error; valid form saves and redirects.

---

### TASK-38 · Wire `/templates` routes with admin guard
**Goal:** Add lazy-loaded template routes to the React Router config; non-admin users are redirected to `/dashboard`.

**Files to modify:**
- `apps/ui/src/app/app.tsx` — add lazy routes: `/templates`, `/templates/new`, `/templates/:id/edit`.
- `apps/ui/src/app/shared/components/ProtectedRoute.tsx` (or create `AdminRoute.tsx`) — check `user.roles` includes `'admin'`; redirect to `/dashboard` if not.
- `apps/ui/src/app/features/templates/index.ts` — barrel export.
- `apps/ui/.env` — add `VITE_RAG_API_BASE_URL=http://localhost:3002`.

**Acceptance criteria:** Non-admin user navigating to `/templates` is redirected to `/dashboard`; admin user sees the templates list.

---

## Task Summary Table

| # | Phase | Task | Effort |
|---|-------|------|--------|
| 01 | Infra | Install Ollama + pull model | XS |
| 02 | Infra | Install backend deps | XS |
| 03 | Infra | Install frontend deps | XS |
| 04 | Infra | MongoDB Atlas + Mongoose schemas | S |
| 05 | Infra | .env + ConfigModule setup | XS |
| 06 | Auth | AuthModule (register/login) | M |
| 07 | Auth | JwtAuthGuard + RolesGuard | S |
| 08 | AI | OllamaService (stream) | M |
| 09 | AI | PromptSanitizationMiddleware (api) | S |
| 10 | AI | ChatModule + SSE endpoint | L |
| 11 | UI | Router + AuthContext + httpClient | M |
| 12 | UI | Login + Register pages | S |
| 13 | UI | Dashboard layout + Sidebar | M |
| 14 | UI | Streaming chat interface | L |
| 15 | UI | Data Records CRUD page | M |
| 16 | Sec | Helmet headers | XS |
| 17 | Sec | CORS + ValidationPipe | XS |
| 18 | Sec | Rate limiting | XS |
| 19 | API | Conversations module | M |
| 20 | Test | API e2e tests | M |
| 21 | Test | Playwright smoke tests | M |
| **22** | **RAG** | **Scaffold rag-api app** | **S** |
| **23** | **RAG** | **Template Mongoose schema** | **S** |
| **24** | **RAG** | **TemplatesModule (CRUD + cache)** | **M** |
| **25** | **RAG** | **ApiKeyAuthMiddleware** | **S** |
| **26** | **RAG** | **PromptSanitizationMiddleware (rag-api)** | **S** |
| **27** | **RAG** | **DataSourceFetcherService** | **M** |
| **28** | **RAG** | **ContextBuilderService** | **M** |
| **29** | **RAG** | **OllamaForwarderService + circuit breaker** | **M** |
| **30** | **RAG** | **RagModule streaming endpoint** | **L** |
| **31** | **RAG** | **HealthModule** | **S** |
| **32** | **RAG** | **Update api to route chat through rag-api** | **M** |
| **33** | **RAG** | **rag-api unit + integration tests** | **L** |
| **34** | **UI-Templates** | **templates.types.ts + templates.api.ts** | **S** |
| **35** | **UI-Templates** | **TanStack Query hooks for templates** | **S** |
| **36** | **UI-Templates** | **TemplatesPage (list view)** | **M** |
| **37** | **UI-Templates** | **TemplateFormPage (create + edit)** | **M** |
| **38** | **UI-Templates** | **Wire /templates routes with admin guard** | **S** |

**Effort scale:** XS < 30 min · S < 1 h · M < 3 h · L < 6 h
