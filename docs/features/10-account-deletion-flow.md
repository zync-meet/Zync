# 10 — Account deletion

Settings → Security → Delete account.

1. `GET /api/users/delete/preview` shows what will happen before the person decides.
2. `POST /api/users/delete/request` emails a 6-digit code.
3. `POST /api/users/delete/confirm` checks the code and deletes (`backend/services/accountDeletion.js`).

| What | What happens |
|---|---|
| Projects and teams with other members | An admin, or the member who has been there longest, becomes the owner and is told |
| Projects and teams without other members | Deleted |
| Own notes, canvases, folders and meetings | Deleted. Notes that others wrote in these folders stay with their writers |
| One-to-one chats | Deleted |
| Group and project messages, task comments | Stay, without the person's name |
| Profile, sessions, notifications, activity, photo | Deleted |
| GitHub and Google access | Ended |
| Login (Firebase) | Deleted last |

Every step can run twice. If one fails, the account still exists and the person can try again.
