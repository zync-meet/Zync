const ProjectTask = require('../models/ProjectTask');
const Step = require('../models/Step');
const User = require('../models/User');
const { findTaskRefs } = require('../utils/taskRefs');
const { isMainRepo } = require('../utils/githubRepoAccess');
const { matchCommits } = require('./commitMatcher');
const { notify } = require('./notificationService');
const taskService = require('./taskService');

const MAX_COMMITS = 100;
const MAX_LINKED_COMMITS = 50;
const NOT_STARTED = ['Ready', 'Active'];
const normal = (status) => ({ Pending: 'Ready', Backlog: 'Ready', Completed: 'Done', 'In Review': 'PR Raised' })[status] || status;

const loadTasks = async (project) => {
  const stepIds = await Step.distinct('_id', { projectId: project._id });
  return ProjectTask.find({ stepId: { $in: stepIds } }).sort({ updatedAt: -1 }).lean();
};

const byRef = (tasks, project, repository) => (ref) => {
  if (ref.kind === 'task') return tasks.find((task) => task.number === ref.number);
  return isMainRepo(project, repository) ? tasks.find((task) => task.githubIssueNumber === ref.number) : undefined;
};

const uidOf = async (project, login) => {
  if (!login) return null;
  const user = await User.findOne({
    uid: { $in: [project.ownerUid, ...(project.team || [])] },
    'githubIntegration.username': String(login),
  })
    .select('uid')
    .lean();
  return user?.uid || null;
};

const save = ({ app, project, task, changes, login }) =>
  taskService.saveTaskChanges({ app, project, task, changes, actorUid: login || 'github' });

const tell = async ({ project, task, login, title, body, type = 'task-github' }) =>
  notify({
    userIds: taskService.peopleOnTask(project, task),
    type,
    title,
    body: `${taskService.taskLabel(task)}: ${body}`,
    link: taskService.taskLink(task._id),
    actorId: await uidOf(project, login),
    push: false,
  });

// --- Pull requests ----------------------------------------------------------

/** Numbers repeat between repositories, so the address decides when it is known. */
const isPullRequestOf = (task, pr) =>
  task.githubPrNumber === pr.number && (!task.githubPrUrl || !pr.html_url || task.githubPrUrl === pr.html_url);

/** The tasks a pull request belongs to: by its branch, its title, or "Fixes TASK-12" in its text. */
const tasksOfPullRequest = (tasks, pr, find) => {
  const branch = pr.head?.ref || '';
  const own = tasks.filter((task) => isPullRequestOf(task, pr) || (branch && task.githubBranchName === branch));
  const refs = [
    ...findTaskRefs(pr.title),
    ...findTaskRefs(pr.body).filter((ref) => ref.closes),
    // Zync's own branch names hold the task title, so a number in them means nothing.
    ...(own.length > 0 ? [] : findTaskRefs(branch.replace(/[/_]/g, ' '))),
  ];
  return [...new Set([...own, ...refs.map(find).filter(Boolean)])];
};

const pullRequestChanges = (task, pr, action) => {
  const current = isPullRequestOf(task, pr);
  const link = { githubPrNumber: pr.number, githubPrUrl: pr.html_url };
  if (action === 'closed') {
    // An older pull request says nothing about the one the task has now.
    if (task.githubPrNumber && !current && task.githubPrState !== 'closed') return null;
    if (pr.merged) return { ...link, githubPrState: 'merged', merged: true, status: 'Done' };
    if (!current) return null;
    return { githubPrState: 'closed', merged: false, ...(normal(task.status) === 'PR Raised' ? { status: 'In Progress' } : {}) };
  }
  if (current && (action === 'edited' || task.githubPrState === 'open')) return null;
  return { ...link, githubPrState: 'open', merged: false, status: 'PR Raised' };
};

const NEWS = {
  'PR Raised': (pr) => ['Pull request opened', `pull request #${pr.number} is ready to review`],
  Done: (pr) => ['Pull request merged', `pull request #${pr.number} was merged, so the task is done`],
  'In Progress': (pr) => ['Pull request closed', `pull request #${pr.number} was closed without merging`],
};

const handlePullRequest = async ({ app, project, payload }) => {
  const { action, pull_request: pr, sender } = payload;
  if (!pr || !['opened', 'reopened', 'edited', 'closed'].includes(action)) return 0;
  // An edited title can name a task that was missing at first, but it never reopens anything.
  if (action === 'edited' && pr.state !== 'open') return 0;
  const login = sender?.login;
  const tasks = await loadTasks(project);
  let count = 0;
  for (const task of tasksOfPullRequest(tasks, pr, byRef(tasks, project, payload.repository))) {
    const changes = pullRequestChanges(task, pr, action);
    if (!changes) continue;
    await save({ app, project, task, changes, login });
    count += 1;
    if (changes.status && changes.status !== task.status) {
      const [title, body] = NEWS[changes.status](pr);
      await tell({ project, task, login, title, body, type: changes.status === 'Done' ? 'task-done' : 'task-github' });
    }
  }
  return count;
};

// --- Commits ----------------------------------------------------------------

const shortCommit = (commit, login, matchedBy) => ({
  sha: String(commit.id || '').slice(0, 40),
  message: String(commit.message || '').split('\n')[0].slice(0, 200),
  url: commit.url || null,
  author: commit.author?.username || commit.author?.name || login || 'Unknown',
  date: commit.timestamp || new Date().toISOString(),
  matchedBy,
});

const isMerge = (commit) => /^merge (pull request|branch|remote-tracking)/i.test(String(commit.message || ''));

const handleCommits = async ({ app, project, payload }) => {
  const { repository, sender, ref = '' } = payload;
  const login = sender?.login;
  const commits = (payload.commits || []).slice(0, MAX_COMMITS);
  const branch = ref.replace(/^refs\/heads\//, '');
  const onMain = Boolean(repository?.default_branch) && branch === repository.default_branch;
  const tasks = await loadTasks(project);
  const find = byRef(tasks, project, repository);
  const branchTask = branch ? tasks.find((task) => task.githubBranchName === branch) : null;

  const work = new Map();
  const note = (task, commit, { finishes = false, matchedBy = 'number', extra = {} } = {}) => {
    const entry = work.get(task) || { commits: [], finishes: false, started: false, extra: {} };
    entry.commits.push(shortCommit(commit, login, matchedBy));
    entry.finishes ||= finishes;
    entry.started ||= matchedBy !== 'ai';
    Object.assign(entry.extra, extra);
    work.set(task, entry);
  };

  const unnamed = [];
  for (const commit of commits) {
    const message = String(commit.message || '');
    const found = new Map(
      findTaskRefs(message).map((item) => [find(item), item.closes && onMain]).filter(([task]) => task)
    );
    for (const code of message.match(/\b\d{10}\b/g) || []) {
      const task = tasks.find((item) => item.commitCode === code);
      if (task) found.set(task, true);
    }
    for (const [task, finishes] of found) note(task, commit, { finishes });
    if (branchTask && !found.has(branchTask)) {
      const completes = Boolean(branchTask.completionCommitMessage) && message.trim() === branchTask.completionCommitMessage.trim();
      note(branchTask, commit, {
        matchedBy: 'branch',
        finishes: completes,
        extra: completes ? { commitCode: String(commit.id).slice(0, 7) } : {},
      });
    } else if (found.size === 0 && !isMerge(commit)) {
      unnamed.push(commit);
    }
  }

  const known = new Set(tasks.flatMap((task) => (task.commits || []).map((commit) => commit.sha)));
  const matches = await matchCommits({
    commits: unnamed.filter((commit) => !known.has(String(commit.id))),
    tasks: tasks.filter((task) => task.number && normal(task.status) !== 'Done'),
    privateData: repository?.private !== false,
  });
  for (const match of matches) note(match.task, match.commit, { matchedBy: 'ai' });

  for (const [task, entry] of work) {
    const seen = new Set((task.commits || []).map((commit) => commit.sha));
    const fresh = entry.commits.filter((commit) => !seen.has(commit.sha));
    const status = normal(task.status);
    const changes = { ...entry.extra };
    if (entry.finishes && (status !== 'PR Raised' || onMain) && status !== 'Done') changes.status = 'Done';
    else if (entry.started && NOT_STARTED.includes(status)) changes.status = 'In Progress';
    if (fresh.length > 0) {
      const last = entry.commits.at(-1);
      Object.assign(changes, {
        commits: [...(task.commits || []), ...fresh].slice(-MAX_LINKED_COMMITS),
        commitMessage: last.message,
        commitUrl: last.url,
        commitAuthor: last.author,
        commitTimestamp: last.date,
      });
    }
    if (Object.keys(changes).length === 0) continue;
    await save({ app, project, task, changes, login });
    if (changes.status === 'Done') {
      await tell({ project, task, login, title: 'Task finished', body: 'a commit finished it', type: 'task-done' });
    }
  }
  return { tasks: work.size, commits: new Set([...work.values()].flatMap((entry) => entry.commits.map((commit) => commit.sha))).size };
};

module.exports = { handleCommits, handlePullRequest };
