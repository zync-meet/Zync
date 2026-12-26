# How Zync works

```mermaid
flowchart LR
  subgraph Browser
    web[Web app]
    copy[(Copies for<br>working offline)]
  end
  web --- copy
  web -->|HTTPS /api| server[Server]
  web <-->|live updates| server
  web -->|login| firebase[Firebase Auth]
  server --> mongo[(MongoDB)]
  server -.-> redis[(Redis, optional)]
  server --> others[GitHub, Google, AI,<br>email, Cloudinary]
  github[GitHub] -->|webhooks| server
```

| Part | Where | Runs on |
|---|---|---|
| Web app | `src/` | Vercel (`vercel.json`) |
| Server | `backend/` | Render (`render.yaml`), Node 26 |
| Database | `backend/models/` | [MongoDB](../guides/DATABASE.md) |
| Logins | Firebase Auth | Google |

Only MongoDB and Firebase Auth are needed. Everything else can be left out: the server then says that this function is not set up. All settings are explained in `.env.example` and `backend/.env.example`.

## Web app

React, Vite and Tailwind.

- **Pages.** `src/App.tsx` has the addresses. `DashboardLayout` in the same file keeps the menu; the pages are in `src/components/views` and load when somebody opens them (`src/lib/lazy-view.ts`).
- **Asking the server.** `apiRequest` in `src/lib/api-request.ts` adds the login and turns failures into messages for people. React Query keeps the answers.
- **Working offline.** `src/lib/cached-request.ts` keeps the last answers, and `src/lib/outbox.ts` keeps changes until they can be sent. [More](../features/63-offline-and-canvas.md)
- **Colours and spacing** come from `src/index.css` and `tailwind.config.ts`. The small parts (buttons, windows, menus) are in `src/components/ui`.
- **Use by everyone.** `tests/accessibility.spec.ts` checks every page against WCAG 2.2 AA, in both themes, on computer and phone.

## Server

`backend/index.js` starts it. A request goes through these, in this order:

1. security headers and allowed websites (`config/csp.js`, `config/cors.js`)
2. limits per person and per address (`config/rateLimit.js`)
3. refusal of database operators in what people send (`utils/noOperators.js`)
4. a check that the database is there (`utils/database.js`)
5. the route in `routes/`, which checks the login (`middleware/authMiddleware.js`)
6. the work itself, in `services/`

A service throws `RequestError(status, message)` when something is not allowed; the person sees the message. Any other error is logged, reported, and answered with a general message ([error reports](../guides/ERROR_REPORTS.md)).

## Live updates

Socket.IO, one namespace for each subject. The login is checked before a connection is accepted (`backend/sockets/socketAuth.js`).

| Namespace | For |
|---|---|
| `/notes` | writing together (Yjs), cursors |
| `/chat` | messages, typing, read marks |
| `/tasks` | changes in projects and tasks |
| `/presence` | who is online, only for people who share a team, project or chat |
| `/notifications` | the inbox |

With more than one server, Redis passes the updates between them (`backend/sockets/cluster.js`).

## Security

- **Logins.** The server checks the signature of the Firebase login with every request and connection. It never believes who somebody says they are.
- **Rights.** Each read and change checks membership: `utils/teamAccess.js`, `utils/noteAccess.js`, `loadProject` in `services/taskService.js`, `openChat` in `services/chatService.js`.
- **Tokens** for GitHub and Google are stored encrypted (AES-256-CBC, `utils/encryption.js`, `utils/githubToken.js`) and never sent to the browser.
- **Webhooks** from GitHub need a valid signature (`middleware/verifyGithub.js`).
- **Logs** hold no email addresses, tokens or texts (`utils/redact.js`).
- **Firebase databases** are closed (`firestore.rules`, `storage.rules`): Zync does not use them.

Found a hole? See [SECURITY.md](../../SECURITY.md).

## Tests

| Command | Checks |
|---|---|
| `npm run typecheck`, `npm run lint` | types and style |
| `npm run test:frontend` | the logic of the web app |
| `npm run test:backend` | the server with a real MongoDB in memory |
| `npm run test:e2e` | the app in a browser, with a real server, database and login |
| `npm run test:load` | hundreds of people at once |
| `npm run check:services --prefix backend` | [your own keys for outside services](../guides/CHECK_SERVICES.md) |

GitHub runs all but the last two for every pull request.

### How many people?

`npm run test:load` on an ordinary computer (December 2026): 400 people opened the app within ten seconds, and each did something every five seconds. The dashboard had its data after 0.16 s, 95% of the answers took less than 0.16 s, and the server used half of one processor core and 300 MB of memory.

Opening the app costs the server about 0.03 s of processor time. Render's smallest plans give only a part of a core, so there it takes longer; watch "CPU" in Render, and move to a larger plan when it stays above 70%.
