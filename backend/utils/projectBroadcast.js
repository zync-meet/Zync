/**
 * Scoped realtime broadcasts for project data.
 *
 * Project events used to be sent with `io.emit(...)`, i.e. to EVERY connected
 * socket - leaking every project's full task tree to every logged-in user and
 * costing O(users x payload) bandwidth. They are now delivered only to the
 * project's owner and team members, through the per-user rooms that the
 * authenticated root namespace joins on connect (see sockets/rootSocketHandler).
 */

/** Unique uids that may receive events for this project (owner + team). */
const projectAudience = (project, extraUids = []) =>
  [
    ...new Set(
      [project && project.ownerUid, ...((project && project.team) || []), ...extraUids].filter(
        (uid) => typeof uid === 'string' && uid.length > 0
      )
    ),
  ];

/**
 * Emit `event` to the owner/team of `project` only.
 * Returns the number of rooms targeted (0 means nothing was sent).
 */
const emitToProjectMembers = (io, project, event, payload, extraUids = []) => {
  if (!io || typeof io.to !== 'function') return 0;
  const audience = projectAudience(project, extraUids);
  if (audience.length === 0) return 0;
  io.to(audience).emit(event, payload);
  return audience.length;
};

module.exports = { projectAudience, emitToProjectMembers };
