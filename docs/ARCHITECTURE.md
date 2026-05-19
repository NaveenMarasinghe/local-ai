# Architecture — Local AI Dashboard

## System Overview

```
┌─────────────────────────────────────────────────────────────────────┐
│                          Browser (localhost:4200)                    │
│                                                                     │
│  ┌──────────────┐   ┌───────────────────────────────────────────┐  │
│  │  Auth Pages  │   │           Dashboard + Chat UI             │  │
│  │  (Login /    │   │  ┌──────────────┐  ┌─────────────────┐   │  │
│  │  Register)   │   │  │  Sidebar /   │  │  Chat Panel     │   │  │
│  └──────┬───────┘   │  │  Navigation  │  │  (SSE stream)   │   │  │
│         │           │  └──────────────┘  └────────┬────────┘   │  │
│         │           └───────────────────────────── │ ───────────┘  │
└─────────┼───────────────────────────────────────── │ ──────────────┘
          │  JWT (in-memory)                          │ EventSource
          ▼                                           ▼
┌─────────────────────────────────────────────────────────────────────┐
│                     NestJS API  (localhost:3000/api)                 │
│                                                                     │
│  ┌──────────────┐  ┌──────────────────────────────────────────────┐│
│  │  AuthModule  │  │                 ChatModule                   ││
│  │  /auth/login │  │  POST /chat/stream  ──► PromptSanitization   ││
│  │  /auth/reg.  │  │                         Middleware           ││
│  └──────┬───────┘  │                    ┌────────────┐            ││
│         │          │  JwtAuthGuard  ──►  │ChatService │            ││
│         │          │  RolesGuard         │            │            ││
│         │          │                     │ 1. Build   │            ││
│         │          │                     │    context │            ││
│         │          │                     │    (DB)    │            ││
│         │          │                     │ 2. Stream  │            ││
│         │          │                     │    Ollama  │            ││
│         │          │                     └────┬───────┘            ││
│         │          └──────────────────────────│────────────────────┘│
│         │                                     │                     │
│  ┌──────▼───────┐                    ┌────────▼───────┐            │
│  │  MongoDB     │◄───────────────────│  OllamaService │            │
│  │  Atlas       │  user-scoped query │  (HTTP client) │            │
│  └──────────────┘                    └────────────────┘            │
└─────────────────────────────────────────────────────────────────────┘
                                                  │  WiFi / LAN
                                                  │  OLLAMA_API_URL
                                    ┌─────────────▼──────────────────────┐
                                    │  ollama-api  (<WIFI_IP>:3001/api)   │
                                    │  NestJS wrapper — apps/ollama-api   │
                                    │  POST /ollama/chat/stream           │
                                    │  Configurable via OLLAMA_API_URL    │
                                    │  e.g. http://192.168.1.199:3001     │
                                    └──────────────┬─────────────────────┘
                                                   │ localhost
                                    ┌──────────────▼─────────────┐
                                    │  Ollama daemon (:11434)     │
                                    │  Model: llama3 / mistral    │
                                    │  Runs entirely on-device    │
                                    └────────────────────────────┘
```

---

## Module Dependency Map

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
 │    ├── OllamaModule
 │    └── DataRecordsModule (user-scoped context)
 └── UsersModule
```

---

## Database Schema (MongoDB Atlas / Mongoose)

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

| Route group | Limit | Window |
|-------------|-------|--------|
| `/api/auth/*` | 5 requests | 30 s |
| All other routes | 30 requests | 60 s |

Limits enforced by `@nestjs/throttler` per IP.
