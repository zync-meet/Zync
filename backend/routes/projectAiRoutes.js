const express = require('express');
const authMiddleware = require('../middleware/authMiddleware');
const Project = require('../models/Project');
const ProjectTask = require('../models/ProjectTask');
const Step = require('../models/Step');
const User = require('../models/User');
const { applyChanges, describeCode, planFromIdea } = require('../services/architectureService');
const { addPlanFiles } = require('../services/repoService');
const { readRepo } = require('../services/repoReader');
const { suggestTasks } = require('../services/taskSuggestions');
const tasks = require('../services/taskService');
const { checkAndReserveGen, refundGen, reserveSuggestion } = require('../services/usageService');
const { emitToProjectMembers } = require('../utils/projectBroadcast');
const { getProjectWithSteps } = require('../utils/projectHelper');
const { handleErrors: handle, RequestError } = require('../utils/requestError');
const { invalidateProjectCache } = require('../utils/projectCache');

const router = express.Router();

const saveArchitecture = async (req, project, changes) => {
  await Project.updateOne({ _id: project._id }, { $set: changes });
  await invalidateProjectCache(project);
  const updated = await getProjectWithSteps(project._id);
  emitToProjectMembers(req.app.get('io'), updated, 'projectUpdate', { projectId: String(project._id), project: updated });
  return updated;
};

/** Counts one of the person's weekly runs, and gives it back when the AI fails. */
const withRun = async (uid, action) => {
  const reserve = await checkAndReserveGen(uid);
  if (!reserve.ok) throw new RequestError(429, `You have used all ${reserve.limit} AI plans for this week.`);
  try {
    return await action();
  } catch (error) {
    await refundGen(uid, reserve.key);
    throw error;
  }
};

/** Plans a project from its description. */
router.post('/:projectId/plan', authMiddleware, handle(async (req, res) => {
  const project = await tasks.loadProjectAsMember(req.params.projectId, req.user.uid);
  if (!project.description?.trim()) throw new RequestError(400, 'Describe the project first. The AI plans it from the description.');
  const plan = await withRun(req.user.uid, () => planFromIdea(project));
  const at = new Date();
  const architecture = { ...plan, source: { kind: 'idea', private: false, at: at.toISOString() } };
  const updated = await saveArchitecture(req, project, { architecture, architectureCacheKey: null, architectureAnalyzedAt: at });
  let warning;
  if (project.ownerUid === req.user.uid && project.githubRepoName) {
    const owner = await User.findOne({ uid: req.user.uid }).lean();
    await addPlanFiles(owner, { ...project, architecture }).catch((error) => { warning = error.message; });
  }
  res.json({ ...updated, warning });
}));

router.post('/:projectId/analyze-architecture', authMiddleware, handle(async (req, res) => {
  const project = await tasks.loadProjectAsMember(req.params.projectId, req.user.uid);
  const force = req.query.forceRefresh === 'true' || req.body?.forceRefresh === true;
  const repo = await readRepo(project);
  const cacheKey = `${repo.name}|${repo.branch}|${repo.treeSha}`;
  if (!force && project.architecture?.highLevel && project.architectureCacheKey === cacheKey) {
    return res.json(await getProjectWithSteps(project._id));
  }

  const architecture = await withRun(req.user.uid, () => describeCode(repo, project.name));
  const analyzedAt = new Date();
  return res.json(
    await saveArchitecture(req, project, {
      architecture: {
        ...architecture,
        source: { kind: 'code', branch: repo.branch, files: repo.files.length, private: repo.private, at: analyzedAt.toISOString() },
      },
      architectureCacheKey: cacheKey,
      architectureAnalyzedAt: analyzedAt,
    })
  );
}));

/** Diagram changes that the AI suggested and the person accepted. */
router.post('/:projectId/architecture/changes', authMiddleware, handle(async (req, res) => {
  const project = await tasks.loadProjectAsMember(req.params.projectId, req.user.uid);
  const { architecture, applied } = applyChanges(project.architecture, req.body?.changes);
  if (applied.length === 0) throw new RequestError(400, 'These changes no longer fit the diagram');
  const updated = await saveArchitecture(req, project, { architecture });
  res.json({ applied, project: updated });
}));

/** Only suggests. The person picks tasks, and those are added like any other task. */
router.post('/:projectId/task-suggestions', authMiddleware, handle(async (req, res) => {
  const project = await tasks.loadProjectAsMember(req.params.projectId, req.user.uid);
  await tasks.defaultStep(project);
  const steps = await Step.find({ projectId: project._id }).sort({ order: 1 }).lean();
  const existing = await ProjectTask.find({ stepId: { $in: steps.map((step) => step._id) } })
    .select('title status')
    .sort({ updatedAt: -1 })
    .lean();
  if (!(await reserveSuggestion(req.user.uid))) {
    throw new RequestError(429, 'You have asked for task ideas many times today. Please try again tomorrow.');
  }
  const focus = typeof req.body?.focus === 'string' ? req.body.focus.trim().slice(0, 500) : '';
  res.json({ suggestions: await suggestTasks({ project, steps, tasks: existing, focus }) });
}));

module.exports = router;
