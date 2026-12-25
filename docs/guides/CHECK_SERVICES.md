# Check the outside services

Zync uses services of others: a database, logins, email, meeting links, GitHub, AI and photos. One command tries each of them with your keys and says which work. It only reads, and it never shows a key.

1. Copy `backend/.env.example` to `backend/.env` and fill in the same values that Render has (**Render > Zync > Environment**). Never commit this file; git already ignores it.
2. In the folder `backend`:

   ```bash
   npm run check:services
   ```

3. To also get one real email:

   ```bash
   npm run check:services -- --email you@example.com
   ```

Each line starts with `OK`, `FAILED` and the reason, or `-` when a service is not set up. MongoDB Atlas refuses computers it does not know: add yours under **Network Access** if the database line says so.

## When it says the Google account did not allow something

The Google account of Zync has to allow two things: making meetings and sending emails. This gives a new key that has both:

```bash
npm run google-token
```

Put the new `GOOGLE_REFRESH_TOKEN` in Render and in `backend/.env`. While the Google project is in **Testing**, Google ends such a key after 7 days. Set it to **In production** (Google Cloud > Google Auth Platform > Audience) to keep it.

## What only a person can try

On the site, with real accounts: login with Google and with GitHub, connecting GitHub and Google Calendar in the settings, and one invitation email.
