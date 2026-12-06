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
const logger = console;
const { verifySocketHandshake } = require('./socketAuth');
const { canAccessProject } = require('./socketAccess');

module.exports = (io) => {
  const taskNamespace = io.of('/tasks');

  // userId -> Set<socketId>, used for direct per-user pushes.
  const userSockets = new Map();

  const addSocket = (userId, socketId) => {
    if (!userSockets.has(userId)) userSockets.set(userId, new Set());
    userSockets.get(userId).add(socketId);
  };

  const removeSocket = (userId, socketId) => {
    const sockets = userSockets.get(userId);
    if (!sockets) return;
    sockets.delete(socketId);
    if (sockets.size === 0) userSockets.delete(userId);
  };

  const emitToUser = (userId, event, data) => {
    const sockets = userSockets.get(userId);
    if (!sockets) return;
    for (const sid of sockets) {
      taskNamespace.to(sid).emit(event, data);
    }
  };

  // Used by routes: req.app.get('taskIO').emitToProject(projectId, event, data)
  taskNamespace.emitToProject = (projectId, event, data) => {
    taskNamespace.to(`project:${projectId}`).emit(event, data);
  };

  taskNamespace.emitToUser = (userId, event, data) => {
    emitToUser(userId, event, data);
  };

  taskNamespace.on('connection', async (socket) => {
    const userId = await verifySocketHandshake(socket);
    if (!userId) {
      logger.warn(`[TaskSocket] Unauthenticated connection rejected (${socket.id})`);
      socket.disconnect();
      return;
    }

    addSocket(userId, socket.id);
    logger.log(`[TaskSocket] ${userId} connected (${socket.id})`);

    socket.on('join-project', async (projectId) => {
      if (!projectId || typeof projectId !== 'string') return;
      if (!(await canAccessProject(userId, projectId))) {
        logger.warn(`[TaskSocket] Access denied: ${userId} -> project ${projectId}`);
        socket.emit('project-access-denied', { projectId });
        return;
      }
      socket.join(`project:${projectId}`);
      logger.log(`[TaskSocket] ${userId} joined project ${projectId}`);
    });

    socket.on('leave-project', (projectId) => {
      if (!projectId || typeof projectId !== 'string') return;
      socket.leave(`project:${projectId}`);
      logger.log(`[TaskSocket] ${userId} left project ${projectId}`);
    });

    socket.on('disconnect', () => {
      removeSocket(userId, socket.id);
      logger.log(`[TaskSocket] ${userId} disconnected (${socket.id})`);
    });
  });

  return taskNamespace;
};
