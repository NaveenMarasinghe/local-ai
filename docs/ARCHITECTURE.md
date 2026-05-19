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
│  │  PrismaDB    │◄───────────────────│  OllamaService │            │
│  │  (SQLite)    │  user-scoped query │  (HTTP client) │            │
│  └──────────────┘                    └────────────────┘            │
└─────────────────────────────────────────────────────────────────────┘
                                                  │
                                    ┌─────────────▼──────────────┐
                                    │  Ollama  (localhost:11434)  │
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
 ├── PrismaModule          (database singleton)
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

## Database Schema (Prisma / SQLite)

```prisma
model User {
  id            String          @id @default(cuid())
  email         String          @unique
  passwordHash  String
  roles         String          @default("user")   // comma-separated: "user,admin"
  createdAt     DateTime        @default(now())
  conversations Conversation[]
  dataRecords   DataRecord[]
}

model Conversation {
  id        String    @id @default(cuid())
  userId    String
  user      User      @relation(fields: [userId], references: [id])
  title     String?
  createdAt DateTime  @default(now())
  updatedAt DateTime  @updatedAt
  messages  Message[]
}

model Message {
  id             String       @id @default(cuid())
  conversationId String
  conversation   Conversation @relation(fields: [conversationId], references: [id])
  role           String       // "user" | "assistant"
  content        String
  createdAt      DateTime     @default(now())
}

model DataRecord {
  id        String   @id @default(cuid())
  userId    String
  user      User     @relation(fields: [userId], references: [id])
  title     String
  body      String
  tags      String   @default("")
  createdAt DateTime @default(now())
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
  → prisma.dataRecord.findMany({ where: { userId } })  ← always scoped
  → prisma.message.findMany({ where: {
       conversation: { userId }                         ← ownership check
    }})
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

## Rate Limiting Tiers

| Route group | Limit | Window |
|-------------|-------|--------|
| `/api/auth/*` | 5 requests | 30 s |
| All other routes | 30 requests | 60 s |

Limits enforced by `@nestjs/throttler` per IP.
