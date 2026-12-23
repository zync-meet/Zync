# AI project plan

When a person creates a project from a description, `backend/routes/generateProjectRoutes.js`:

1. creates a private repository on GitHub and a project in Zync,
2. asks the AI for an architecture plan (`planFromIdea` in `backend/services/architectureService.js`),
3. saves the plan, marked as a plan, and adds `README.md`, `docs/ARCHITECTURE.md` and `docs/TODO.md` to the repository.

When the AI fails, the project is still created, without a plan or documents, and the person sees why. No tasks are created: the person can ask for task ideas on the Tasks tab and add the ones they want.

See also [AI client](../features/26-kilo-code-gateway.md) and [AI architecture](../features/25-ai-architecture-analysis.md).
