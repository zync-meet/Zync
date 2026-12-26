/**
 * Gives a GOOGLE_REFRESH_TOKEN for the Google account that makes Zync's meeting
 * links and sends its emails. Log in with that account when Google asks.
 *
 *   npm run google-token
 */
require('dotenv').config({ path: require('node:path').join(__dirname, '../../.env'), quiet: true });
const readline = require('node:readline/promises');
const google = require('@googleapis/calendar');

const SCOPES = ['https://www.googleapis.com/auth/meetings.space.created', 'https://www.googleapis.com/auth/gmail.send'];

const start = async () => {
  const { GOOGLE_CLIENT_ID, GOOGLE_CLIENT_SECRET, GOOGLE_REDIRECT_URI = 'http://localhost:3000' } = process.env;
  if (!GOOGLE_CLIENT_ID || !GOOGLE_CLIENT_SECRET) throw new Error('Put GOOGLE_CLIENT_ID and GOOGLE_CLIENT_SECRET in backend/.env first');
  const client = new google.auth.OAuth2(GOOGLE_CLIENT_ID, GOOGLE_CLIENT_SECRET, GOOGLE_REDIRECT_URI);
  console.log(`Google must know this address (Google Cloud > Clients > Authorized redirect URIs): ${GOOGLE_REDIRECT_URI}`);
  console.log(`\nOpen this page and allow everything:\n\n${client.generateAuthUrl({ access_type: 'offline', prompt: 'consent', scope: SCOPES })}\n`);
  const input = readline.createInterface({ input: process.stdin, output: process.stdout });
  const answer = (await input.question('Then the browser shows a page that may not load. Paste its whole address here: ')).trim();
  input.close();
  const code = answer.startsWith('http') ? new URL(answer).searchParams.get('code') : answer;
  const { tokens } = await client.getToken(code);
  console.log(`\nPut this in Render and in backend/.env, and show it to nobody:\n\nGOOGLE_REFRESH_TOKEN=${tokens.refresh_token}`);
};

start().catch((error) => {
  console.error(error.message);
  process.exitCode = 1;
});
