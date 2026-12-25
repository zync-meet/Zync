# 16 — Tasks

- **Screens:** `src/components/views/TasksView.tsx` (list), `src/components/views/TaskBoardView.tsx` with `src/components/workspace/KanbanBoard.tsx` (board), `src/components/views/mobile/MobileTasks.tsx` (phone), and the parts in `src/components/tasks/`.
- **Server:** `backend/routes/projectTaskRoutes.js`, with the rules in `backend/services/taskService.js`.

| Request under `/api/projects` | What |
|---|---|
| `GET /tasks/search` | finds tasks in all projects of the person |
| `GET /:projectId/assignees` | who can get a task |
| `POST /:projectId/steps/:stepId/tasks`, `POST /:projectId/quick-task` | new task |
| `PUT` and `DELETE /:projectId/steps/:stepId/tasks/:taskId` | change, delete |
| `…/tasks/:taskId/comments` and `…/tasks/:taskId/subtasks` | comments and subtasks |

Only members of the project can use them. Changes made without internet wait in `src/lib/outbox.ts` and are sent later. Links to GitHub are in `backend/routes/projectGithubRoutes.js`.

**Tested in** `tests/tasks.spec.ts`, `backend/tests/phase2_tasks.test.js` and `backend/tests/assigned_tasks.test.js`.
