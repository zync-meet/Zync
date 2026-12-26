/**
 * Many people at once: `npm run test:load`, or with more of them `PEOPLE=400 npm run test:load`.
 *
 * Starts the server of the browser tests with a database of its own, fills it, lets
 * everybody open the app within a few seconds and then work for a while. It never
 * talks to a server on the internet.
 */
const { spawn } = require('node:child_process');
const { generateKeyPairSync, randomUUID } = require('node:crypto');
const { readFileSync } = require('node:fs');
const { createRequire } = require('node:module');
const path = require('node:path');

const load = createRequire(path.resolve(__dirname, '..', 'backend', 'index.js'));
const { io } = load('socket.io-client');
const Y = load('yjs');
const jwt = load('jsonwebtoken');

const SERVER = 'http://127.0.0.1:5000';
const PEOPLE = Number(process.env.PEOPLE) || 200;
const TEAM = 10;
const PROJECTS = 3;
const TASKS = 40;
const ARRIVE_MS = 10_000;
const WORK_MS = 25_000;
/** Pause between two actions of one person. */
const PAUSE_MS = 5_000;
const CLOCK_TICKS = 100;

const sleep = (ms) => new Promise((done) => { setTimeout(done, ms); });
const pick = (list) => list[Math.floor(Math.random() * list.length)];
const inGroups = async (items, size, work) => {
  for (let i = 0; i < items.length; i += size) await Promise.all(items.slice(i, i + size).map(work));
};

// Logins with a real signature, which is as much work for the server as Google's.
const { publicKey, privateKey } = generateKeyPairSync('rsa', { modulusLength: 2048, publicKeyEncoding: { type: 'spki', format: 'pem' }, privateKeyEncoding: { type: 'pkcs8', format: 'pem' } });
const tokenFor = (uid) =>
  jwt.sign({ uid, email: `${uid}@example.com`, email_verified: true, auth_time: Math.floor(Date.now() / 1000) }, privateKey, { algorithm: 'RS256', expiresIn: '1h' });

const times = new Map();
const failures = new Map();
const note = (name, ms) => times.set(name, [...(times.get(name) || []), ms]);
const failed = (name) => failures.set(name, (failures.get(name) || 0) + 1);

let measuring = false;
const ask = async (person, method, where, body, name = `${method} ${where}`) => {
  const start = performance.now();
  try {
    const response = await fetch(`${SERVER}/api${where}`, {
      method,
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${person.token}`, 'X-Forwarded-For': person.address },
      body: body && JSON.stringify(body),
    });
    const text = await response.text();
    if (!response.ok) throw new Error(`${response.status} ${text.slice(0, 200)}`);
    if (measuring) note(name, performance.now() - start);
    return text ? JSON.parse(text) : null;
  } catch (error) {
    if (!measuring) throw new Error(`${name}: ${error.message}`);
    failed(`${name}: ${error.message}`);
    return null;
  }
};

const chatOf = (a, b) => [a.uid, b.uid].sort().join('_');

const fill = async () => {
  const people = Array.from({ length: PEOPLE }, (_, i) => ({ uid: `load${i}`, token: tokenFor(`load${i}`), address: `10.0.${i >> 8}.${i & 255}` }));
  await inGroups(people, 40, (person) => ask(person, 'POST', '/users/sync', { displayName: `Person ${person.uid}`, timezone: 'Europe/Berlin' }));
  const teams = [];
  for (let i = 0; i < people.length; i += TEAM) teams.push(people.slice(i, i + TEAM));
  await inGroups(teams, 10, async (members) => {
    const [owner, ...others] = members;
    const team = await ask(owner, 'POST', '/teams/create', { name: 'Load team', type: 'Other' });
    for (const other of others) {
      await ask(other, 'POST', '/teams/join', { inviteCode: team.inviteCode });
      await ask(owner, 'POST', `/teams/${team.id}/accept-member`, { userId: other.uid });
    }
    const projects = [];
    for (let i = 0; i < PROJECTS; i += 1) {
      const project = await ask(owner, 'POST', '/projects', { name: `Project ${i}` });
      for (const other of others) {
        const sent = await ask(owner, 'POST', `/chat/${chatOf(owner, other)}/messages`, { clientId: randomUUID(), type: 'project-invite', projectId: project.id });
        await ask(other, 'POST', `/chat/messages/${sent.id}/join`);
      }
      const steps = project.steps.map((step) => step.id || step._id);
      await Promise.all(Array.from({ length: TASKS }, (_, n) =>
        ask(owner, 'POST', `/projects/${project.id}/steps/${steps[n % steps.length]}/tasks`, { title: `Task ${n}`, assignedTo: members[n % members.length].uid })));
      const filled = await ask(owner, 'GET', `/projects/${project.id}`);
      projects.push({ id: project.id, steps, tasks: filled.steps.flatMap((step) => step.tasks.map((task) => `/projects/${project.id}/steps/${step.id || step._id}/tasks/${task.id || task._id}`)) });
    }
    const shared = await ask(owner, 'POST', '/notes', { title: 'Shared', content: [] });
    for (const other of others) await ask(owner, 'POST', `/notes/${shared.id || shared._id}/share`, { email: `${other.uid}@example.com`, role: 'editor' });
    members.forEach((member) => Object.assign(member, { projects, friends: members.filter((other) => other !== member), note: shared.id || shared._id }));
  });
  return people;
};

const connect = (person, name) => {
  const socket = io(`${SERVER}${name}`, { auth: { token: person.token }, transports: ['websocket'], forceNew: false });
  socket.on('connect_error', (error) => failed(`socket ${name}: ${error.message}`));
  person.sockets.push(socket);
  return socket;
};

/** What the web app does when somebody opens it. */
const open = async (person) => {
  person.sockets = [];
  const start = performance.now();
  await Promise.all([ask(person, 'POST', '/sessions/active', { day: new Date().toISOString().slice(0, 10) }), ask(person, 'POST', '/users/sync', { displayName: `Person ${person.uid}`, timezone: 'Europe/Berlin' })]);
  connect(person, '/notifications').on('notifications-changed', () => ask(person, 'GET', '/notifications'));
  connect(person, '/presence');
  person.tasks = connect(person, '/tasks');
  person.chat = connect(person, '/chat');
  person.chat.on('new-message', ({ text }) => {
    const sentAt = Number(/^sent (\d+)/.exec(text)?.[1]);
    if (sentAt) note('LIVE a message reaches the other person', Date.now() - sentAt);
  });
  await Promise.all(['/users/me', '/users', '/notifications', '/chat', '/projects', `/meet/user/${person.uid}`].map((where) =>
    ask(person, 'GET', where, undefined, where.startsWith('/meet') ? 'GET /meet/user/:id' : `GET ${where}`)));
  note('PAGE the dashboard has all its data', performance.now() - start);
};

const openNote = async (person) => {
  const socket = person.notes || (person.notes = connect(person, '/notes'));
  if (!person.doc) {
    const start = performance.now();
    const answer = await socket.timeout(10_000).emitWithAck('yjs-join', { noteId: person.note }).catch((error) => ({ reason: error.message }));
    if (!answer.ok) { failed(`note: ${answer.reason}`); return false; }
    note('LIVE a shared note opens', performance.now() - start);
    person.doc = new Y.Doc();
  }
  return true;
};

const actions = {
  async project(person) {
    const { id } = pick(person.projects);
    person.tasks.emit('join-project', id);
    await ask(person, 'GET', `/projects/${id}`, undefined, 'GET /projects/:id');
  },
  async tasks(person) { await ask(person, 'GET', '/projects'); },
  async editTask(person) {
    await ask(person, 'PUT', pick(pick(person.projects).tasks), { status: pick(['Ready', 'In Progress', 'Done']) }, 'PUT a task');
  },
  async addTask(person) {
    const project = pick(person.projects);
    await ask(person, 'POST', `/projects/${project.id}/steps/${pick(project.steps)}/tasks`, { title: 'New', assignedTo: pick(person.friends).uid }, 'POST a task');
  },
  async message(person) {
    const chatId = chatOf(person, pick(person.friends));
    person.chat.emit('typing', { chatId, isTyping: true, name: person.uid });
    await ask(person, 'POST', `/chat/${chatId}/messages`, { clientId: randomUUID(), type: 'text', text: `sent ${Date.now()}` }, 'POST a message');
  },
  async readChat(person) {
    const chatId = chatOf(person, pick(person.friends));
    await ask(person, 'GET', `/chat/history/${chatId}`, undefined, 'GET /chat/history/:id');
    await ask(person, 'POST', `/chat/${chatId}/read`, {}, 'POST /chat/:id/read');
  },
  async writeNote(person) {
    if (!(await openNote(person))) return;
    for (let i = 0; i < 10; i += 1) {
      const before = Y.encodeStateVector(person.doc);
      person.doc.getText('load').insert(0, 'word ');
      const start = performance.now();
      const answer = await person.notes.timeout(10_000).emitWithAck('yjs-update', { noteId: person.note, update: Y.encodeStateAsUpdate(person.doc, before) }).catch((error) => ({ reason: error.message }));
      if (answer.ok) note('LIVE a change in a note is taken', performance.now() - start);
      else failed(`note change: ${answer.reason}`);
      await sleep(200);
    }
  },
};
const MIX = ['project', 'project', 'project', 'tasks', 'editTask', 'editTask', 'addTask', 'message', 'message', 'message', 'readChat', 'writeNote'];

const work = async (person, until) => {
  await sleep(PAUSE_MS * Math.random());
  while (Date.now() < until) {
    await actions[pick(MIX)](person);
    await sleep(PAUSE_MS * (0.5 + Math.random()));
  }
};

const start = async () => {
  if (await fetch(`${SERVER}/health`).then(() => true, () => false)) throw new Error('Stop the server on port 5000 first');
  // As much memory as Node takes on a computer with 512 MB.
  const server = spawn(process.execPath, ['--max-old-space-size=256', ...(process.env.PROFILE ? ['--cpu-prof', `--cpu-prof-dir=${process.env.PROFILE}`] : []), path.join(__dirname, 'start-server.cjs')], {
    stdio: ['ignore', 'inherit', 'inherit'],
    env: { ...process.env, LOAD_TEST_KEY: publicKey },
  });
  process.on('exit', () => server.kill());
  for (let i = 0; i < 60; i += 1) {
    if (await fetch(`${SERVER}/health`).then((response) => response.ok, () => false)) break;
    await sleep(500);
  }
  return server;
};

/** Seconds of processor time and MB of memory that the server took so far. */
const usage = ({ pid }) => {
  const fields = readFileSync(`/proc/${pid}/stat`, 'utf8').split(') ')[1].split(' ');
  const memory = /VmRSS:\s+(\d+)/.exec(readFileSync(`/proc/${pid}/status`, 'utf8'))[1];
  return { cpu: (Number(fields[11]) + Number(fields[12])) / CLOCK_TICKS, memory: Math.round(memory / 1024) };
};

const report = () => {
  const rows = [...times].map(([name, list]) => {
    const sorted = list.sort((a, b) => a - b);
    const at = (share) => Math.round(sorted[Math.min(sorted.length - 1, Math.floor(sorted.length * share))]);
    return { what: name, times: sorted.length, 'middle ms': at(0.5), '95% ms': at(0.95), 'worst ms': at(1) };
  });
  console.table(rows.sort((a, b) => a.what.localeCompare(b.what)));
};

const main = async () => {
  const server = await start();
  const people = await fill();
  await sleep(2_000);
  const empty = usage(server);
  measuring = true;

  await Promise.all(people.map(async (person, i) => { await sleep((i / people.length) * ARRIVE_MS); await open(person); }));
  const arrived = usage(server);
  const until = Date.now() + WORK_MS;
  await Promise.all(people.map((person) => work(person, until)));
  const done = usage(server);
  measuring = false;

  report();
  console.log(`${PEOPLE} people. Processor: ${Math.round(((arrived.cpu - empty.cpu) / PEOPLE) * 1000)} ms for each person who opens the app, then ${Math.round(((done.cpu - arrived.cpu) / (WORK_MS / 1000)) * 100)}% of one core while they work.`);
  console.log(`Memory: ${empty.memory} MB empty, ${done.memory} MB with everybody.`);
  console.log(failures.size ? `Failures: ${JSON.stringify([...failures], null, 1)}` : 'No failures.');
  people.forEach((person) => person.sockets.forEach((socket) => socket.disconnect()));
  await sleep(1_000);
  server.kill('SIGINT');
  await sleep(1_500);
  process.exit(failures.size ? 1 : 0);
};

main().catch((error) => { console.error(error); process.exit(1); });
