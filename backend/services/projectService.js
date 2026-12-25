const mongoose = require('mongoose');
const Project = require('../models/Project');
const ProjectTask = require('../models/ProjectTask');
const Step = require('../models/Step');
const User = require('../models/User');
const cache = require('../utils/cache');
const { invalidateProjectCache } = require('../utils/projectCache');
const { getProjectsWithSteps, getProjectWithSteps } = require('../utils/projectHelper');
const { RequestError } = require('../utils/requestError');
const chatService = require('./chatService');
const googleCalendar = require('./googleCalendar');
const { forgetIssues } = require('./issueSyncService');
const { createRepo } = require('./repoService');
const { deleteTasks, isProjectMember } = require('./taskService');

const MAX_NAME = 100;
const MAX_DESCRIPTION = 8000;
const LIST_SECONDS = 60;
const REPO_PART = /^[\w.-]{1,100}$/;

const FIRST_STEPS = [
  { title: 'Planning', description: 'Initial requirements and design', type: 'Design' },
  { title: 'Frontend', description: 'Client-side implementation', type: 'Frontend' },
  { title: 'Backend', description: 'Server-side logic and APIs', type: 'Backend' },
  { title: 'Database', description: 'Schema design and data management', type: 'Database' },
  { title: 'Deployment', description: 'CI/CD and hosting setup', type: 'Other' },
];

const cleanName = (value) => {
  const name = typeof value === 'string' ? value.trim() : '';
  if (!name) throw new RequestError(400, 'Give the project a name');
  if (name.length > MAX_NAME) throw new RequestError(400, `The name can have up to ${MAX_NAME} characters`);
  return name;
};

const cleanDescription = (value) => {
  const description = typeof value === 'string' ? value.trim() : '';
  if (description.length > MAX_DESCRIPTION) throw new RequestError(400, `The description can have up to ${MAX_DESCRIPTION} characters`);
  return description;
};

/** The repository of a project, or none. */
const cleanRepo = ({ githubRepoName: name, githubRepoOwner: owner }) => {
  if (!name && !owner) return { githubRepoName: null, githubRepoOwner: null, isTrackingActive: false };
  if (![name, owner].every((part) => typeof part === 'string' && REPO_PART.test(part))) {
    throw new RequestError(400, 'Choose a GitHub repository');
  }
  return { githubRepoName: name, githubRepoOwner: owner, isTrackingActive: true };
};

const openProject = async (id, uid) => {
  const project = mongoose.isValidObjectId(id) ? await Project.findById(String(id)).lean() : null;
  if (!project) throw new RequestError(404, 'This project does not exist');
  if (!isProjectMember(project, uid)) throw new RequestError(403, 'You are not in this project');
  return project;
};

const openOwnProject = async (id, uid) => {
  const project = await openProject(id, uid);
  if (project.ownerUid !== uid) throw new RequestError(403, 'Only the owner of the project can do this');
  return project;
};

const addFirstSteps = (projectId) => Step.insertMany(FIRST_STEPS.map((step, order) => ({ ...step, order, projectId })));

/** Projects of a person: their own, those they joined, and those with a task for them. */
const listProjects = async (uid) => {
  const key = `projects:${uid}`;
  const kept = await cache.getJson(key);
  if (kept) return kept;
  const stepIds = await ProjectTask.distinct('stepId', { assignedTo: uid });
  const projectIds = stepIds.length ? await Step.distinct('projectId', { _id: { $in: stepIds } }) : [];
  const projects = await getProjectsWithSteps({ $or: [{ ownerUid: uid }, { team: uid }, { _id: { $in: projectIds } }] });
  await cache.setJson(key, projects, LIST_SECONDS);
  return projects;
};

const getProject = async (id, uid) => {
  const project = await openProject(id, uid);
  if (!(await Step.exists({ projectId: project._id }))) await addFirstSteps(project._id);
  return getProjectWithSteps(project._id);
};

/** With `newRepo`, a GitHub repository is made for the project first. */
const createProject = async (uid, input) => {
  const name = cleanName(input.name);
  const description = cleanDescription(input.description);
  const owner = await User.findOne({ uid }).lean();
  if (!owner) throw new RequestError(404, 'User not found');
  const repo = cleanRepo(input.newRepo ? await createRepo(owner, { name, description, isPrivate: input.newRepo.isPrivate !== false }) : input);
  if (repo.githubRepoName && (await Project.exists({ ownerUid: uid, ...repo }))) {
    throw new RequestError(409, `${repo.githubRepoOwner}/${repo.githubRepoName} is already one of your projects`);
  }
  const project = await Project.create({ name, description, ownerId: owner._id, ownerUid: uid, ...repo });
  await addFirstSteps(project._id);
  await invalidateProjectCache(project);
  return getProjectWithSteps(project._id);
};

const updateProject = async (id, uid, input) => {
  const project = await openOwnProject(id, uid);
  const changes = {};
  if ('name' in input) changes.name = cleanName(input.name);
  if ('description' in input) changes.description = cleanDescription(input.description);
  if ('githubRepoName' in input || 'githubRepoOwner' in input) {
    const repo = cleanRepo({ githubRepoName: project.githubRepoName, githubRepoOwner: project.githubRepoOwner, ...input });
    if (repo.githubRepoName !== project.githubRepoName || repo.githubRepoOwner !== project.githubRepoOwner) {
      await forgetIssues(project);
      Object.assign(changes, repo, { githubRepoIds: [], githubDisconnectedAt: null });
    }
  }
  await Project.updateOne({ _id: project._id }, { $set: changes });
  await invalidateProjectCache(project);
  return getProjectWithSteps(project._id);
};

/** The owner removes somebody, or a member leaves. Their tasks stay in the project; only finished ones keep the name. */
const removeMember = async (id, uid, memberUid) => {
  const project = await openProject(id, uid);
  if (uid !== memberUid && project.ownerUid !== uid) throw new RequestError(403, 'Only the owner of the project can remove people');
  if (memberUid === project.ownerUid) throw new RequestError(400, 'The owner cannot leave the project. Delete it instead.');
  await Project.updateOne({ _id: project._id }, { $pull: { team: String(memberUid) } });
  const steps = await Step.distinct('_id', { projectId: project._id });
  const theirs = { stepId: { $in: steps }, assignedTo: String(memberUid) };
  await ProjectTask.updateMany({ ...theirs, status: { $ne: 'Done' } }, { $set: { assignedToName: null } });
  const taskIds = await ProjectTask.distinct('_id', theirs);
  await ProjectTask.updateMany(theirs, { $set: { assignedTo: null, assignedUserIds: [] } });
  taskIds.forEach((taskId) => googleCalendar.syncTask(taskId, memberUid));
  await invalidateProjectCache(project, [memberUid]);
  return project;
};

/** Deletes a project with its steps, tasks, comments and chat. */
const deleteProject = async (project) => {
  const stepIds = await Step.distinct('_id', { projectId: project._id });
  if (stepIds.length > 0) await deleteTasks({ stepId: { $in: stepIds } });
  await Step.deleteMany({ projectId: project._id });
  await chatService.deleteMessagesOf([`project:${project._id}`]);
  await Project.deleteOne({ _id: project._id });
  await invalidateProjectCache(project);
};

module.exports = {
  createProject,
  deleteProject,
  getProject,
  listProjects,
  openOwnProject,
  openProject,
  removeMember,
  updateProject,
};
