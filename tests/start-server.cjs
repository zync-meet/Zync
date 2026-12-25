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
const standInForAi = () => {
  const axios = load('axios');
  const post = axios.post.bind(axios);
  axios.post = async (url, body, options) => {
    if (!String(url).includes('groq')) return post(url, body, options);
    if (JSON.stringify(body.messages).includes('AI-IS-DOWN')) throw new Error('stand-in: down');
    const [field] = Object.keys(body.response_format.json_schema.schema.properties);
    return { data: { choices: [{ finish_reason: 'stop', message: { content: JSON.stringify(AI_ANSWERS[field]) } }] } };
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
    mails.push({ to, subject, html, text });
    return { id: String(mails.length) };
  };
  const sendToAny = async (people, ...mail) => {
    await Promise.all(people.map((to) => sendZyncEmail(to, ...mail)));
    return true;
  };
  replace('./services/mailer.js', { listOf, sendToAny, sendZyncEmail, supportAddresses });
  replace('./services/googleMeet.js', { createInstantMeet: async () => 'https://meet.google.com/abc-defg-hij' });
  standInForAi();
  http
    .createServer((request, response) => {
      response.setHeader('Content-Type', 'application/json');
      response.end(JSON.stringify(mails));
    })
    .listen(5001, '127.0.0.1');

  load('./index.js');
};

start();
