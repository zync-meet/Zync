const Project = require('../models/Project');
const ProjectTask = require('../models/ProjectTask');
const Step = require('../models/Step');
const User = require('../models/User');
const { getInstallationAccess, getInstallationOctokit } = require('../utils/githubInstallation');
const { isMainRepo } = require('../utils/githubRepoAccess');
const { RequestError } = require('../utils/requestError');
const { MAX } = require('../utils/taskFields');
const { reserveTaskNumbers } = require('../utils/taskNumbers');
const { notify } = require('./notificationService');
const taskService = require('./taskService');
const { invalidateProjectCache } = require('../utils/projectCache');

const PER_PAGE = 100;
const MAX_PAGES = 10;
const OVERLAP_MS = 5 * 60 * 1000;
const ISSUES = '/repos/{owner}/{repo}/issues';
const lower = (value) => String(value || '').toLowerCase();
const issueKey = (project, number) => `${project._id}:${number}`;

const labelNames = (issue) => (issue.labels || []).map((label) => (typeof label === 'string' ? label : label.name)).filter(Boolean);
/** GitHub allows more and longer labels than Zync does. Zync shows these ones and leaves the rest alone. */
const shownLabels = (names) => names.filter((name) => name.length <= MAX.label).slice(0, MAX.labels);
const sameList = (a, b) => [...a].sort().join('\n') === [...b].sort().join('\n');

const loadMembers = async (project) => {
  const users = await User.find({ uid: { $in: [project.ownerUid, ...(project.team || [])] } })
    .select('uid displayName email githubIntegration')
    .lean();
  const connected = users.filter((user) => user.githubIntegration?.username);
  const byLogin = new Map(connected.map((user) => [lower(user.githubIntegration.username), user]));
  const loginByUid = new Map(connected.map((user) => [user.uid, user.githubIntegration.username]));
  return { byLogin, find: (login) => byLogin.get(lower(login)), loginOf: (uid) => loginByUid.get(uid) };
};

const assignmentFields = (user) => ({
  assignedTo: user?.uid || null,
  assignedToName: user ? taskService.nameOf(user) : null,
  assignedUserIds: user ? [user.uid] : [],
});

const explain = (error) => {
  if (error instanceof RequestError) return error.message;
  if (error.code?.startsWith('GITHUB_')) return 'The Zync GitHub App is not installed for the project owner.';
  const status = error.status || error.response?.status;
  if (status === 404 || status === 410) return 'GitHub cannot find this Issue. It may have been deleted, or Issues may be turned off.';
  if (status === 403) return 'The Zync GitHub App is not allowed to change Issues in this repository.';
  return 'GitHub did not answer.';
};

const connect = async (project) => {
  const { githubRepoOwner: owner, githubRepoName: repo } = project;
  if (!owner || !repo) throw new RequestError(400, 'This project is not linked to a GitHub repository');
  const octokit = await getInstallationOctokit(project.ownerUid);
  return (route, options = {}) => octokit.request(route, { owner, repo, ...options }).then((response) => response.data);
};

// --- GitHub to Zync ---------------------------------------------------------

const addTasks = async ({ app, project, issues, members }) => {
  if (issues.length === 0) return 0;
  const step = await taskService.defaultStep(project);
  const first = await reserveTaskNumbers(project._id, issues.length);
  const now = Date.now();
  const tasks = issues.map((issue, index) => ({
    title: issue.title,
    description: issue.body || null,
    labels: shownLabels(labelNames(issue)),
    status: 'Ready',
    number: first + index,
    order: now + index,
    createdBy: members.find(issue.user?.login)?.uid || project.ownerUid,
    stepId: step._id,
    ...assignmentFields((issue.assignees || []).map((person) => members.find(person.login)).find(Boolean)),
    githubIssueKey: issueKey(project, issue.number),
    githubIssueNumber: issue.number,
    githubIssueUrl: issue.html_url,
    githubIssueUpdatedAt: issue.updated_at,
  }));
  const saved = await ProjectTask.insertMany(tasks, { ordered: false }).catch((error) => {
    // Another request added the same Issue at the same moment.
    if (error.code !== 11000) throw error;
    return error.insertedDocs || [];
  });
  if (saved.length === 0) return 0;
  await invalidateProjectCache(project, tasks.map((task) => task.assignedTo));
  await taskService.broadcastTask({ app, project, taskId: saved[0]._id, actorUid: 'github' });
  return saved.length;
};

const changesFrom = ({ issue, task, members, assignment }) => {
  const changes = {
    title: issue.title,
    description: issue.body || null,
    labels: shownLabels(labelNames(issue)),
  };
  if (issue.state === 'closed') changes.status = 'Done';
  else if (task.status === 'Done') changes.status = 'Ready';
  const login = members.loginOf(task.assignedTo);
  if (assignment?.action === 'assigned') {
    const user = members.find(assignment.login);
    if (user) Object.assign(changes, assignmentFields(user));
  } else if (assignment?.action === 'unassigned') {
    if (login && lower(login) === lower(assignment.login)) Object.assign(changes, assignmentFields(null));
  }

  const waiting = new Set(task.githubIssuePending || []);
  for (const field of Object.keys(changes)) {
    const unchanged = field === 'labels'
      ? sameList(changes.labels, task.labels || [])
      : (changes[field] || null) === (task[field] || null);
    // A change made in Zync that GitHub has not heard of yet wins.
    if (unchanged || waiting.has(field)) delete changes[field];
  }
  if (!('assignedTo' in changes)) {
    delete changes.assignedToName;
    delete changes.assignedUserIds;
  }
  return changes;
};

const updateFromIssue = async ({ app, project, task, issue, members, assignment = null, actorName = 'GitHub' }) => {
  const changes = changesFrom({ issue, task, members, assignment });
  const seen = { githubIssueUpdatedAt: issue.updated_at, githubIssueUrl: issue.html_url };
  if (Object.keys(changes).length === 0) {
    await ProjectTask.updateOne({ _id: task._id }, { $set: seen }, { timestamps: false });
    return false;
  }
  await taskService.saveTaskChanges({ app, project, task, changes: { ...changes, ...seen }, actorUid: 'github', fromIssue: true });
  const link = taskService.taskLink(task._id);
  if (changes.assignedTo) {
    notify({
      userIds: [changes.assignedTo],
      type: 'task-assigned',
      title: 'New Task Assigned',
      body: `${actorName} gave you ${taskService.taskLabel(task)} in ${project.name}`,
      link,
    });
  }
  if (changes.status === 'Done') {
    notify({
      userIds: taskService.peopleOnTask(project, task),
      type: 'task-done',
      title: 'Issue closed on GitHub',
      body: `${actorName} closed the Issue of ${taskService.taskLabel(task)}`,
      link,
      push: false,
    });
  }
  return true;
};

const UNLINK = {
  $unset: {
    githubIssueKey: 1, githubIssueNumber: 1, githubIssueUrl: 1, githubIssueUpdatedAt: 1, githubIssuePushedAt: 1,
    githubIssuePending: 1, githubIssueError: 1,
  },
};

// Issues that Zync is creating right now: their "opened" event can arrive
// before Zync has saved the number.
const creating = new Map();

/** Applies one `issues` event from GitHub to a project that has the sync turned on. */
const handleIssueEvent = async ({ app, project, payload }) => {
  const { action, issue, assignee, sender } = payload;
  if (!project.githubIssueSync || !issue || issue.pull_request || !isMainRepo(project, payload.repository)) return 'ignored';
  await creating.get(String(project._id));
  const task = await ProjectTask.findOne({ githubIssueKey: issueKey(project, issue.number) }).lean();
  if (action === 'deleted' || action === 'transferred') {
    if (!task) return 'ignored';
    await ProjectTask.updateOne({ _id: task._id }, UNLINK);
    await invalidateProjectCache(project, [task.assignedTo]);
    await taskService.broadcastTask({ app, project, taskId: task._id, actorUid: 'github' });
    return 'unlinked';
  }
  const members = await loadMembers(project);
  if (!task) {
    if (issue.state !== 'open' || (project.githubIssuesIgnored || []).includes(issue.number)) return 'ignored';
    return (await addTasks({ app, project, issues: [issue], members })) ? 'added' : 'ignored';
  }
  const updatedAt = new Date(issue.updated_at);
  // Events can arrive late. Zync already knows something newer.
  if (updatedAt < task.githubIssueUpdatedAt || updatedAt <= task.githubIssuePushedAt) return 'old';
  const changed = await updateFromIssue({
    app, project, task, issue, members, assignment: { action, login: assignee?.login }, actorName: sender?.login,
  });
  return changed ? 'updated' : 'unchanged';
};

// --- Zync to GitHub ---------------------------------------------------------

const queues = new Map();
/** Runs the work for one task in order, so an older change can never overwrite a newer one. */
const inOrder = (taskId, work) => {
  const id = String(taskId);
  const next = (queues.get(id) || Promise.resolve()).then(work, work);
  queues.set(id, next);
  const forget = () => queues.get(id) === next && queues.delete(id);
  next.then(forget, forget);
  return next;
};

const issueFields = async ({ request, project, task, fields }) => {
  const body = {};
  if (fields.has('title')) body.title = task.title;
  if (fields.has('description')) body.body = task.description || '';
  if (fields.has('status')) {
    const done = task.status === 'Done';
    Object.assign(body, { state: done ? 'closed' : 'open', state_reason: done ? 'completed' : 'reopened' });
  }
  if (fields.has('labels') || fields.has('assignedTo')) {
    const issue = await request(`GET ${ISSUES}/{issue_number}`, { issue_number: task.githubIssueNumber });
    if (fields.has('labels')) {
      const names = labelNames(issue);
      const shown = shownLabels(names);
      body.labels = [...new Set([...names.filter((name) => !shown.includes(name)), ...(task.labels || [])])];
    }
    if (fields.has('assignedTo')) {
      const members = await loadMembers(project);
      const logins = (issue.assignees || []).map((person) => person.login);
      const shown = logins.find((login) => members.find(login));
      const login = members.loginOf(task.assignedTo);
      body.assignees = [...new Set([...logins.filter((name) => name !== shown), ...(login ? [login] : [])])];
    }
  }
  return body;
};

const push = async ({ app, projectId, taskId, fields }) => {
  const [project, task] = await Promise.all([Project.findById(projectId).lean(), ProjectTask.findById(taskId).lean()]);
  if (!project?.githubIssueSync || !task?.githubIssueKey) return;
  const all = new Set([...fields, ...(task.githubIssuePending || [])]);
  if (all.size === 0) return;
  let update;
  try {
    const request = await connect(project);
    const body = await issueFields({ request, project, task, fields: all });
    const issue = await request(`PATCH ${ISSUES}/{issue_number}`, { issue_number: task.githubIssueNumber, ...body });
    update = {
      $set: { githubIssueUpdatedAt: issue.updated_at, githubIssuePushedAt: issue.updated_at, githubIssueError: null },
      $pull: { githubIssuePending: { $in: [...all] } },
    };
  } catch (error) {
    console.warn(`[issues] Could not update Issue ${task.githubIssueKey}:`, error.status || '', error.message);
    update = { $set: { githubIssueError: explain(error) } };
  }
  await ProjectTask.updateOne({ _id: taskId }, update, { timestamps: false });
  if ((task.githubIssueError || null) !== (update.$set.githubIssueError || null)) {
    await invalidateProjectCache(project, [task.assignedTo]);
    await taskService.broadcastTask({ app, project, taskId, actorUid: 'github' });
  }
};

/** Sends changed task fields to the Issue in the background. A failure is saved on the task. */
const pushToIssue = ({ app, project, taskId, fields = [] }) =>
  inOrder(taskId, () => push({ app, projectId: project._id, taskId, fields })).catch((error) =>
    console.error('[issues] Could not save the result of a push:', error.message)
  );

const createIssue = async ({ app, project, task }) => {
  if (!project.githubIssueSync) throw new RequestError(400, 'Turn on Issues sync for this project first');
  const id = String(project._id);
  const work = inOrder(task._id, async () => {
    const fresh = await ProjectTask.findById(task._id).lean();
    if (!fresh) throw new RequestError(404, 'Task not found');
    if (fresh.githubIssueKey) throw new RequestError(400, 'This task already has an Issue');
    const login = (await loadMembers(project)).loginOf(fresh.assignedTo);
    let issue;
    try {
      const request = await connect(project);
      issue = await request(`POST ${ISSUES}`, {
        title: fresh.title,
        body: fresh.description || '',
        labels: fresh.labels || [],
        ...(login ? { assignees: [login] } : {}),
      });
    } catch (error) {
      console.warn('[issues] Could not create an Issue:', error.status || '', error.message);
      throw new RequestError(502, `The Issue was not created. ${explain(error)}`);
    }
    await ProjectTask.updateOne(
      { _id: task._id },
      {
        $set: {
          githubIssueKey: issueKey(project, issue.number),
          githubIssueNumber: issue.number,
          githubIssueUrl: issue.html_url,
          githubIssueUpdatedAt: issue.updated_at,
          githubIssuePushedAt: issue.updated_at,
          githubIssuePending: fresh.status === 'Done' ? ['status'] : [],
        },
      }
    );
    return fresh.status === 'Done';
  });
  const settled = Promise.allSettled([creating.get(id), work]);
  creating.set(id, settled);
  settled.then(() => creating.get(id) === settled && creating.delete(id));

  const mustClose = await work;
  await invalidateProjectCache(project, [task.assignedTo]);
  await taskService.broadcastTask({ app, project, taskId: task._id, actorUid: 'github' });
  if (mustClose) pushToIssue({ app, project, taskId: task._id });
};

// --- Turning the sync on, and catching up -----------------------------------

const listIssues = async (request, options) => {
  const issues = [];
  for (let page = 1; page <= MAX_PAGES; page += 1) {
    const batch = await request(`GET ${ISSUES}`, { ...options, sort: 'created', direction: 'asc', per_page: PER_PAGE, page });
    issues.push(...batch.filter((issue) => !issue.pull_request));
    if (batch.length < PER_PAGE) return { issues, complete: true };
  }
  return { issues, complete: false };
};

const projectTasks = async (project, filter) => {
  const stepIds = await Step.distinct('_id', { projectId: project._id });
  return ProjectTask.find({ stepId: { $in: stepIds }, ...filter }).lean();
};

/** Brings both sides together: first what waits in Zync, then what is new on GitHub. */
const syncNow = async ({ app, project }) => {
  const startedAt = Date.now();
  const waiting = await projectTasks(project, { 'githubIssuePending.0': { $exists: true } });
  for (const task of waiting) await pushToIssue({ app, project, taskId: task._id });

  let request;
  let lists;
  try {
    request = await connect(project);
    lists = [await listIssues(request, { state: 'open' })];
    if (project.githubIssuesSyncedAt) {
      const since = new Date(new Date(project.githubIssuesSyncedAt).getTime() - OVERLAP_MS).toISOString();
      lists.push(await listIssues(request, { state: 'closed', since }));
    }
  } catch (error) {
    throw error instanceof RequestError ? error : new RequestError(502, `Issues could not be read. ${explain(error)}`);
  }
  const issues = lists.flatMap((list) => list.issues);
  const linked = new Map((await projectTasks(project, { githubIssueNumber: { $gt: 0 } })).map((task) => [task.githubIssueNumber, task]));
  const members = await loadMembers(project);
  const ignored = new Set(project.githubIssuesIgnored || []);
  let updated = 0;
  for (const issue of issues.filter((item) => linked.has(item.number))) {
    // Changed again from Zync after this list was read.
    if (new Date(issue.updated_at) < linked.get(issue.number).githubIssuePushedAt) continue;
    if (await updateFromIssue({ app, project, task: linked.get(issue.number), issue, members })) updated += 1;
  }
  const added = await addTasks({
    app, project, members,
    issues: issues.filter((issue) => issue.state === 'open' && !linked.has(issue.number) && !ignored.has(issue.number)),
  });
  await Project.updateOne({ _id: project._id }, { $set: { githubIssuesSyncedAt: new Date(startedAt) } }, { timestamps: false });
  return { added, updated, complete: lists.every((list) => list.complete) };
};

const syncState = (project) => ({
  enabled: Boolean(project.githubIssueSync),
  syncedAt: project.githubIssuesSyncedAt || null,
  live: project.githubIssueLive !== false,
});

const turnOn = async ({ app, project }) => {
  let info;
  try {
    info = await (await connect(project))('GET /repos/{owner}/{repo}');
  } catch (error) {
    throw error instanceof RequestError
      ? error
      : new RequestError(400, 'Zync cannot open this repository. On GitHub, give the Zync app access to it.');
  }
  if (info.has_issues === false) throw new RequestError(400, 'Issues are turned off in the settings of this GitHub repository');
  const access = await getInstallationAccess(project.ownerUid);
  if (access && access.permissions?.issues !== 'write') {
    throw new RequestError(
      400,
      'The Zync GitHub App has no permission for Issues yet. On GitHub, open Settings, then Applications, then Zync, and accept the new permission.'
    );
  }
  const githubIssueLive = !access || (access.events || []).includes('issues');
  await Project.updateOne({ _id: project._id }, { $set: { githubIssueSync: true, githubIssueLive } });
  const enabled = { ...project, githubIssueSync: true, githubIssueLive };
  try {
    return await syncNow({ app, project: enabled });
  } catch (error) {
    await Project.updateOne({ _id: project._id }, { $set: { githubIssueSync: false } });
    throw error;
  }
};

const turnOff = (project) => Project.updateOne({ _id: project._id }, { $set: { githubIssueSync: false } });

/** The project now belongs to another repository, so its tasks no longer match any Issues. */
const forgetIssues = async (project) => {
  const stepIds = await Step.distinct('_id', { projectId: project._id });
  await ProjectTask.updateMany({ stepId: { $in: stepIds }, githubIssueKey: { $exists: true } }, UNLINK);
  await Project.updateOne(
    { _id: project._id },
    { $set: { githubIssueSync: false, githubIssuesIgnored: [] }, $unset: { githubIssuesSyncedAt: 1 } }
  );
};

module.exports = { createIssue, forgetIssues, handleIssueEvent, pushToIssue, syncNow, syncState, turnOff, turnOn };
