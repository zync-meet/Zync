import { useCallback, useEffect, useRef, useState } from 'react';
import type { Socket } from 'socket.io-client';
import { createAuthedSocket } from '@/lib/authed-socket';
import { getColorForUser } from '@/lib/user-color';
import { SOCKET_BASE_URL } from '@/lib/utils';

export interface ActiveUser {
  id: string;
  name: string;
  avatarUrl?: string;
  color: string;
  blockId?: string;
  lastActive: number;
}

interface CurrentUser {
  uid: string;
  displayName?: string;
  photoURL?: string;
}

const GONE_AFTER_MS = 60_000;

/** Who else has this note open, and in which block they are. */
export const useNotePresence = (noteId: string | undefined, user: CurrentUser | undefined) => {
  const [activeUsers, setActiveUsers] = useState<ActiveUser[]>([]);
  const socketRef = useRef<Socket | null>(null);
  const { uid, displayName, photoURL } = user || {};

  useEffect(() => {
    if (!noteId || !uid) {return;}
    const socket = createAuthedSocket(`${SOCKET_BASE_URL}/notes`);
    socketRef.current = socket;

    socket.on('connect', () => {
      socket.emit('join_note', { noteId, userName: displayName || 'Anonymous', userAvatar: photoURL, userColor: getColorForUser(uid) });
    });
    socket.on('presence_update', (users: ActiveUser[]) => {
      setActiveUsers(users.filter(({ id, lastActive }) => id !== uid && Date.now() - lastActive < GONE_AFTER_MS));
    });
    socket.on('user_left', (id: string) => {
      setActiveUsers((users) => users.filter((person) => person.id !== id));
    });
    socket.on('cursor_update', ({ userId, blockId }: { userId: string; blockId: string }) => {
      setActiveUsers((users) => users.map((person) => (person.id === userId ? { ...person, blockId, lastActive: Date.now() } : person)));
    });

    return () => {
      socket.emit('leave_note', { noteId });
      socket.disconnect();
      socketRef.current = null;
      setActiveUsers([]);
    };
  }, [noteId, uid, displayName, photoURL]);

  const updateCursorPosition = useCallback((blockId: string | undefined) => {
    if (socketRef.current?.connected) {socketRef.current.emit('cursor_move', { noteId, blockId });}
  }, [noteId]);

  return { activeUsers, updateCursorPosition };
};
