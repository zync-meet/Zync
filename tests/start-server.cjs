/**
 * The server for the browser tests: the real one, with a database of its own in
 * memory and Google's emulator for logins. Only what would leave this computer
 * is replaced. The tests read sent emails at http://127.0.0.1:5001/mails.
 */
const http = require('node:http');
const { createRequire } = require('node:module');
const path = require('node:path');

const backend = path.resolve(__dirname, '..', 'backend');
const load = createRequire(path.join(backend, 'index.js'));

const mails = [];
const replace = (file, exports) => {
  const id = load.resolve(file);
  require.cache[id] = { id, filename: id, loaded: true, exports };
};

/** What the stand-in for the AI answers, by the first field of the form it has to fill in. */
const AI_ANSWERS = {
  highLevel: {
    highLevel: 'A small web app with one server.',
    frontend: { structure: 'React', pages: ['Home'], components: [], routing: '' },
    backend: { structure: 'Express', apis: ['GET /plants'], controllers: [], services: [], authFlow: '' },
    database: { design: 'MongoDB', collections: ['Plant'], relationships: [] },
    apiFlow: '',
    integrations: ['Node'],
  },
  reply: { reply: 'A cache keeps common pages fast.', changes: [{ action: 'add', kind: 'service', name: 'Cache', newName: '' }] },
  tasks: {
    tasks: [
      { title: 'Add a payment page', description: '', priority: 'High', step: 'General' },
      { title: 'Write the help page', description: '', priority: 'Low', step: 'General' },
    ],
  },
};
const aiAnswer = (body) => {
  if (JSON.stringify(body.messages).includes('AI-IS-DOWN')) throw new Error('stand-in: down');
  const [field] = Object.keys(body.response_format.json_schema.schema.properties);
  return { choices: [{ finish_reason: 'stop', message: { content: JSON.stringify(AI_ANSWERS[field]) } }] };
};

/** Two repositories on GitHub for everyone who connects. The name of a token decides how GitHub treats it. */
const reposOf = new Map();
const newRepos = () =>
  ['garden-app', 'old-notes'].map((name, index) => ({
    id: index + 1,
    name,
    owner: { login: 'octo-gardener', avatar_url: '' },
    html_url: `https://github.com/octo-gardener/${name}`,
    description: index ? '' : 'Plans for the garden',
    homepage: null,
    topics: index ? [] : ['plants'],
    language: 'TypeScript',
    stargazers_count: index,
    forks_count: 0,
    visibility: index ? 'private' : 'public',
    updated_at: new Date(Date.now() - index * 86_400_000).toISOString(),
    permissions: { admin: true },
  }));
const githubAnswer = (method, path, token, body) => {
  if (path === '/user') return { login: 'octo-gardener' };
  if (token.includes('expired')) return 401;
  if (path.startsWith('/user/repos')) {
    if (!reposOf.has(token)) reposOf.set(token, newRepos());
    return reposOf.get(token);
  }
  const repo = reposOf.get(token)?.find(({ name }) => path.startsWith(`/repos/octo-gardener/${name}`));
  if (repo && method === 'patch') return Object.assign(repo, body);
  if (repo && method === 'put' && path.endsWith('/topics')) return Object.assign(repo, { topics: body.names });
  if (path.endsWith('/events?per_page=30')) return [];
  if (path === '/graphql') return { data: { user: { contributionsCollection: { contributionCalendar: { weeks: [] } } } } };
  if (path.startsWith('/users/')) return { login: 'octo-gardener', name: 'Octo Gardener', public_repos: 2, followers: 3, following: 1 };
  return 404;
};

/** Answers for GitHub and the AI. Every other request of the server goes where it should. */
const standInForOthers = () => {
  const axios = load('axios');
  const send = axios.getAdapter(axios.defaults.adapter);
  axios.defaults.adapter = async (config) => {
    const { host, pathname, search } = new URL(config.url);
    const isGitHub = host === 'api.github.com';
    if (!isGitHub && !host.includes('groq')) return send(config);
    const body = config.data ? JSON.parse(config.data) : null;
    const token = String(config.headers.Authorization).replace('Bearer ', '');
    const data = isGitHub ? githubAnswer(config.method, pathname + search, token, body) : aiAnswer(body);
    const status = typeof data === 'number' ? data : 200;
    const response = { status, data: status === 200 ? data : { message: 'refused' }, headers: {}, config };
    if (status === 200) return response;
    throw new axios.AxiosError(`stand-in: ${status}`, 'ERR_BAD_REQUEST', config, null, response);
  };
};

const start = async () => {
  const { MongoMemoryServer } = load('mongodb-memory-server');
  const database = await MongoMemoryServer.create();

  Object.assign(process.env, {
    SUPPORT_RECIPIENTS: 'support@example.com',
    NODE_ENV: 'development',
    PORT: '5000',
    LOG_LEVEL: 'warn',
    MONGO_URI: database.getUri('zync'),
    REDIS_URL: '',
    FRONTEND_URL: 'http://localhost:8081',
    ALLOWED_ORIGINS: 'http://localhost:8081',
    ENCRYPTION_KEY: 'only-for-the-tests-0123456789abc',
    MASTER_ENCRYPTION_KEY: 'only-for-the-tests-0123456789abc',
    GROQ_API_KEY: 'stand-in',
    GCLOUD_PROJECT: 'demo-zync',
    FIREBASE_AUTH_EMULATOR_HOST: '127.0.0.1:9099',
    GCP_SERVICE_ACCOUNT_KEY: '{"project_id":"demo-zync","client_email":"demo@demo-zync.iam.gserviceaccount.com"}',
  });

  const { listOf, supportAddresses } = load('./services/mailer.js');
  const sendZyncEmail = async (to, subject, html, text) => {
    // The load test sends thousands, and nobody reads them.
    if (!process.env.LOAD_TEST_KEY) mails.push({ to, subject, html, text });
    return { id: String(mails.length) };
  };
  const sendToAny = async (people, ...mail) => {
    await Promise.all(people.map((to) => sendZyncEmail(to, ...mail)));
    return true;
  };
  replace('./services/mailer.js', { listOf, sendToAny, sendZyncEmail, supportAddresses });
  replace('./services/googleMeet.js', { createInstantMeet: async () => 'https://meet.google.com/abc-defg-hij' });
  standInForOthers();
  http
    .createServer((request, response) => {
      response.setHeader('Content-Type', 'application/json');
      response.end(JSON.stringify(mails));
    })
    .listen(5001, '127.0.0.1');

  load('./index.js');
  // The load test has no emulator: it signs its own logins.
  if (process.env.LOAD_TEST_KEY) {
    load('firebase-admin/auth').getAuth().verifyIdToken = async (token) =>
      load('jsonwebtoken').verify(token, process.env.LOAD_TEST_KEY, { algorithms: ['RS256'] });
  }
};

start();
