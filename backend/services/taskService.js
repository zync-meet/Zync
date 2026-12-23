/**
 * The rules for creating, changing and deleting tasks, and telling people about
 * it. Every route that writes a task goes through here.
 */
const crypto = require('crypto');
const mongoose = require('mongoose');
const Project = require('../models/Project');
const ProjectTask = require('../models/ProjectTask');
const Session = require('../models/Session');
const Step = require('../models/Step');
const TaskComment = require('../models/TaskComment');
const Team = require('../models/Team');
const User = require('../models/User');
const { invalidateProjectCache } = require('../utils/projectCache');
const { getTaskAssignmentEmailHtml } = require('../utils/emailTemplates');
const { getInstallationOctokit } = require('../utils/githubInstallation');
const { normalizeDoc } = require('../utils/normalize');
const { emitToProjectMembers } = require('../utils/projectBroadcast');
const { getProjectWithSteps } = require('../utils/projectHelper');
const { RequestError } = require('../utils/requestError');
const { reserveTaskNumbers } = require('../utils/taskNumbers');
const googleCalendar = require('./googleCalendar');
const { sendZyncEmail } = require('./mailer');
const { notify } = require('./notificationService');

const isProjectMember = (project, uid) => project.ownerUid === uid || (project.team || []).includes(uid);
const nameOf = (user) => user?.displayName || user?.email || 'Someone';
const taskLink = (taskId) => `/dashboard/tasks?task=${taskId}`;
const taskLabel = (task) => (task.number ? `TASK-${task.number} ${task.title}` : task.title);

const loadProject = async (projectId) => {
  const project = mongoose.isValidObjectId(projectId) ? await Project.findById(projectId).lean() : null;
  if (!project) throw new RequestError(404, 'Project not found');
  return project;
};

const loadProjectAsMember = async (projectId, uid) => {
  const project = await loadProject(projectId);
  if (!isProjectMember(project, uid)) throw new RequestError(403, 'Unauthorized');
  return project;
};

const loadStep = async (project, stepId) => {
  const step = mongoose.isValidObjectId(stepId)
    ? await Step.findOne({ _id: stepId, projectId: project._id }).lean()
    : null;
  if (!step) throw new RequestError(404, 'Step not found');
  return step;
};

/** A task with its project and step, for a project member or the person it is assigned to. */
const loadTask = async (projectId, taskId, uid) => {
  const project = await loadProject(projectId);
  const task = mongoose.isValidObjectId(taskId) ? await ProjectTask.findById(taskId).lean() : null;
  const step = task ? await Step.findOne({ _id: task.stepId, projectId: project._id }).lean() : null;
  if (!isProjectMember(project, uid) && !(step && task.assignedTo === uid)) {
    throw new RequestError(403, 'Unauthorized');
  }
  if (!step) throw new RequestError(404, 'Task not found');
  return { project, step, task };
};

/** The step a task goes in when the person did not choose one. */
const defaultStep = async (project) => {
  const steps = await Step.find({ projectId: project._id }).sort({ order: 1 }).lean();
  const preferred = steps.find((step) => /backlog|planning|general/i.test(step.title));
  if (preferred || steps[0]) return preferred || steps[0];
  const created = await Step.create({
    title: 'Backlog',
    description: 'Auto-generated backlog',
    type: 'Other',
    order: 0,
    projectId: project._id,
  });
  return created.toObject();
};

/** People the project owner may bring into the project: team mates and connections. */
const invitableUids = async (ownerUid) => {
  const [teams, owner] = await Promise.all([
    Team.find({ members: ownerUid }).select('members').lean(),
    User.findOne({ uid: ownerUid }).select('connections').lean(),
  ]);
  return new Set([...teams.flatMap((team) => team.members || []), ...(owner?.connections || [])]);
};

/** Who `requesterUid` can give a task to. Only the owner can add someone new to the project. */
const listAssignees = async (project, requesterUid) => {
  const members = new Set([project.ownerUid, ...(project.team || [])]);
  const extra = project.ownerUid === requesterUid ? await invitableUids(requesterUid) : [];
  const users = await User.find({ uid: { $in: [...new Set([...members, ...extra])].filter(Boolean) } })
    .select('uid displayName email photoURL')
    .lean();
  return users
    .map((user) => ({
      uid: user.uid,
      displayName: nameOf(user),
      photoURL: user.photoURL || null,
      inProject: members.has(user.uid),
    }))
    .sort((a, b) => Number(b.inProject) - Number(a.inProject) || a.displayName.localeCompare(b.displayName));
};

const resolveAssignee = async (project, requesterUid, uid) => {
  const user = typeof uid === 'string' ? await User.findOne({ uid }).lean() : null;
  if (!user) throw new RequestError(400, 'This person could not be found');
  if (isProjectMember(project, uid)) return user;
  if (project.ownerUid === requesterUid && (await invitableUids(requesterUid)).has(uid)) return user;
  throw new RequestError(400, 'You can only assign tasks to people in this project or your team');
};

const slugify = (text) =>
  String(text || '').toLowerCase().trim().replace(/[\s\W-]+/g, '-').replace(/^-+|-+$/g, '');

/** Branch and commit names used to match GitHub activity to the task. */
const gitTracking = (task) => ({
  githubBranchName: `task/${slugify(task.title).substring(0, 30)}-${task._id}`,
  completionCommitMessage: `Complete Task: ${task._id}`,
});

const createGithubBranch = async (project, branchName) => {
  const { githubRepoOwner: owner, githubRepoName: repo } = project;
  if (!owner || !repo) return;
  try {
    const octokit = await getInstallationOctokit(project.ownerUid);
    const repoRes = await octokit.request('GET /repos/{owner}/{repo}', { owner, repo });
    const refRes = await octokit.request('GET /repos/{owner}/{repo}/git/ref/{ref}', {
      owner,
      repo,
      ref: `heads/${repoRes.data.default_branch}`,
    });
    await octokit.request('POST /repos/{owner}/{repo}/git/refs', {
      owner,
      repo,
      ref: `refs/heads/${branchName}`,
      sha: refRes.data.object.sha,
    });
  } catch (err) {
    // The task keeps the branch name, so the person can create the branch by hand.
    console.error('Failed to create task branch on GitHub:', err.message);
  }
};

const deleteGithubBranch = async (project, branchName) => {
  if (!branchName || !project.githubRepoOwner || !project.githubRepoName) return;
  try {
    const octokit = await getInstallationOctokit(project.ownerUid);
    await octokit.request('DELETE /repos/{owner}/{repo}/git/refs/{ref}', {
      owner: project.githubRepoOwner,
      repo: project.githubRepoName,
      ref: `heads/${branchName}`,
    });
  } catch (err) {
    console.warn(`Could not delete branch ${branchName}:`, err.message);
  }
};

const uniqueCommitCode = async () => {
  for (;;) {
    const code = String(crypto.randomInt(1000000000, 10000000000));
    if (!(await ProjectTask.exists({ commitCode: code }))) return code;
  }
};

/** Email, inbox notification and activity entry for someone who was given a task. */
const announceAssignment = async ({ project, step, task, assignee, requester }) => {
  if (assignee.uid === requester.uid) return;
  const assignedBy = nameOf(requester);
  const description = task.description || 'No description';

  if (assignee.email) {
    const details = [
      { label: 'Step', value: step.title },
      { label: 'Task', value: taskLabel(task) },
      { label: 'Description', value: description },
      ...(task.dueDate ? [{ label: 'Due', value: task.dueDate }] : []),
      { label: 'Assigned By', value: assignedBy },
    ];
    const text = `You have been assigned a new task in project "${project.name}".\n\n${details
      .map(({ label, value }) => `${label}: ${value}`)
      .join('\n')}`;
    const html = getTaskAssignmentEmailHtml({ projectName: project.name, lines: details });
    Promise.resolve(sendZyncEmail(assignee.email, `New Task Assigned: ${task.title}`, html, text)).catch((err) =>
      console.error('[mail] background send failed:', err?.message)
    );
  }

  notify({
    userIds: [assignee.uid],
    type: 'task-assigned',
    title: 'New Task Assigned',
    body: `${assignedBy} gave you ${taskLabel(task)} in ${project.name}`,
    link: taskLink(task._id),
    actorId: requester.uid,
  });

  const now = new Date();
  await Session.create({
    userId: assignee.uid,
    startTime: now,
    endTime: now,
    duration: 0,
    activeDuration: 0,
    date: now.toISOString().split('T')[0],
    eventType: 'task-assigned',
    title: `New task assigned: ${task.title}`,
    source: project.name || 'Workspace',
    actorName: assignedBy,
    metadata: {
      projectId: String(project._id),
      projectName: project.name || null,
      taskIds: [String(task._id)],
      assignedToName: nameOf(assignee),
    },
  }).catch((err) => console.error('Could not log task assignment:', err.message));
};

const loadRequester = async (uid) => (await User.findOne({ uid }).lean()) || { uid };

/**
 * @param {object} fields  Output of cleanTaskFields; `title` is required.
 * @param {string} [assigneeUid]
 */
const createTask = async ({ app, project, step, requesterUid, id, fields, assigneeUid = null, withCommitCode = false }) => {
  if (!fields.title) throw new RequestError(400, 'Task title is required');
  if (fields.status === 'PR Raised') throw new RequestError(400, 'A new task has no pull request yet');
  if (id) {
    // Made without a connection and sent again: it exists already.
    const earlier = await ProjectTask.findById(id).lean();
    if (earlier) {
      if (earlier.createdBy === requesterUid) return earlier;
      throw new RequestError(409, 'This task exists already');
    }
  }
  const assignee = assigneeUid ? await resolveAssignee(project, requesterUid, assigneeUid) : null;

  const task = new ProjectTask({
    ...fields,
    ...(id ? { _id: id } : {}),
    order: fields.order ?? Date.now(),
    number: await reserveTaskNumbers(project._id),
    createdBy: requesterUid,
    assignedBy: requesterUid,
    stepId: step._id,
  });
  if (withCommitCode || (assignee && project.githubRepoName)) task.commitCode = await uniqueCommitCode();
  if (assignee) {
    Object.assign(task, gitTracking(task), {
      assignedTo: assignee.uid,
      assignedToName: nameOf(assignee),
      assignedUserIds: [assignee.uid],
    });
    if (!isProjectMember(project, assignee.uid)) {
      await Project.updateOne({ _id: project._id }, { $addToSet: { team: assignee.uid } });
    }
  }
  await task.save();

  const saved = task.toObject();
  await invalidateProjectCache(project, assignee ? [assignee.uid] : []);

  const projectId = String(project._id);
  const event = { projectId, stepId: String(step._id), taskId: String(task._id), task: normalizeDoc(saved), actor: requesterUid };
  const taskIO = app.get('taskIO');
  taskIO?.emitToProject(projectId, 'task-created', event);
  if (assignee) {
    taskIO?.emitToUser(assignee.uid, 'task-assigned', { ...event, projectName: project.name || null });
    await announceAssignment({ project, step, task: saved, assignee, requester: await loadRequester(requesterUid) });
    await createGithubBranch(project, saved.githubBranchName);
    googleCalendar.syncTask(saved._id);
  }
  return saved;
};

/** Sends the changed task to everyone who has the project open. */
const broadcastTask = async ({ app, project, taskId, changes = {}, actorUid }) => {
  const projectId = String(project._id);
  const [task, updatedProject] = await Promise.all([
    ProjectTask.findById(taskId).lean(),
    getProjectWithSteps(project._id),
  ]);
  if (!task) return updatedProject;
  emitToProjectMembers(app.get('io'), updatedProject, 'projectUpdate', { projectId, project: updatedProject }, [actorUid]);
  app.get('taskIO')?.emitToProject(projectId, 'task-updated', {
    projectId,
    stepId: String(task.stepId),
    taskId: String(taskId),
    task: normalizeDoc(task),
    changes,
    actor: actorUid,
  });
  return updatedProject;
};

const ISSUE_FIELDS = ['title', 'description', 'status', 'labels', 'assignedTo'];

const changesIssue = (field, changes, task) => {
  if (!(field in changes)) return false;
  // An Issue is only open or closed.
  if (field === 'status') return (changes.status === 'Done') !== (task.status === 'Done');
  return JSON.stringify(changes[field] ?? null) !== JSON.stringify(task[field] ?? null);
};

/** Everyone who should hear news about a task, as far as they still belong to the project. */
const peopleOnTask = (project, task) =>
  [task.assignedTo, task.assignedBy, task.createdBy].filter((uid) => uid && isProjectMember(project, uid));

/**
 * The one way to save a change to a task, whoever made it: a person, a commit,
 * a pull request or an Issue. Everything that shows the task follows from here.
 * `fromIssue` is set for changes that came from the Issue, so they are not sent back.
 */
const saveTaskChanges = async ({ app, project, task, changes, actorUid, fromIssue = false }) => {
  const forIssue = task.githubIssueKey && !fromIssue ? ISSUE_FIELDS.filter((field) => changesIssue(field, changes, task)) : [];
  await ProjectTask.updateOne(
    { _id: task._id },
    { $set: changes, ...(forIssue.length > 0 ? { $addToSet: { githubIssuePending: { $each: forIssue } } } : {}) }
  );
  await invalidateProjectCache(project, [task.assignedTo, changes.assignedTo].filter(Boolean));
  const updatedProject = await broadcastTask({ app, project, taskId: task._id, changes, actorUid });
  if (['title', 'description', 'dueDate', 'status', 'assignedTo'].some((field) => field in changes)) {
    googleCalendar.syncTask(task._id, task.assignedTo);
  }
  if (forIssue.length > 0) require('./issueSyncService').pushToIssue({ app, project, taskId: task._id, fields: forIssue });
  return updatedProject;
};

const hasOpenPullRequest = (task) =>
  Boolean(task.githubPrNumber || task.githubPrUrl) && !task.merged && !['closed', 'merged'].includes(task.githubPrState);

/** @param {string|null|undefined} assigneeUid  undefined: unchanged, null: nobody. */
const updateTask = async ({ app, project, step, task, requesterUid, fields, assigneeUid }) => {
  if (fields.status === 'PR Raised' && task.status !== 'PR Raised' && !hasOpenPullRequest(task)) {
    throw new RequestError(400, 'A task moves to PR Raised by itself when its pull request is opened on GitHub');
  }
  const changes = { ...fields };
  let assignee = null;

  if (assigneeUid !== undefined && (assigneeUid || null) !== (task.assignedTo || null)) {
    assignee = assigneeUid ? await resolveAssignee(project, requesterUid, assigneeUid) : null;
    Object.assign(changes, {
      assignedTo: assignee?.uid || null,
      assignedToName: assignee ? nameOf(assignee) : null,
      assignedUserIds: assignee ? [assignee.uid] : [],
    });
    if (assignee) {
      changes.assignedBy = requesterUid;
      if (!task.githubBranchName) Object.assign(changes, gitTracking({ ...task, ...fields }));
      if (!task.commitCode && project.githubRepoName) changes.commitCode = await uniqueCommitCode();
      if (!isProjectMember(project, assignee.uid)) {
        await Project.updateOne({ _id: project._id }, { $addToSet: { team: assignee.uid } });
      }
    }
  }

  const updatedProject = await saveTaskChanges({ app, project, task, changes, actorUid: requesterUid });
  const saved = { ...task, ...changes };

  if (assignee) {
    app.get('taskIO')?.emitToUser(assignee.uid, 'task-assigned', {
      projectId: String(project._id),
      stepId: String(step._id),
      taskId: String(task._id),
      task: normalizeDoc(saved),
      projectName: project.name || null,
      actor: requesterUid,
    });
    await announceAssignment({ project, step, task: saved, assignee, requester: await loadRequester(requesterUid) });
    if (changes.githubBranchName) await createGithubBranch(project, changes.githubBranchName);
  }

  if (changes.status === 'Done' && task.status !== 'Done') {
    const requester = await loadRequester(requesterUid);
    notify({
      userIds: [task.assignedBy, task.createdBy].filter((uid) => isProjectMember(project, uid)),
      type: 'task-done',
      title: 'Task finished',
      body: `${nameOf(requester)} finished ${taskLabel(saved)}`,
      link: taskLink(task._id),
      actorId: requesterUid,
      push: false,
    });
  }
  return updatedProject;
};

const deleteTasks = async (filter) => {
  const doomed = await ProjectTask.find(filter).select('_id assignedTo dueDate').lean();
  if (doomed.length === 0) return;
  const ids = doomed.map((task) => task._id);
  await TaskComment.deleteMany({ taskId: { $in: ids } });
  await ProjectTask.deleteMany({ _id: { $in: ids } });
  googleCalendar.removeTasks(doomed);
};

const removeTask = async ({ app, project, task, requesterUid }) => {
  if (project.ownerUid !== requesterUid) {
    throw new RequestError(403, 'Permission denied. Only the project owner can delete tasks.');
  }
  if (task.status === 'PR Raised' && (!task.githubPrState || task.githubPrState === 'open')) {
    throw new RequestError(
      400,
      'Cannot delete a task with an active Pull Request. Close or reject the PR on GitHub first.'
    );
  }
  await deleteGithubBranch(project, task.githubBranchName);
  if (task.githubIssueNumber) {
    await Project.updateOne({ _id: project._id }, { $addToSet: { githubIssuesIgnored: task.githubIssueNumber } });
  }
  await deleteTasks({ _id: task._id });
  await invalidateProjectCache(project, [task.assignedTo].filter(Boolean));

  const projectId = String(project._id);
  const updatedProject = await getProjectWithSteps(project._id);
  emitToProjectMembers(app.get('io'), updatedProject, 'projectUpdate', { projectId, project: updatedProject }, [requesterUid]);
  app.get('taskIO')?.emitToProject(projectId, 'task-deleted', {
    projectId,
    stepId: String(task.stepId),
    taskId: String(task._id),
    actor: requesterUid,
  });
};

module.exports = {
  broadcastTask,
  createTask,
  defaultStep,
  deleteTasks,
  isProjectMember,
  listAssignees,
  loadProject,
  loadProjectAsMember,
  loadRequester,
  loadStep,
  loadTask,
  nameOf,
  peopleOnTask,
  removeTask,
  saveTaskChanges,
  taskLabel,
  taskLink,
  updateTask,
};
