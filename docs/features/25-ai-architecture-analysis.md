# 25 — AI architecture from the code

`POST /api/projects/:projectId/analyze-architecture` (`routes/projectAiRoutes.js`)

1. `services/repoReader.js` reads the list of files and up to 40 of the most telling ones: README, dependency files, entry points, models, routes. It skips tests, built files and files that usually hold secrets, and removes text that looks like a key.
2. When the code did not change, the saved architecture is returned. `forceRefresh` asks again.
3. One of the 4 weekly runs is used. It is given back when the AI fails.
4. `services/architectureService.js` asks the AI through `services/aiClient.js` and cleans the answer.
5. The result is saved with `source`: the branch, the number of files and the date. The screen shows this.

When anything fails, nothing is saved and the person sees the reason.

A new project gets a plan made from its description ([more](36-project-from-an-idea.md)). It is marked as a plan, not as a description of the code.

The diagram (`src/lib/architecture.ts`) is drawn from the saved architecture. Boxes that a person moved, renamed, added or deleted are kept in that person's browser when the architecture changes.
