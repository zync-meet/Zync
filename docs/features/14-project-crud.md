# 14 — Projects

A project has steps, tasks, a chat, people, and maybe a GitHub repository and a plan made by the AI.

- **Screens:** `src/components/workspace/Workspace.tsx` (list), `src/pages/ProjectDetails.tsx` (one project), and the dialogs in `src/components/project/`. The same parts are used on computers and phones.
- **Data in the web app:** `src/hooks/useProjects.ts` and `src/api/projects.ts`. A copy of the last answer is kept for the time without internet.
- **Server:** `backend/routes/projectRoutes.js`, with the rules in `backend/services/projectService.js`.

| Request under `/api/projects` | Who | What |
|---|---|---|
| `GET /` | everyone | the projects the person is in |
| `POST /` | everyone | makes a project; can also make or connect a repository |
| `GET /:id` | members | one project with its steps and tasks |
| `PATCH /:id` | owner | name, description, repository |
| `DELETE /:id` | owner | deletes it for everyone, with tasks, plan and chat |
| `DELETE /:id/team/:uid` | owner, or the person | removes somebody, or leaves |

People join through the project's invitation in the chat (`backend/routes/chatRoutes.js`). Everyone who has the project open sees changes at once (`project` events in `useProjects.ts`).

**Tested in** `tests/projects.spec.ts`, `tests/phone.spec.ts` and `backend/tests/projects.test.js`.
