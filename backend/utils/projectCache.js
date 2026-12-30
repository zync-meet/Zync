const cache = require('./cache');

/** Forgets the saved project list of everyone in the project. */
const invalidateProjectCache = async (project, uids = []) => {
  if (!project) return;
  const people = [...new Set([project.ownerUid, ...(project.team || []), ...uids].filter(Boolean))];
  await cache.invalidate(...people.map((uid) => `projects:${uid}`));
};

module.exports = { invalidateProjectCache };
