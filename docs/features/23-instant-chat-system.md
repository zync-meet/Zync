# 23 — Chat

One-to-one, group and project chat, with replies, reactions, editing, files and search.

## Where the code is

| Part | File |
|---|---|
| Rules: who may read, write and change what | `backend/services/chatService.js` |
| Files: storage, limits, private access | `backend/services/chatFiles.js` |
| REST API (`/api/chat`) | `backend/routes/chatRoutes.js` |
| Live connection (`/chat`) | `backend/sockets/chatSocketHandler.js` |
| Screens | `src/components/chat/` |
| Live updates in the app | `src/services/chatSocketService.ts` |
| Sending, also later | `src/lib/outbox.ts` |

## Chats

| Kind | Id | Members |
|---|---|---|
| Two people | `<uid>_<uid>`, sorted | People who are connected, or share a team or project |
| Group | `group:<id>` | Chosen by the group (up to 100) |
| Project | `project:<id>` | The owner and members of the project; nobody has to add them |

Messages are sent over REST. Each carries a `clientId`, so sending one again after a lost connection does not make two. The socket brings news to every open device: `new-message`, `message-changed`, `message-seen`, `message-delivered`, `chat-read`, `chats-changed`, `messages-cleared` and `user-typing`.

## Files

Files are kept in the database and are only given to members of the chat. All files together may use `CHAT_STORAGE_LIMIT_MB` (300 when not set); above that, uploads are refused with a clear message.

## After an update

Run `node backend/scripts/ops/ensure-indexes.js` once. Production does not build database indexes by itself.
