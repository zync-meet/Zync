const Project = require('../models/Project');
const Step = require('../models/Step');
const chatService = require('./chatService');
const { deleteTasks } = require('./taskService');
const { invalidateProjectCache } = require('../utils/projectCache');

/** Deletes a project with its steps, tasks, comments and chat. */
const deleteProject = async (project) => {
  const stepIds = await Step.distinct('_id', { projectId: project._id });
  if (stepIds.length > 0) await deleteTasks({ stepId: { $in: stepIds } });
  await Step.deleteMany({ projectId: project._id });
  await chatService.deleteMessagesOf([`project:${project._id}`]);
  await Project.deleteOne({ _id: project._id });
  await invalidateProjectCache(project);
};

module.exports = { deleteProject };
