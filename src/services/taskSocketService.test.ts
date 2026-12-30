import { io } from 'socket.io-client';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import {
  connectTaskSocket, disconnectTaskSocket, getTaskSocket, joinProject, leaveProject, onTaskAssigned, onTaskCreated, onTaskDeleted, onTaskUpdated,
} from '@/services/taskSocketService';

const mockSocket = vi.hoisted(() => {
  const handlers: Record<string, (data: unknown) => void> = {};
  return {
    connected: false,
    active: true,
    auth: {},
    on: vi.fn((event: string, listener: (data: unknown) => void) => { handlers[event] = listener; }),
    emit: vi.fn(),
    connect: vi.fn(),
    disconnect: vi.fn(),
    io: { on: vi.fn() },
    receive: (event: string, data: unknown) => handlers[event]?.(data),
  };
});
vi.mock('socket.io-client', () => ({ io: vi.fn(() => mockSocket) }));
vi.mock('@/lib/utils', () => ({ SOCKET_BASE_URL: 'http://localhost:3000' }));
// Nobody is signed in, so the socket comes back without a token being fetched.
vi.mock('@/lib/firebase', () => ({ auth: { currentUser: null } }));

beforeEach(() => {
  vi.clearAllMocks();
  mockSocket.connected = false;
  disconnectTaskSocket();
});

afterEach(() => {
  disconnectTaskSocket();
});

test('connectTaskSocket creates socket with /tasks namespace', () => {
  const sock = connectTaskSocket('user-1');
  expect(io).toHaveBeenCalledWith('http://localhost:3000/tasks', expect.objectContaining({
    query: { userId: 'user-1' },
    transports: ['websocket', 'polling'],
  }));
  expect(sock).toBe(mockSocket);
});

test('connectTaskSocket returns existing socket when already connected', () => {
  const sock1 = connectTaskSocket('user-1');
  const sock2 = connectTaskSocket('user-1');
  expect(io).toHaveBeenCalledTimes(1);
  expect(sock1).toBe(sock2);
});

test('onTaskCreated callback fires when task-created event received', () => {
  connectTaskSocket('user-1');
  const cb = vi.fn();
  onTaskCreated(cb);
  mockSocket.receive('task-created', { projectId: 'p1', taskId: 't1' });
  expect(cb).toHaveBeenCalledWith({ projectId: 'p1', taskId: 't1' });
});

test('onTaskUpdated callback fires on task-updated event', () => {
  connectTaskSocket('user-1');
  const cb = vi.fn();
  onTaskUpdated(cb);
  mockSocket.receive('task-updated', { projectId: 'p1', taskId: 't2', changes: { status: 'Done' } });
  expect(cb).toHaveBeenCalledWith({ projectId: 'p1', taskId: 't2', changes: { status: 'Done' } });
});

test('onTaskDeleted callback fires on task-deleted event', () => {
  connectTaskSocket('user-1');
  const cb = vi.fn();
  onTaskDeleted(cb);
  mockSocket.receive('task-deleted', { projectId: 'p1', taskId: 't3' });
  expect(cb).toHaveBeenCalledWith({ projectId: 'p1', taskId: 't3' });
});

test('onTaskAssigned callback fires on task-assigned event', () => {
  connectTaskSocket('user-1');
  const cb = vi.fn();
  onTaskAssigned(cb);
  mockSocket.receive('task-assigned', { projectId: 'p1', taskId: 't4' });
  expect(cb).toHaveBeenCalledWith({ projectId: 'p1', taskId: 't4' });
});

test('unsubscribe function removes callback from listeners', () => {
  connectTaskSocket('user-1');
  const cb = vi.fn();
  const unsub = onTaskCreated(cb);
  unsub();
  mockSocket.receive('task-created', { projectId: 'p1' });
  expect(cb).not.toHaveBeenCalled();
});

test('joinProject emits join-project on socket', () => {
  connectTaskSocket('user-1');
  joinProject('proj-123');
  expect(mockSocket.emit).toHaveBeenCalledWith('join-project', 'proj-123');
});

test('leaveProject emits leave-project on socket', () => {
  connectTaskSocket('user-1');
  joinProject('proj-123');
  leaveProject('proj-123');
  expect(mockSocket.emit).toHaveBeenCalledWith('leave-project', 'proj-123');
});

test('disconnectTaskSocket disconnects and clears state', () => {
  connectTaskSocket('user-1');
  joinProject('p1');
  disconnectTaskSocket();
  expect(mockSocket.disconnect).toHaveBeenCalled();
  expect(getTaskSocket()).toBeNull();
});

test('on reconnect, previously joined projects are re-joined', () => {
  connectTaskSocket('user-1');
  joinProject('proj-a');
  joinProject('proj-b');
  mockSocket.emit.mockClear();
  mockSocket.receive('connect', {});
  expect(mockSocket.emit).toHaveBeenCalledWith('join-project', 'proj-a');
  expect(mockSocket.emit).toHaveBeenCalledWith('join-project', 'proj-b');
});
