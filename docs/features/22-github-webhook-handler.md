# 22 — GitHub webhooks

`POST /api/github-app/webhook` receives the events of the GitHub App. `POST /api/webhooks/github` is an older address that does the same.

1. `middleware/verifyGithub.js` checks the signature.
2. `routes/githubAppWebhook.js` puts the event in a queue (`services/webhookQueue.js`), which skips an event that was already received.
3. `services/githubWebhookWorker.js` finds the projects linked to the repository. For a private repository, only projects whose owner can open it on GitHub hear about it (`utils/githubRepoAccess.js`).

| Event | What happens | Code |
|---|---|---|
| `push` | Commits are linked to tasks | `services/githubTaskEvents.js` |
| `pull_request` opened, reopened | The task moves to PR Raised | `services/githubTaskEvents.js` |
| `pull_request` closed | Merged: Done. Not merged: back to In Progress | `services/githubTaskEvents.js` |
| `issues` | The task follows the Issue, when the sync is on | `services/issueSyncService.js` |
| `repository` deleted | The project is marked as disconnected. Nothing in Zync is deleted | `services/githubWebhookWorker.js` |
| `installation` | The saved installation is updated | `services/githubWebhookWorker.js` |

## How a commit finds its task

- `TASK-12` in the message links the commit to task 12. A task that was not started moves to In Progress.
- `Fixes TASK-12` (also close, resolve, complete, finish) on the default branch moves the task to Done.
- `#12` always means Issue 12 on GitHub, never task 12.
- A commit on the branch that Zync made for a task belongs to that task.
- For the rest, AI may match a commit to an open task. It is marked "Matched by AI", never changes the status, and can be removed.

## How a pull request finds its task

By its branch, by its number, by `TASK-12` in its title or branch name, or by `Fixes TASK-12` in its text.

## Issues sync

The project owner turns it on under **Project → Tasks**.

- Open Issues become tasks. Title, description, labels, assignee and open/closed then go both ways. Done means closed.
- Assignees are matched by the GitHub account that a person connected to Zync.
- A task made in Zync gets an Issue only when someone presses "Create GitHub Issue".
- Deleting a task leaves its Issue open on GitHub, and that Issue does not come back as a task.
- A change that GitHub did not accept stays on the task, with the reason and a "Try again" button.
- Comments are not synced.

Setup: [GitHub App and AI setup](../guides/GITHUB_APP_AND_AI_SETUP.md)
