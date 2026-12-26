/**
 * @fileoverview Realtime task-board namespace (/tasks).
 *
 * Security model
 * --------------
 *  - Authentication: verified Firebase uid from the handshake token.
 *  - Authorization: `join-project` only succeeds for the project's owner or a
 *    team member (same rule as GET /api/projects/:id). Without this any logged
 *    in user could subscribe to any project's task events by guessing an id.
 *
 * Project broadcasts use Socket.IO rooms (`project:<id>`). Rooms are cleaned up
 * by Socket.IO itself on disconnect, so there is no per-project user map to
 * leak (the previous map was never shrunk because `socket.rooms` is already
 * empty by the time the `disconnect` event fires).
 */
const { verifySocketHandshake } = require('./socketAuth');
const { canAccessProject } = require('./socketAccess');

const projectRoom = (projectId) => `project:${projectId}`;
const isId = (value) => typeof value === 'string' && value.length > 0;

/** Live task changes. Routes send them with `req.app.get('taskIO')`. */
module.exports = (io) => {
  const tasks = io.of('/tasks');

  tasks.emitToProject = (projectId, event, data) => {
    tasks.to(projectRoom(projectId)).emit(event, data);
  };
  tasks.emitToUser = (uid, event, data) => {
    tasks.to(uid).emit(event, data);
  };

  tasks.on('connection', async (socket) => {
    const uid = await verifySocketHandshake(socket);
    if (!uid) {
      console.warn(`[TaskSocket] Unauthenticated connection rejected (${socket.id})`);
      socket.disconnect();
      return;
    }
    socket.join(uid);

    socket.on('join-project', async (projectId) => {
      if (!isId(projectId)) return;
      if (!(await canAccessProject(uid, projectId))) {
        socket.emit('project-access-denied', { projectId });
        return;
      }
      socket.join(projectRoom(projectId));
    });
    socket.on('leave-project', (projectId) => {
      if (isId(projectId)) socket.leave(projectRoom(projectId));
    });
  });

  return tasks;
};
