# 29 — Activity and active time

The page **Activity log** shows how long somebody was active in Zync and which tasks they got and finished. The owner and the admins of a team see the numbers of everyone in it. Members see only their own.

**How time is counted.** `useActivityTracker` in `src/hooks/useActivity.ts` runs on computers and phones. While the page is visible and used, it reports one minute at a time. The server adds at most one minute per minute, so two open windows do not count twice.

| Request | What |
|---|---|
| `POST /api/sessions/active` with `{ day }` | adds one minute to that day, answers with the seconds of the day |
| `GET /api/sessions?today=YYYY-MM-DD` | the numbers and the list for the page |
| `DELETE /api/sessions` | deletes the person's own history |

- **Screen:** `src/components/views/ActivityView.tsx`, with `src/components/activity/ActiveTimeChart.tsx`.
- **Server:** `backend/routes/sessionRoutes.js` and `backend/services/activityService.js`; stored in `backend/models/Session.js`, one entry per person and day, and one per task event.

**Tested in** `tests/activity.spec.ts` and `backend/tests/session_security.test.js`.
