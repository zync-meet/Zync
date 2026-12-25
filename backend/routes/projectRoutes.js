const express = require('express');
const authMiddleware = require('../middleware/authMiddleware');
const projects = require('../services/projectService');
const { paginateArray, setPaginationHeaders } = require('../utils/pagination');
const { emitToProjectMembers } = require('../utils/projectBroadcast');
const { handleErrors: handle } = require('../utils/requestError');

const router = express.Router();

/** Tells everyone in the project, and `uids`, that it changed. Each of them loads it again. */
const announce = (req, project, uids = []) =>
  emitToProjectMembers(req.app.get('io'), project, 'projectUpdate', { projectId: String(project._id || project.id) }, uids);

router.get('/', authMiddleware, handle(async (req, res) => {
  const { items, pagination } = paginateArray(await projects.listProjects(req.user.uid), req.query);
  setPaginationHeaders(res, pagination);
  res.json(items);
}));

router.post('/', authMiddleware, handle(async (req, res) => {
  res.status(201).json(await projects.createProject(req.user.uid, req.body || {}));
}));

router.get('/:id', authMiddleware, handle(async (req, res) => {
  res.json(await projects.getProject(req.params.id, req.user.uid));
}));

router.patch('/:id', authMiddleware, handle(async (req, res) => {
  const project = await projects.updateProject(req.params.id, req.user.uid, req.body || {});
  announce(req, project);
  res.json(project);
}));

router.delete('/:id', authMiddleware, handle(async (req, res) => {
  const project = await projects.openOwnProject(req.params.id, req.user.uid);
  await projects.deleteProject(project);
  announce(req, project);
  res.json({ message: 'Project deleted' });
}));

/** The owner removes somebody, or a member leaves. */
router.delete('/:id/team/:uid', authMiddleware, handle(async (req, res) => {
  const project = await projects.removeMember(req.params.id, req.user.uid, req.params.uid);
  announce(req, project, [req.params.uid]);
  res.json({ message: 'Removed' });
}));

router.use(require('./projectTaskRoutes'));
router.use(require('./projectGithubRoutes'));
router.use(require('./projectAiRoutes'));

module.exports = router;
