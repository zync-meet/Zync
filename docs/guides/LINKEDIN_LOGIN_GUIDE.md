# Login with LinkedIn

The server does the login itself (`backend/routes/linkedinRoutes.js`):

1. "LinkedIn" on the login page opens `/api/linkedin/auth`, which sends the person to LinkedIn.
2. LinkedIn sends them back to `/api/linkedin/callback`. The server asks LinkedIn for name and email, and finds or creates the Firebase account.
3. The server sends them to `/login` with a login for Firebase.

## Set it up

1. Make an app at [LinkedIn Developers](https://www.linkedin.com/developers/apps) and add "Sign In with LinkedIn using OpenID Connect".
2. Add the address `https://<your server>/api/linkedin/callback` under "Authorized redirect URLs".
3. Set `LINKEDIN_CLIENT_ID`, `LINKEDIN_CLIENT_SECRET` and `FRONTEND_URL` on the server.

Without these settings, the login page says that this way is not set up yet.
