/**
 * Tries every outside service with the keys in backend/.env and says which work.
 * It only reads, and never shows a key.
 *
 *   npm run check:services
 *   npm run check:services -- --email you@example.com   also sends one email there
 */
require('dotenv').config({ path: require('node:path').join(__dirname, '../../.env'), quiet: true });

const TIMEOUT_MS = 20_000;
const env = process.env;
const missing = (...names) => names.filter((name) => !env[name]);

/** What the Google account of Zync allowed. Also shows that the client id and secret are right. */
const googleScopes = async () => {
  const { googleClient } = require('../../services/googleMeet');
  const { token } = await googleClient.getAccessToken();
  return (await googleClient.getTokenInfo(token)).scopes;
};
const allows = async (names, purpose) => {
  const scopes = await googleScopes();
  if (!names.some((name) => scopes.includes(`https://${name}`))) {
    throw new Error(`the Google account did not allow Zync to ${purpose}. Run: npm run google-token`);
  }
};

const askModel = async (url, key, model) => {
  const { data } = await require('axios').post(
    `${url}/chat/completions`,
    { model, messages: [{ role: 'user', content: 'Say yes.' }], max_tokens: 200 },
    { headers: { Authorization: `Bearer ${key}` } }
  );
  if (!data.choices?.length) throw new Error('it gave no answer');
  return model;
};

const GOOGLE = ['GOOGLE_CLIENT_ID', 'GOOGLE_CLIENT_SECRET', 'GOOGLE_REFRESH_TOKEN'];

/** Each service: what it is for, the keys it needs, and a small request that proves it works. */
const CHECKS = {
  'Database (MongoDB)': {
    needs: ['MONGO_URI'],
    run: async () => {
      const mongoose = require('mongoose');
      await mongoose.connect(env.MONGO_URI, { serverSelectionTimeoutMS: 10_000 });
      await mongoose.connection.db.admin().ping();
      const name = mongoose.connection.name;
      await mongoose.disconnect();
      return `database "${name}"`;
    },
  },
  'Redis (cache, several servers)': {
    needs: ['REDIS_URL'],
    run: async () => {
      const client = require('../../utils/redisClient').createRedisClient({ reconnectStrategy: false });
      client.on('error', () => {});
      await client.connect();
      await client.ping();
      client.destroy();
    },
  },
  'Firebase (logins, notes, phone notifications)': {
    needs: ['GCP_SERVICE_ACCOUNT_KEY'],
    run: async () => {
      if (!require('../../services/firebaseAdmin').getFirestoreAdmin()) throw new Error('the key is not a valid service account');
      await require('firebase-admin/auth').getAuth().listUsers(1);
      return `project ${JSON.parse(env.GCP_SERVICE_ACCOUNT_KEY.trim().replace(/^'|'$/g, '')).project_id}`;
    },
  },
  Email: {
    needs: env.SMTP_HOST || env.EMAIL_HOST ? [] : GOOGLE,
    run: async () => {
      const host = env.SMTP_HOST || env.EMAIL_HOST;
      if (host) await require('../../services/mailer').throughSmtp(host).verify();
      else await allows(['www.googleapis.com/auth/gmail.send', 'mail.google.com/'], 'send emails');
      const to = process.argv[process.argv.indexOf('--email') + 1];
      if (!process.argv.includes('--email') || !to) return 'nothing was sent; add --email you@example.com to send one';
      const sent = await require('../../services/mailer').sendZyncEmail(to, 'Zync can send emails', '<p>This is a test.</p>', 'This is a test.');
      if (!sent) throw new Error('the email was refused');
      return 'one email was sent, please look for it (also in spam)';
    },
  },
  'Google Meet links (without it: Jitsi)': {
    needs: GOOGLE,
    run: () => allows(['www.googleapis.com/auth/meetings.space.created'], 'make meetings'),
  },
  'GitHub app': {
    needs: ['GITHUB_APP_ID', 'GITHUB_WEBHOOK_SECRET', ...(env.GITHUB_APP_PRIVATE_KEY ? [] : ['GITHUB_PRIVATE_KEY'])],
    run: async () => {
      const headers = { Authorization: `Bearer ${require('../../utils/githubAppAuth').getAppJwt()}` };
      const { data } = await require('axios').get('https://api.github.com/app', { headers });
      const lacks = ['push', 'pull_request', 'issues'].filter((event) => !data.events.includes(event));
      if (lacks.length) throw new Error(`"${data.name}" works, but GitHub does not send it: ${lacks.join(', ')} (settings of the app > Permissions & events)`);
      return `"${data.name}", installed ${data.installations_count ?? '?'} times`;
    },
  },
  'AI: Groq': {
    needs: ['GROQ_API_KEY'],
    run: () => askModel('https://api.groq.com/openai/v1', env.GROQ_API_KEY, env.GROQ_MODEL || 'openai/gpt-oss-120b'),
  },
  'AI: Gemini (used when Groq does not answer)': {
    needs: env.GEMINI_API_KEY ? [] : ['GEMINI_API_KEY_SECONDARY'],
    run: () =>
      askModel(
        'https://generativelanguage.googleapis.com/v1beta/openai',
        env.GEMINI_API_KEY || env.GEMINI_API_KEY_SECONDARY,
        env.GEMINI_MODEL || 'gemini-3.8-flash'
      ),
  },
  'Photos (Cloudinary)': {
    needs: ['CLOUDINARY_CLOUD_NAME', 'CLOUDINARY_API_KEY', 'CLOUDINARY_API_SECRET'],
    run: async () => {
      await require('../../services/cloudinaryService').cloudinary.api.ping();
    },
  },
};

/** Why it failed, in the words of the service, and never with the address (it can hold a password). */
const reasonOf = (error) => {
  const { data, status } = error.response || {};
  const said = data?.error?.message || data?.error_description || data?.message || error.error?.message || error.message || String(error);
  return `${status ? `${status}: ` : ''}${said}`.replace(/\w+:\/\/\S+/g, '[address]').split('\n')[0].slice(0, 200);
};

const limited = (work) => {
  let timer;
  const late = new Promise((_, reject) => { timer = setTimeout(() => reject(new Error('no answer in time')), TIMEOUT_MS); });
  return Promise.race([work, late]).finally(() => clearTimeout(timer));
};

const check = async ({ needs, run }) => {
  const lacks = missing(...needs);
  if (lacks.length) return { mark: '-', text: `not set up (${lacks.join(', ')})` };
  try {
    return { mark: 'OK', text: (await limited(run())) || 'works' };
  } catch (error) {
    return { mark: 'FAILED', text: reasonOf(error) };
  }
};

const start = async () => {
  // The services write lines of their own; only the result matters here.
  const say = console.log;
  for (const level of ['log', 'warn', 'error', 'debug']) console[level] = () => {};
  const results = await Promise.all(Object.entries(CHECKS).map(async ([name, item]) => ({ name, ...(await check(item)) })));
  for (const { name, mark, text } of results) say(`${mark.padEnd(7)} ${name}: ${text}`);
  say('\nTo try by hand on the site: Google and GitHub login, connecting Google Calendar.');
  process.exit(results.some(({ mark }) => mark === 'FAILED') ? 1 : 0);
};

start();
