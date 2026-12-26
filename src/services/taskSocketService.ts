import { Socket } from 'socket.io-client';
import { SOCKET_BASE_URL } from '@/lib/utils';
import { createAuthedSocket } from '@/lib/authed-socket';

export interface TaskEvent {
  projectId: string;
  stepId?: string;
  taskId?: string;
  task?: any;
  tasks?: any[];
  changes?: any;
  actor?: string;
  projectName?: string;
}

type TaskEventCallback = (data: TaskEvent) => void;

let socket: Socket | null = null;
const createdListeners = new Set<TaskEventCallback>();
const updatedListeners = new Set<TaskEventCallback>();
const deletedListeners = new Set<TaskEventCallback>();
const assignedListeners = new Set<TaskEventCallback>();
const reconnectedListeners = new Set<() => void>();

/** Rooms in use, with how many screens need each. */
const joinedProjects = new Map<string, number>();
let users = 0;

/**
 * Connect to the /tasks namespace. Safe to call multiple times.
 */
export function connectTaskSocket(userId: string): Socket {
  users += 1;
  // The socket connects asynchronously once its ID token resolves, so check
  // `active` (not `connected`) to avoid creating duplicates while pending.
  if (socket?.active) { return socket; }

  const socketUrl = SOCKET_BASE_URL;

  // Authenticated connection: the server verifies the Firebase ID token in
  // the handshake and derives identity from it (the query userId is ignored
  // server-side). See src/lib/authed-socket.ts.
  socket = createAuthedSocket(`${socketUrl}/tasks`, { query: { userId } });

  socket.on('task-created', (data: TaskEvent) => {
    createdListeners.forEach(cb => cb(data));
  });

  socket.on('task-updated', (data: TaskEvent) => {
    updatedListeners.forEach(cb => cb(data));
  });

  socket.on('task-deleted', (data: TaskEvent) => {
    deletedListeners.forEach(cb => cb(data));
  });

  socket.on('task-assigned', (data: TaskEvent) => {
    assignedListeners.forEach(cb => cb(data));
  });

  let connectedBefore = false;
  socket.on('connect', () => {
    joinedProjects.forEach((_count, projectId) => {
      socket?.emit('join-project', projectId);
    });
    if (connectedBefore) { reconnectedListeners.forEach((cb) => cb()); }
    connectedBefore = true;
  });

  return socket;
}

/** Closes the connection once the last screen using it is gone. */
export function disconnectTaskSocket() {
  users = Math.max(0, users - 1);
  if (users > 0) { return; }
  socket?.disconnect();
  socket = null;
  joinedProjects.clear();
}

export function getTaskSocket(): Socket | null {
  return socket;
}

/** Join a project room to receive its task events */
export function joinProject(projectId: string) {
  const count = joinedProjects.get(projectId) || 0;
  joinedProjects.set(projectId, count + 1);
  if (count === 0) { socket?.emit('join-project', projectId); }
}

/** Leave a project room */
export function leaveProject(projectId: string) {
  const count = joinedProjects.get(projectId) || 0;
  if (count > 1) {
    joinedProjects.set(projectId, count - 1);
    return;
  }
  joinedProjects.delete(projectId);
  socket?.emit('leave-project', projectId);
}

export function onTaskCreated(cb: TaskEventCallback) {
  createdListeners.add(cb);
  return () => { createdListeners.delete(cb); };
}

export function onTaskUpdated(cb: TaskEventCallback) {
  updatedListeners.add(cb);
  return () => { updatedListeners.delete(cb); };
}

export function onTaskDeleted(cb: TaskEventCallback) {
  deletedListeners.add(cb);
  return () => { deletedListeners.delete(cb); };
}

export function onTaskAssigned(cb: TaskEventCallback) {
  assignedListeners.add(cb);
  return () => { assignedListeners.delete(cb); };
}

/** The connection came back: events may have been missed. */
export function onReconnected(cb: () => void) {
  reconnectedListeners.add(cb);
  return () => { reconnectedListeners.delete(cb); };
}
