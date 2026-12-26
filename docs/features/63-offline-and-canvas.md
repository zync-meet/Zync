# 63 — Working offline, and the canvas

## Offline

The installed app opens without a connection (service worker, `vite.config.ts`).

| Works offline | How |
|---|---|
| Reading projects, tasks, notes and folders seen before | `src/lib/cached-request.ts` keeps the last answer on the device |
| Creating, changing and deleting tasks; comments | `src/lib/outbox.ts` keeps them and sends them later, in order |
| Chat messages and files | The same outbox |
| Editing notes and canvases opened before | Yjs keeps a copy in the browser and merges |

Needs a connection: subtasks, meetings, AI, GitHub, sharing, and creating projects, notes, canvases or folders.

If two people change the same field of a task, the change that reaches the server last wins; other fields are kept. A change the server refuses is reported to the person and dropped; a refused chat message stays visible with "Try again".

New tasks and comments get their id on the device. A second delivery therefore does not create a second one.

## Canvas

A canvas is a note with `kind: 'canvas'`, so folders, sharing, pinning and live sync are the same as for text notes. The drawing tool is [Excalidraw](https://github.com/excalidraw/excalidraw) (MIT); its fonts are served by our own server.

`src/lib/canvas-sync.ts` keeps every element as one entry of a shared map. People can draw at the same time; for the same element, the newer version wins. Images: up to 2 MB each and 3 MB per canvas.

## More than one server

Set `REDIS_URL` on every server. Live updates and "who is online" are then shared through Redis. Without Redis, run one server. Rate limits are still counted per server.
