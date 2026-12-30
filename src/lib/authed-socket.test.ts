import { beforeEach, describe, expect, it, vi } from 'vitest';

const state = vi.hoisted(() => ({ currentUser: null as null | { getIdToken: () => Promise<string> } }));
vi.mock('@/lib/firebase', () => ({ auth: state }));

const socket = vi.hoisted(() => ({ connect: vi.fn() }));
const io = vi.hoisted(() => vi.fn((_url: string, _options: any) => socket));
vi.mock('socket.io-client', () => ({ io }));

import { createAuthedSocket } from './authed-socket';

describe('createAuthedSocket', () => {
  beforeEach(() => vi.clearAllMocks());

  it('connects when a user is signed in (it once never did)', () => {
    state.currentUser = { getIdToken: async () => 't' };
    createAuthedSocket('/chat');
    expect(socket.connect).toHaveBeenCalledTimes(1);
  });

  it('asks for a fresh token on every attempt', async () => {
    let n = 0;
    state.currentUser = { getIdToken: async () => `token-${++n}` };
    createAuthedSocket('/chat');
    const { auth } = io.mock.calls[0][1];
    const read = () => new Promise((resolve) => auth(resolve));
    expect(await read()).toEqual({ token: 'token-1' });
    expect(await read()).toEqual({ token: 'token-2' });
  });

  it('stays disconnected when signed out', () => {
    state.currentUser = null;
    createAuthedSocket('/chat');
    expect(socket.connect).not.toHaveBeenCalled();
  });
});
