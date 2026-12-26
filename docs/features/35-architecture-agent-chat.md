# 35 — Architecture assistant and task ideas

**Chat:** `POST /api/architecture-agent/chat` answers `{ reply, changes }`. The assistant only suggests changes. They are saved when the person presses "Apply to diagram", which calls `POST /api/projects/:projectId/architecture/changes`. The server checks every change again. When the AI fails, the person sees the error, not a prepared answer.

**Task ideas:** `POST /api/projects/:projectId/task-suggestions` answers up to 12 tasks and saves nothing. The person unticks or edits them, and the chosen ones are added like any other task. A person can ask 30 times a day.

`GET /api/architecture-agent/quota` answers how many of the weekly architecture runs are used.
