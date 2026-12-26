const express = require('express');
const authMiddleware = require('../middleware/authMiddleware');
const ProjectTask = require('../models/ProjectTask');
const Step = require('../models/Step');
const issues = require('../services/issueSyncService');
const repos = require('../services/repoService');
const tasks = require('../services/taskService');
const { getInstallationOctokit } = require('../utils/githubInstallation');
const { getProjectWithSteps } = require('../utils/projectHelper');
const { handleErrors: handle, RequestError } = require('../utils/requestError');
const Project = require('../models/Project');
const { invalidateProjectCache } = require('../utils/projectCache');

const router = express.Router();

const loadAsOwner = async (req, message) => {
  const project = await tasks.loadProjectAsMember(req.params.projectId, req.user.uid);
  if (project.ownerUid !== req.user.uid) throw new RequestError(403, message);
  return project;
};

// --- The repository of a project ------------------------------------------------

/** Follows renamed repositories and marks deleted ones. */
router.post('/sync', authMiddleware, handle(async (req, res) => {
  res.json({ changed: await repos.checkRepos(req.user.uid) });
}));

router.get('/:projectId/repo', authMiddleware, handle(async (req, res) => {
  res.json(await repos.readRepoDetails(await loadAsOwner(req, 'Only the owner of the project can change the repository')));
}));

router.put('/:projectId/repo', authMiddleware, handle(async (req, res) => {
  await repos.updateRepo(await loadAsOwner(req, 'Only the owner of the project can change the repository'), req.body || {});
  res.json({ message: 'Saved on GitHub' });
}));

/** Who in the project can also open its repository. */
router.get('/:projectId/repo/people', authMiddleware, handle(async (req, res) => {
  res.json(await repos.listAccess(await loadAsOwner(req, 'Only the owner of the project can manage the repository')));
}));

router.put('/:projectId/repo/people/:uid', authMiddleware, handle(async (req, res) => {
  await repos.giveAccess(await loadAsOwner(req, 'Only the owner of the project can manage the repository'), req.params.uid);
  res.json({ message: 'GitHub sent an invitation' });
}));

// --- Commits and pull requests of a task ------------------------------------

router.get('/:projectId/steps/:stepId/tasks/:taskId/git-activity', authMiddleware, handle(async (req, res) => {
  const { project, task } = await tasks.loadTask(req.params.projectId, req.params.taskId, req.user.uid);
  const linked = (task.commits || []).map((commit) => ({ ...commit, id: commit.sha, sha: commit.sha.slice(0, 7) }));
  const result = {
    branch: task.githubBranchName || null,
    prUrl: task.githubPrUrl || null,
    prNumber: task.githubPrNumber || null,
    prState: task.merged ? 'merged' : task.githubPrState || (task.githubPrNumber ? 'open' : null),
  };
  let onBranch = [];
  if (task.githubBranchName && project.githubRepoOwner && project.githubRepoName) {
    try {
      const octokit = await getInstallationOctokit(project.ownerUid);
      const target = { owner: project.githubRepoOwner, repo: project.githubRepoName };
      const { data: repo } = await octokit.request('GET /repos/{owner}/{repo}', target);
      // Only what the branch adds: the branch also holds the whole history before it.
      const { data } = await octokit.request('GET /repos/{owner}/{repo}/compare/{basehead}', {
        ...target,
        basehead: `${repo.default_branch}...${task.githubBranchName}`,
        per_page: 100,
      });
      onBranch = (data.commits || []).map((item) => ({
        id: item.sha,
        sha: item.sha.slice(0, 7),
        message: item.commit?.message || '',
        author: item.author?.login || item.commit?.author?.name || 'Unknown',
        date: item.commit?.author?.date || null,
        url: item.html_url,
        matchedBy: 'branch',
      }));
    } catch (error) {
      // The branch is often gone after a merge. The linked commits are still known.
      console.warn(`Could not read branch ${task.githubBranchName}:`, error.message);
    }
  }
  const commits = [...new Map([...onBranch, ...linked].map((commit) => [commit.id, commit])).values()]
    .sort((a, b) => new Date(b.date) - new Date(a.date))
    .slice(0, 50);
  res.json({ ...result, commits, commitCount: commits.length });
}));

router.delete('/:projectId/tasks/:taskId/commits/:sha', authMiddleware, handle(async (req, res) => {
  const { project, task } = await tasks.loadTask(req.params.projectId, req.params.taskId, req.user.uid);
  const commits = (task.commits || []).filter((commit) => commit.sha !== req.params.sha);
  if (commits.length === (task.commits || []).length) throw new RequestError(404, 'Commit not found');
  await tasks.saveTaskChanges({ app: req.app, project, task, changes: { commits }, actorUid: req.user.uid });
  res.json({ message: 'Commit removed from the task' });
}));

router.post('/tasks/:taskId/merge-pr', authMiddleware, handle(async (req, res) => {
  const task = await ProjectTask.findById(req.params.taskId).lean();
  const step = task ? await Step.findById(task.stepId).lean() : null;
  const project = step ? await Project.findById(step.projectId).lean() : null;
  if (!project) throw new RequestError(404, 'Task not found');
  if (project.ownerUid !== req.user.uid) {
    throw new RequestError(403, 'Only the project owner can merge this pull request from Zync');
  }
  if (!task.githubPrNumber) throw new RequestError(400, 'This task has no pull request');

  const target = { owner: project.githubRepoOwner, repo: project.githubRepoName };
  let octokit;
  try {
    octokit = await getInstallationOctokit(project.ownerUid);
    await octokit.request('PUT /repos/{owner}/{repo}/pulls/{pull_number}/merge', {
      ...target,
      pull_number: task.githubPrNumber,
      merge_method: 'squash',
    });
  } catch (error) {
    if (error.code?.startsWith('GITHUB_')) {
      throw new RequestError(400, 'The Zync GitHub App is not installed for the project owner');
    }
    console.error('GitHub API error on merge:', error);
    throw new RequestError(400, `GitHub did not merge the pull request: ${error.response?.data?.message || error.message}`);
  }
  if (task.githubBranchName) {
    await octokit
      .request('DELETE /repos/{owner}/{repo}/git/refs/{ref}', { ...target, ref: `heads/${task.githubBranchName}` })
      .catch((error) => console.warn(`Could not delete branch ${task.githubBranchName}:`, error.message));
  }
  await tasks.saveTaskChanges({
    app: req.app,
    project,
    task,
    changes: { merged: true, githubPrState: 'merged', status: 'Done' },
    actorUid: req.user.uid,
  });
  res.json({ message: 'Pull request merged. The task is done.' });
}));

// --- Issues sync ------------------------------------------------------------

const syncResult = async (project, result) => ({
  ...issues.syncState(await Project.findById(project._id).lean()),
  ...result,
  project: await getProjectWithSteps(project._id),
});

router.put('/:projectId/issue-sync', authMiddleware, handle(async (req, res) => {
  const project = await loadAsOwner(req, 'Only the project owner can turn Issues sync on or off');
  if (typeof req.body?.enabled !== 'boolean') throw new RequestError(400, 'enabled must be true or false');
  const result = req.body.enabled ? await issues.turnOn({ app: req.app, project }) : await issues.turnOff(project).then(() => ({}));
  await invalidateProjectCache(project);
  res.json(await syncResult(project, result));
}));

router.post('/:projectId/issue-sync/now', authMiddleware, handle(async (req, res) => {
  const project = await tasks.loadProjectAsMember(req.params.projectId, req.user.uid);
  if (!project.githubIssueSync) throw new RequestError(400, 'Issues sync is off for this project');
  const result = await issues.syncNow({ app: req.app, project });
  await invalidateProjectCache(project);
  res.json(await syncResult(project, result));
}));

router.post('/:projectId/tasks/:taskId/issue', authMiddleware, handle(async (req, res) => {
  const { project, task } = await tasks.loadTask(req.params.projectId, req.params.taskId, req.user.uid);
  await issues.createIssue({ app: req.app, project, task });
  res.status(201).json({ message: 'Issue created' });
}));

router.post('/:projectId/tasks/:taskId/issue/retry', authMiddleware, handle(async (req, res) => {
  const { project, task } = await tasks.loadTask(req.params.projectId, req.params.taskId, req.user.uid);
  await issues.pushToIssue({ app: req.app, project, taskId: task._id });
  const { githubIssueError } = await ProjectTask.findById(task._id).select('githubIssueError').lean();
  if (githubIssueError) throw new RequestError(502, githubIssueError);
  res.json({ message: 'The Issue is up to date' });
}));

module.exports = router;
