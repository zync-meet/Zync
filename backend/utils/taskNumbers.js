/** Per-project task numbers (TASK-1, TASK-2, ...). */
const Project = require('../models/Project');
const ProjectTask = require('../models/ProjectTask');

/** Reserves `count` numbers and returns the first. Atomic, so two people never get the same one. */
const reserveTaskNumbers = async (projectId, count = 1) => {
  const project = await Project.findOneAndUpdate(
    { _id: projectId },
    { $inc: { taskCounter: count } },
    { returnDocument: 'after', timestamps: false }
  )
    .select('taskCounter')
    .lean();
  return project ? project.taskCounter - count + 1 : null;
};

/**
 * Numbers the tasks that have none yet: tasks from before numbering, and tasks
 * created in bulk by project generation. Fills them in on the given objects too.
 */
const ensureTaskNumbers = async (projectId, tasks) => {
  const missing = tasks
    .filter((task) => task.number == null)
    .sort((a, b) => new Date(a.createdAt || 0) - new Date(b.createdAt || 0) || String(a._id).localeCompare(String(b._id)));
  if (missing.length === 0) return;

  const first = await reserveTaskNumbers(projectId, missing.length);
  if (first === null) return;
  await ProjectTask.bulkWrite(
    missing.map((task, index) => ({
      updateOne: {
        filter: { _id: task._id, number: null },
        update: { $set: { number: first + index } },
        timestamps: false,
      },
    }))
  );
  // Read back instead of assuming: another request may have numbered them first.
  const numbered = await ProjectTask.find({ _id: { $in: missing.map((task) => task._id) } }).select('number').lean();
  const numberById = new Map(numbered.map((task) => [String(task._id), task.number]));
  for (const task of missing) task.number = numberById.get(String(task._id));
};

module.exports = { reserveTaskNumbers, ensureTaskNumbers };
