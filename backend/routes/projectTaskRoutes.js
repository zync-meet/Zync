/** Tasks, comments and subtasks of a project. Mounted by projectRoutes under /api/projects. */
const express = require('express');
const mongoose = require('mongoose');
const authMiddleware = require('../middleware/authMiddleware');
const Project = require('../models/Project');
const ProjectTask = require('../models/ProjectTask');
const Step = require('../models/Step');
const TaskComment = require('../models/TaskComment');
const User = require('../models/User');
const { notify } = require('../services/notificationService');
const tasks = require('../services/taskService');
const { normalizeDoc } = require('../utils/normalize');
const { paginateArray, setPaginationHeaders } = require('../utils/pagination');
const { getProjectWithSteps } = require('../utils/projectHelper');
const { escapeRegExp } = require('../utils/regexUtils');
const { handleErrors: handle, RequestError } = require('../utils/requestError');
const { cleanTaskFields } = require('../utils/taskFields');
const { invalidateProjectCache } = require('../utils/projectCache');

const router = express.Router();
const MAX_COMMENT = 5000;
const MAX_SUBTASK = 200;
const MAX_SUBTASKS = 50;

/** The app chooses the id itself, so a task made offline can be changed before it is sent, and sending twice makes one. */
const chosenId = (body) => (typeof body?.id === 'string' && /^[a-f0-9]{24}$/.test(body.id) ? body.id : undefined);

const cleanText = (value, max, what) => {
  if (typeof value !== 'string' || !value.trim()) throw new RequestError(400, `${what} is required`);
  if (value.trim().length > max) throw new RequestError(400, `${what} can be at most ${max} characters`);
  return value.trim();
};

router.get('/tasks/search', authMiddleware, handle(async (req, res) => {
  const userId = req.user.uid;
  const query = String(req.query.query || '').trim().slice(0, 64);
  if (!query) return res.json([]);

  const assignedStepIds = await ProjectTask.distinct('stepId', { assignedTo: userId });
  const assignedProjectIds = await Step.distinct('projectId', { _id: { $in: assignedStepIds } });
  const projects = await Project.find({
    $or: [{ ownerUid: userId }, { team: userId }, { _id: { $in: assignedProjectIds } }],
  })
    .select('_id name')
    .lean();
  const projectById = new Map(projects.map((project) => [String(project._id), project]));

  const steps = await Step.find({ projectId: { $in: projects.map((project) => project._id) } })
    .select('_id projectId title')
    .lean();
  const stepById = new Map(steps.map((step) => [String(step._id), step]));

  const number = /^(?:task-)?(\d{1,9})$/i.exec(query)?.[1];
  const title = { title: { $regex: escapeRegExp(query), $options: 'i' } };
  const found = await ProjectTask.find({
    stepId: { $in: steps.map((step) => step._id) },
    ...(number ? { $or: [title, { number: Number(number) }] } : title),
  })
    .limit(100)
    .lean();

  const results = found.map((task) => {
    const step = stepById.get(String(task.stepId));
    const project = projectById.get(String(step.projectId));
    return {
      id: String(task._id),
      number: task.number,
      title: task.title,
      projectId: String(project._id),
      projectName: project.name,
      status: task.status,
      stepName: step.title,
    };
  });
  const { items, pagination } = paginateArray(results, req.query, { defaultLimit: 10, maxLimit: 50 });
  setPaginationHeaders(res, pagination);
  res.json(items);
}));

router.get('/:projectId/assignees', authMiddleware, handle(async (req, res) => {
  const project = await tasks.loadProjectAsMember(req.params.projectId, req.user.uid);
  res.json(await tasks.listAssignees(project, req.user.uid));
}));

router.post('/:projectId/steps/:stepId/tasks', authMiddleware, handle(async (req, res) => {
  const fields = cleanTaskFields({ ...req.body, title: req.body?.title ?? null });
  const project = await tasks.loadProjectAsMember(req.params.projectId, req.user.uid);
  const step = await tasks.loadStep(project, req.params.stepId);
  await tasks.createTask({
    app: req.app,
    project,
    step,
    requesterUid: req.user.uid,
    id: chosenId(req.body),
    fields,
    assigneeUid: req.body.assignedTo,
  });
  res.status(201).json(await getProjectWithSteps(project._id));
}));

/** Creates a task without choosing a step. */
router.post('/:projectId/quick-task', authMiddleware, handle(async (req, res) => {
  const fields = cleanTaskFields({ ...req.body, title: req.body?.title ?? null });
  const project = await tasks.loadProjectAsMember(req.params.projectId, req.user.uid);
  const step = await tasks.defaultStep(project);
  const task = await tasks.createTask({
    app: req.app,
    project,
    step,
    requesterUid: req.user.uid,
    id: chosenId(req.body),
    fields,
    assigneeUid: req.body.assignedTo,
  });
  res.json({
    message: 'Task created',
    task: normalizeDoc(task),
    stepId: String(step._id),
    project: await getProjectWithSteps(project._id),
  });
}));

router.put('/:projectId/steps/:stepId/tasks/:taskId', authMiddleware, handle(async (req, res) => {
  const { projectId, taskId } = req.params;
  const fields = cleanTaskFields(req.body);
  const { project, step, task } = await tasks.loadTask(projectId, taskId, req.user.uid);
  res.json(
    await tasks.updateTask({
      app: req.app,
      project,
      step,
      task,
      requesterUid: req.user.uid,
      fields,
      assigneeUid: req.body?.assignedTo,
    })
  );
}));

router.delete('/:projectId/steps/:stepId/tasks/:taskId', authMiddleware, handle(async (req, res) => {
  const { projectId, stepId, taskId } = req.params;
  const { project, task } = await tasks.loadTask(projectId, taskId, req.user.uid);
  await tasks.removeTask({ app: req.app, project, task, requesterUid: req.user.uid });
  res.json({ message: 'Task deleted successfully', projectId, stepId, taskId });
}));

// --- Comments ---------------------------------------------------------------

const withAuthors = async (comments) => {
  const users = await User.find({ uid: { $in: [...new Set(comments.map((comment) => comment.authorId))] } })
    .select('uid displayName photoURL')
    .lean();
  const byUid = new Map(users.map((user) => [user.uid, user]));
  return comments.map((comment) => ({
    id: String(comment._id),
    text: comment.text,
    createdAt: comment.createdAt,
    authorId: comment.authorId,
    authorName: byUid.get(comment.authorId)?.displayName || 'Former member',
    authorPhotoURL: byUid.get(comment.authorId)?.photoURL || null,
  }));
};

/** The count shown on the card. Recounted, so it can never drift. */
const refreshCommentCount = async (req, project, taskId) => {
  const commentCount = await TaskComment.countDocuments({ taskId });
  await ProjectTask.updateOne({ _id: taskId }, { $set: { commentCount } }, { timestamps: false });
  await invalidateProjectCache(project);
  await tasks.broadcastTask({ app: req.app, project, taskId, changes: { commentCount }, actorUid: req.user.uid });
};

router.get('/:projectId/tasks/:taskId/comments', authMiddleware, handle(async (req, res) => {
  const { task } = await tasks.loadTask(req.params.projectId, req.params.taskId, req.user.uid);
  const latest = await TaskComment.find({ taskId: task._id }).sort({ createdAt: -1 }).limit(200).lean();
  res.json(await withAuthors(latest.reverse()));
}));

router.post('/:projectId/tasks/:taskId/comments', authMiddleware, handle(async (req, res) => {
  const text = cleanText(req.body?.text, MAX_COMMENT, 'Comment');
  const authorId = req.user.uid;
  const { project, task } = await tasks.loadTask(req.params.projectId, req.params.taskId, authorId);
  const id = chosenId(req.body);
  const earlier = id && (await TaskComment.findOne({ _id: id, taskId: task._id, authorId }).lean());
  if (earlier) return res.status(201).json((await withAuthors([earlier]))[0]);
  const comment = await TaskComment.create({ ...(id ? { _id: id } : {}), taskId: task._id, authorId, text });
  await refreshCommentCount(req, project, task._id);

  const earlierAuthors = await TaskComment.distinct('authorId', { taskId: task._id });
  const author = await tasks.loadRequester(authorId);
  notify({
    userIds: [task.assignedTo, task.assignedBy, task.createdBy, ...earlierAuthors].filter(
      (uid) => tasks.isProjectMember(project, uid) || uid === task.assignedTo
    ),
    type: 'task-comment',
    title: `${tasks.nameOf(author)} commented on ${tasks.taskLabel(task)}`,
    body: text,
    link: tasks.taskLink(task._id),
    actorId: authorId,
  });
  res.status(201).json((await withAuthors([comment.toObject()]))[0]);
}));

router.delete('/:projectId/tasks/:taskId/comments/:commentId', authMiddleware, handle(async (req, res) => {
  const { projectId, taskId, commentId } = req.params;
  const { project, task } = await tasks.loadTask(projectId, taskId, req.user.uid);
  const comment = mongoose.isValidObjectId(commentId)
    ? await TaskComment.findOne({ _id: commentId, taskId: task._id }).lean()
    : null;
  if (!comment) throw new RequestError(404, 'Comment not found');
  if (comment.authorId !== req.user.uid && project.ownerUid !== req.user.uid) {
    throw new RequestError(403, 'You can only delete your own comments');
  }
  await TaskComment.deleteOne({ _id: comment._id });
  await refreshCommentCount(req, project, task._id);
  res.json({ message: 'Comment deleted' });
}));

// --- Subtasks ---------------------------------------------------------------

/** Applies one atomic change, so two people ticking different items never undo each other. */
const changeSubtasks = async (req, res, { project, task }, filter, update) => {
  const updated = await ProjectTask.findOneAndUpdate({ _id: task._id, ...filter }, update, {
    returnDocument: 'after',
    timestamps: false,
  }).lean();
  if (!updated) throw new RequestError(404, 'Subtask not found');
  await invalidateProjectCache(project);
  await tasks.broadcastTask({
    app: req.app,
    project,
    taskId: task._id,
    changes: { subtasks: updated.subtasks },
    actorUid: req.user.uid,
  });
  res.json(normalizeDoc(updated));
};

const subtaskId = (req) => {
  if (!mongoose.isValidObjectId(req.params.subtaskId)) throw new RequestError(404, 'Subtask not found');
  return new mongoose.Types.ObjectId(req.params.subtaskId);
};

router.post('/:projectId/tasks/:taskId/subtasks', authMiddleware, handle(async (req, res) => {
  const title = cleanText(req.body?.title, MAX_SUBTASK, 'Subtask');
  const loaded = await tasks.loadTask(req.params.projectId, req.params.taskId, req.user.uid);
  if ((loaded.task.subtasks || []).length >= MAX_SUBTASKS) {
    throw new RequestError(400, `A task can have at most ${MAX_SUBTASKS} subtasks`);
  }
  await changeSubtasks(req, res, loaded, {}, { $push: { subtasks: { title, done: false } } });
}));

router.patch('/:projectId/tasks/:taskId/subtasks/:subtaskId', authMiddleware, handle(async (req, res) => {
  const set = {};
  if (req.body?.title !== undefined) set['subtasks.$.title'] = cleanText(req.body.title, MAX_SUBTASK, 'Subtask');
  if (typeof req.body?.done === 'boolean') set['subtasks.$.done'] = req.body.done;
  if (Object.keys(set).length === 0) throw new RequestError(400, 'Nothing to change');
  const loaded = await tasks.loadTask(req.params.projectId, req.params.taskId, req.user.uid);
  await changeSubtasks(req, res, loaded, { 'subtasks._id': subtaskId(req) }, { $set: set });
}));

router.delete('/:projectId/tasks/:taskId/subtasks/:subtaskId', authMiddleware, handle(async (req, res) => {
  const loaded = await tasks.loadTask(req.params.projectId, req.params.taskId, req.user.uid);
  await changeSubtasks(req, res, loaded, {}, { $pull: { subtasks: { _id: subtaskId(req) } } });
}));

module.exports = router;
