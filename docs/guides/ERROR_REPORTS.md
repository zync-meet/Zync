# Error reports and logs

When something breaks in the server or in somebody's browser, Zync can tell [Sentry](https://sentry.io), and Sentry writes you an email. It is off until you add the two keys below, and it uses no AI.

## Set up once

1. Make a free account at sentry.io. For the storage place, **European Union** is a good choice if you have users there; it cannot be changed later.
2. Make two projects: `zync-server` (platform **Node.js**) and `zync-web` (platform **Browser JavaScript**). Keep "alert me on every new issue". Skip the setup steps that Sentry shows; the code is already here.
3. In each project, copy the key under **Settings > Client Keys (DSN)**:
   - the one of `zync-server` goes to **Render > Zync > Environment** as `SENTRY_DSN`
   - the one of `zync-web` goes to **Vercel > zync > Settings > Environment Variables** as `VITE_SENTRY_DSN`, for Production. Then deploy again, because the web app takes it in while it is built.
4. In both projects, under **Settings > Security & Privacy**, turn on **Prevent Storing of IP Addresses**.
5. Check: after a restart, Render's log says `Error reports are on`.

## What a report holds

The error, the place in the code, the kind of request and its path, or which page was open. Never names, email addresses, tokens, or what people wrote: `backend/utils/redact.js` and `src/lib/error-reports.ts` take them out before anything is sent.

The same error is sent once an hour at most, and the server sends at most 150 reports a day. The free plan takes 5,000 a month.

## The server's log

Every line in Render's log goes through `backend/utils/logger.js`, also `console.log`. It hides email addresses, tokens and texts.

- `ERROR` is something to look at, and is also reported. `WARN` is expected now and then.
- Lines of one request carry the same id, like `[a1b2c3d4 GET /api/notes/5]`. The answer has it too, as `X-Request-Id`, so you can go from a failed request in the browser to its lines in the log, and Sentry shows it as `request`.
- For more detail while you look for something, set `LOG_LEVEL` to `debug`.

## Security notices from GitHub

`.github/workflows/security.yml` reads the code for security mistakes on every pull request and once a week, and `.github/dependabot.yml` proposes new package versions every Monday. Turn on the rest once, under **Settings > Advanced Security** of the repository: Dependabot alerts, Dependabot security updates, Secret Protection and Push protection.
