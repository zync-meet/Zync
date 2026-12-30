const cache = require('../utils/cache');
const Project = require('../models/Project');
const User = require('../models/User');
const {
  DELIVERY_CATCHUP_BATCH_SIZE,
  DELIVERY_CATCHUP_MAX_BATCHES,
} = require('../config/freeTierLimits');
const { invalidateInstallationCaches, persistInstallationId } = require('../utils/githubInstallation');
const { findLinkedProjects } = require('../utils/githubRepoAccess');
const { emitToProjectMembers } = require('../utils/projectBroadcast');
const { handleCommits, handlePullRequest } = require('./githubTaskEvents');
const { handleIssueEvent } = require('./issueSyncService');

const isDebugWebhookEnabled =
  process.env.DEBUG_WEBHOOKS === 'true' || String(process.env.LOG_LEVEL || '').toLowerCase() === 'debug';

const debugWebhookLog = (...args) => {
  if (isDebugWebhookEnabled) console.log(...args);
};

const unique = (values) => [...new Set(values.filter(Boolean).map(String))];
const INSTALLED = ['created', 'unsuspend', 'new_permissions_accepted'];

const handleInstallation = async ({ action, installation }) => {
  if (!installation?.id) return { ignored: true, reason: 'installation_event_without_id' };
  const login = installation.account?.login;
  const user =
    (await User.findOne({ 'githubIntegration.installationId': String(installation.id) }).lean()) ||
    (login ? await User.findOne({ 'githubIntegration.username': String(login) }).lean() : null);
  if (!user) return { ignored: true, reason: 'installation_event_user_not_found' };

  if (action === 'deleted') {
    await User.updateOne(
      { uid: user.uid },
      { $set: { githubIntegration: { ...user.githubIntegration, installationId: null } } }
    );
  } else if (INSTALLED.includes(action)) {
    await persistInstallationId(user.uid, installation.id);
  }
  await invalidateInstallationCaches(user.uid);
  return { processed: true, action: `installation_${action}` };
};

const handlePush = async ({ app, projects, payload, deliveryId }) => {
  const { commits, repository, sender } = payload;
  if (!Array.isArray(commits) || commits.length === 0) return { ignored: true, reason: 'no_commits' };
  const kept = commits.slice(0, DELIVERY_CATCHUP_BATCH_SIZE * DELIVERY_CATCHUP_MAX_BATCHES);
  const changedFiles = unique(kept.flatMap((commit) => [...(commit.added || []), ...(commit.modified || []), ...(commit.removed || [])]));
  const now = new Date();

  for (const project of projects) {
    const linked = await handleCommits({ app, project, payload: { ...payload, commits: kept } });
    const summary = linked.tasks > 0
      ? `${linked.commits} commit(s) linked to ${linked.tasks} task(s)`
      : 'No commit was linked to a task';
    await Project.updateOne(
      { _id: project._id },
      {
        $set: {
          lastWebhookEventAt: now,
          lastWebhookCommitCount: kept.length,
          lastWebhookCommitShas: unique(kept.map((commit) => commit.id)),
          lastWebhookChangedFiles: changedFiles,
          lastWebhookPusher: sender?.login || null,
          lastWebhookAiSummary: summary,
          lastWebhookAiTaskMentions: linked.tasks,
          lastWebhookAiAnalyzedCommits: kept.length,
          lastWebhookDeliveryId: String(deliveryId || ''),
        },
      }
    );
    emitToProjectMembers(app.get('io'), project, 'projectUpdate', {
      projectId: String(project._id),
      eventType: 'github_push_aggregated',
      summary: {
        projectName: project.name,
        repository: repository?.full_name || null,
        commitCount: kept.length,
        changedFiles,
        pusher: sender?.login || null,
        aiSummary: summary,
        processedAt: now.toISOString(),
      },
    });
  }
  return {
    processed: true,
    projectId: String(projects[0]._id),
    commitCount: kept.length,
    changedFilesCount: changedFiles.length,
    droppedCommits: commits.length - kept.length,
  };
};

const forEachProject = async (projects, action, work) => {
  const results = [];
  for (const project of projects) results.push(await work(project));
  const touched = results.some((result) => result && result !== 'ignored');
  return touched ? { processed: true, action, results } : { ignored: true, reason: `${action}_without_effect`, results };
};

const processGithubWebhookJob = async ({ deliveryId, event, payload, getIo, getTaskIO }) => {
  if (event === 'installation' || event === 'installation_repositories') return handleInstallation(payload || {});
  if (!['push', 'pull_request', 'issues', 'member', 'repository'].includes(event)) {
    return { ignored: true, reason: `event_${event || 'unknown'}_ignored` };
  }

  const projects = await findLinkedProjects(payload?.repository, payload?.installation?.id);
  if (projects.length === 0) return { ignored: true, reason: 'no_linked_project' };
  const sockets = { io: getIo, taskIO: getTaskIO };
  const app = { get: (name) => sockets[name]?.() || null };
  debugWebhookLog(`[GitHub Worker] ${event} ${payload.action || ''} (${deliveryId}) for ${projects.length} project(s)`);

  if (event === 'push') return handlePush({ app, projects, payload, deliveryId });
  if (event === 'pull_request') {
    return forEachProject(projects, 'pull_request', (project) => handlePullRequest({ app, project, payload }));
  }
  if (event === 'issues') {
    return forEachProject(projects, 'issue', (project) => handleIssueEvent({ app, project, payload }));
  }
  if (event === 'member' && payload.action === 'added') {
    return forEachProject(projects, 'member_added', async (project) => {
      await cache.invalidate(`collaborator-assignees:${project._id}:${project.ownerUid}`, `projects:${project.ownerUid}`);
      return true;
    });
  }
  if (event === 'repository' && payload.action === 'deleted') {
    // The repository is gone, but the project and its tasks still belong to the team.
    return forEachProject(projects, 'repository_deleted', async (project) => {
      await Project.updateOne({ _id: project._id }, { $set: { githubDisconnectedAt: new Date(), githubIssueSync: false } });
      await cache.invalidate(...[project.ownerUid, ...(project.team || [])].map((uid) => `projects:${uid}`));
      await invalidateInstallationCaches(project.ownerUid);
      return true;
    });
  }
  return { ignored: true, reason: `${event}_${payload.action}_ignored` };
};

module.exports = { processGithubWebhookJob };
