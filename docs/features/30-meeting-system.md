# 30 — Meetings

Start a video call now, or plan one. The call itself runs in Google Meet, or in Jitsi when the server has no Google account (`backend/services/googleMeet.js`).

- **Screen:** `src/components/views/MeetView.tsx`, with the parts in `src/components/meetings/`.
- **Data in the web app:** `src/hooks/use-meetings.ts`. The list also changes at once when somebody invites, changes or cancels.
- **Server:** `backend/routes/meetRoutes.js`, with the rules in `backend/services/meetingService.js`.

| Request under `/api/meet` | Who | What |
|---|---|---|
| `GET /user/:uid` | the person | meetings they organize or are invited to |
| `POST /invite` | everyone | starts a call now and invites people |
| `POST /schedule` | everyone | plans a meeting |
| `PATCH /:meetingId`, `DELETE /:meetingId` | organizer | change, cancel |

Invited people get a notification and an email with the time in their own time zone, and a reminder before it starts. Meetings are also in the calendar.

**Tested in** `tests/meet.spec.ts`, `tests/calendar.spec.ts` and `backend/tests/phase2_collaboration.test.js`.
