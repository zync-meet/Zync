# Keeping Zync awake and watched

Render's free plan puts a server to sleep after 15 minutes without a visitor, and gives 750 free hours a month for **all** free servers together. One server that is always on needs up to 744. So Zync runs as one server, and something visits it every few minutes. This uses no AI and no tokens.

## Addresses

| Address | Says | Use it for |
|---|---|---|
| `/health` | 200 when Zync works, 503 when it does not (for example, no database) | Uptime monitor |
| `/livez` | 200 while the program runs | Render's health check. A restart does not bring back a database |

## Set up once, after this version is live

1. **Render > Zync > Settings**
   - Start Command: `node backend/index.js` (with `npm run dev`, npm keeps the stop signal to itself, and the last seconds of open notes can be lost)
   - Health Check Path: `/livez`
2. **Render > Zync > Environment:** copy `KILO_CODE_GATEWAY_URL`, `KILO_CODE_GATEWAY_API_KEY` and `KILO_CODE_GATEWAY_MODEL` from the old AI server.
3. Try the AI in Zync. If it works, press **Suspend** on `architect-gateway` in Render. If both stay awake, the free hours run out in the middle of the month, and Render stops both.
4. **Uptime monitor** (for example UptimeRobot): a new HTTP monitor for `https://<your server>/health`, every 5 minutes, with an alert to your email.

Choose a monitor that keeps asking while the server answers 503. A service that turns a failing job off would also let the server sleep.

## The backup

`.github/workflows/keep-awake.yml` also asks `/health` every 10 minutes. GitHub often starts such runs late, so it does not replace the monitor. Twice a day it fails if Zync does not work, and GitHub sends an email. GitHub turns scheduled runs off after 60 days without a change in a public repository. For another server, set the repository variable `SERVER_URL`.

## What this does not do

Render may still restart a free server at any time. For real users, use a paid plan; then the visits are only needed for the alerts.
