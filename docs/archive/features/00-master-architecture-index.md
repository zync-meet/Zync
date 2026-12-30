# 00 — Zync Master Architecture Index

**Version:** 2026.3
**Status:** Production Verified
**Last Updated:** August 2026

---

## Overview

Zync is an enterprise-grade, local-first collaborative workspace platform that unifies project management, real-time collaboration, AI-driven architecture generation, and developer tooling into a single high-performance web application.

This document serves as the **master index** for all 62 feature architecture documents. Each linked file contains an exhaustive trace of the feature's frontend, backend, database, socket, and external service layers with exact file paths and line numbers.

---

## Architecture at a Glance

```
┌─────────────────────────────────────────────────────────────────────────┐
│                         CLIENT (Browser / PWA)                           │
│  React 19 + Vite + TypeScript + Tailwind CSS v4 + Radix UI + Mantine    │
│  TanStack Query (REST cache) + Jotai (UI state) + Dexie (IndexedDB)     │
│  Yjs (CRDT) + BlockNote (rich text) + Framer Motion (animations)        │
└──────────────┬──────────────────────────┬───────────────────────────────┘
               │ REST / HTTP(S)           │ WebSocket (Socket.IO)
               ▼                          ▼
┌──────────────────────────┐  ┌──────────────────────────────────────────┐
│   EXPRESS 5 API GATEWAY   │  │        SOCKET.IO GATEWAY                  │
│  helmet + CORS + rate     │  │  /notes  /chat  /tasks  /presence        │
│  limit + load shedding    │  │  Yjs binary relay + presence tracking     │
│  Firebase JWT verify      │  │  Real-time event broadcasting             │
└──────────┬───────────────┘  └──────────────────┬───────────────────────┘
           │                                      │
           ▼                                      ▼
┌─────────────────────────────────────────────────────────────────────────┐
│                    APPLICATION LOGIC (Node.js)                           │
│  23 Route files  │  14 Services  │  21 Utils  │  4 Socket Handlers      │
│  4 Middleware    │  13 Models    │  10 Email Templates                    │
└──────────┬───────────────┬───────────────┬──────────────┬────────────────┘
           │               │               │              │
           ▼               ▼               ▼              ▼
┌──────────────┐ ┌──────────────┐ ┌──────────────┐ ┌──────────────────────┐
│  MongoDB     │ │  Redis       │ │  Firebase    │ │  External APIs       │
│  Atlas       │ │  Cache +     │ │  Auth +      │ │  GitHub, Google,     │
│  Mongoose    │ │  Pub/Sub     │ │  Firestore + │ │  Cloudinary, Groq,   │
│  Mongoose    │ │              │ │  FCM + Store │ │  Kilo Gateway, HIBP  │
└──────────────┘ └──────────────┘ └──────────────┘ └──────────────────────┘
```

---

## Document Index

The code is always right when a page says something else: older pages can name files that have changed since.

| # | Document |
|---|---|
| 01 | [Tech Stack Overview](./01-tech-stack-overview.md) |
| 02 | [Security & Auth Architecture](./02-security-auth-architecture.md) |
| 03 | [Performance & Caching Strategy](./03-performance-caching-strategy.md) |
| 04 | [Service Inventory](./04-service-inventory.md) |
| 05 | [Database and models](./05-database-schema-and-models.md) |
| 06 | [Middleware Stack](./06-middleware-stack.md) |
| 07 | [Environment Variables](./07-environment-variables.md) |
| 08 | [Firebase Auth Flow](./08-firebase-auth-flow.md) |
| 09 | [User Profile Management](./09-user-profile-management.md) |
| 10 | [Account deletion](./10-account-deletion-flow.md) |
| 11 | [Presence System](./11-presence-system.md) |
| 12 | [HaveIBeenPwned Integration](./12-haveibeenpwned-integration.md) |
| 13 | [LinkedIn OAuth Integration](./13-linkedin-oauth-integration.md) |
| 14 | [Projects](./14-project-crud.md) |
| 15 | [Project Steps Pipeline](./15-project-steps-pipeline.md) |
| 16 | [Tasks](./16-task-management.md) |
| 17 | [Notes System](./17-notes-system.md) |
| 18 | [Folders and Organization](./18-folders-and-organization.md) |
| 19 | [Real-Time Notes Collaboration](./19-realtime-notes-collaboration.md) |
| 20 | [Notes Socket Handler](./20-notes-socket-handler.md) |
| 21 | [GitHub OAuth Integration](./21-github-oauth-integration.md) |
| 22 | [GitHub webhooks](./22-github-webhook-handler.md) |
| 23 | [Chat](./23-instant-chat-system.md) |
| 24 | [Chat socket](./24-chat-socket-handler.md) |
| 25 | [AI architecture from the code](./25-ai-architecture-analysis.md) |
| 26 | [AI client](./26-kilo-code-gateway.md) |
| 27 | [Usage Service & Quota Management](./27-usage-service-quota.md) |
| 28 | [Email Service & Notifications](./28-email-service-notifications.md) |
| 29 | [Activity and active time](./29-session-management.md) |
| 30 | [Meetings](./30-meeting-system.md) |
| 31 | [Team CRUD & Invites](./31-team-crud-and-invites.md) |
| 32 | [Cloudinary Upload Service](./32-cloudinary-upload-service.md) |
| 33 | [Redis Cache Layer](./33-redis-cache-layer.md) |
| 34 | [Location Detection & Geo-IP](./34-location-detection-geoip.md) |
| 35 | [Architecture assistant and task ideas](./35-architecture-agent-chat.md) |
| 36 | [Project Generation](./36-project-generation.md) |
| 37 | [Calendar & Holidays](./37-calendar-and-holidays.md) |
| 38 | [File Upload Service](./38-file-upload-service.md) |
| 39 | [User Search & Discovery](./39-user-search-and-discovery.md) |
| 40 | [Google OAuth Integration](./40-google-oauth-integration.md) |
| 41 | [Collaborator & Beta Application](./41-collaborator-beta-application.md) |
| 42 | [Support Ticket System](./42-support-ticket-system.md) |
| 43 | [Design](./43-design-inspiration-system.md) |
| 44 | [Link & Repo Management](./44-link-and-repo-management.md) |
| 45 | [Meet Routes](./45-meet-routes.md) |
| 47 | [Task Routes (Standalone)](./47-task-routes-standalone.md) |
| 48 | [Encryption & Security Utilities](./48-encryption-security-utilities.md) |
| 49 | [Pagination & Utility Helpers](./49-pagination-utility-helpers.md) |
| 50 | [Socket.IO Initialization & Namespaces](./50-socket-io-initialization.md) |
| 51 | [Middleware Stack Overview](./51-middleware-stack-overview.md) |
| 52 | [Database Schema & Models](./52-database-schema-models.md) |
| 53 | [Frontend Routing & Layout](./53-frontend-routing-layout.md) |
| 54 | [Frontend State Management](./54-frontend-state-management.md) |
| 55 | [API Client & Interceptors](./55-api-client-interceptors.md) |
| 56 | [Environment Variables Reference](./56-environment-variables-reference.md) |
| 57 | [Error Handling Strategy](./57-error-handling-strategy.md) |
| 58 | [Cross-Reference Matrix](./58-cross-reference-matrix.md) |
| 59 | [Deployment & Infrastructure](./59-deployment-infrastructure.md) |
| 60 | [Security Architecture](./60-security-architecture.md) |
| 61 | [Performance & Optimization](./61-performance-optimization.md) |
| 62 | [Testing & Quality Assurance](./62-testing-quality-assurance.md) |
| 63 | [Working offline, and the canvas](./63-offline-and-canvas.md) |

---

## Key Source Directories

| Directory | Purpose | Key Files |
|---|---|---|
| `backend/routes/` | Express route handlers (23 files) | `projectRoutes.js`, `chatRoutes.js`, `noteRoutes.js`, `github.js`, `meetRoutes.js` |
| `backend/services/` | Business logic services (14 files) | `firebaseAdmin.js`, `cloudinaryService.js`, `googleMeet.js` |
| `backend/sockets/` | Socket.IO handlers (4 files) | `chatSocketHandler.js`, `noteSocketHandler.js`, `taskSocketHandler.js`, `presenceSocketHandler.js` |
| `backend/models/` | Mongoose ODM models (13 files) | `User.js`, `Project.js`, `Message.js`, `Note.js`, `Team.js` |
| `backend/middleware/` | Express middleware (4 files) | `authMiddleware.js`, `loadShedding.js`, `validation.js`, `verifyGithub.js` |
| `backend/utils/` | Utility functions (21 files) | `encryption.js`, `redisClient.js`, `githubAppAuth.js`, `cache.js` |
| `src/components/views/` | Main UI views (27+ files) | `DashboardView.tsx`, `ChatView.tsx`, `TaskBoardView.tsx`, `SettingsView.tsx` |
| `src/hooks/` | React hooks (21 files) | `useNotes.ts`, `usePresence.ts`, `useProjects.ts`, `use-task-updates.ts` |
| `src/lib/` | Frontend utilities (14 files) | `firebase.ts`, `SocketIOProvider.tsx`, `db.ts`, `query-client.ts` |
| `src/services/` | Frontend services (4 files) | `chatSocketService.ts`, `notesService.ts`, `taskSocketService.ts` |

---

## Collaborators

| Name | GitHub | Role |
|---|---|---|
| Chitkul Lakshya | `ChitkulLakshya` | Primary maintainer, architecture |
| Prem | `prem22k` | Admin, infrastructure |
| Thanmayee Reddy Kotha | `thanmayeereddykotha` | Admin, backend features |
| Eeshitha Gone | `eesha264` | Admin, frontend + integrations |

---

## Related Documentation

- [Original Architecture Docs](../architecture/) — Pre-refactor architecture documents
- [Bug Fix Logs](../bug-fixes/) — Resolved issues and their fixes
- [Guides](../guides/) — Setup and onboarding guides
- [Security](../security/) — Privacy policy and security overview
- [Plans](../plans/) — Execution plans and roadmap
