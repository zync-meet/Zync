# 36 — A project from an idea

Somebody who has only a description can let the AI plan the project: `POST /api/projects/:projectId/plan` (`backend/routes/projectAiRoutes.js`).

1. `planFromIdea` in `backend/services/architectureService.js` makes the plan. It is marked as a plan, not as a description of the code.
2. When the owner has connected a repository, `addPlanFiles` in `backend/services/repoService.js` adds the plan and a list of tasks to it.

When the AI fails, the project stays as it was, and the person sees why. No tasks are created: the person can ask for task ideas on the Tasks tab and add the ones they want.

See also [AI client](26-kilo-code-gateway.md) and [AI architecture](25-ai-architecture-analysis.md).
