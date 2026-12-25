# Database and models

Zync keeps its data in MongoDB and reaches it through Mongoose. The database is called `ZYNC_USER`. Setting it up, moving it and backups: [the database guide](../guides/DATABASE.md).

The models are in [`backend/models`](../../backend/models). Each file holds the fields, the defaults and the indexes, so look there for details.

| Model | Holds |
|---|---|
| `User` | Profile, settings, connected GitHub and Google accounts, devices for push messages |
| `Team` | Members, admins, owner, invite code, requests to join |
| `Project`, `Step`, `ProjectTask` | A project has steps, and a step has tasks |
| `TaskComment` | Comments on tasks |
| `Repository` | GitHub repositories people have connected |
| `Note`, `Folder` | Notes and canvases, with their live-editing state (`yjsState`), and who may see them |
| `Meeting` | Meetings and invited people |
| `Chat`, `Message`, `ChatState` | Chats, messages, and what each person has read |
| `Session`, `Activity` | Working time, and what happened in a team |
| `Notification` | The inbox. Deleted by the database after a while |

Files sent in chats are in GridFS, in `chatfiles.files` and `chatfiles.chunks` (`backend/services/chatFiles.js`).

The server builds missing indexes when it starts (`backend/utils/indexes.js`).
