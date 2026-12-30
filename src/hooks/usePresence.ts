import { useEffect, useState } from 'react';
import { SOCKET_BASE_URL } from '@/lib/utils';
import { createAuthedSocket } from '@/lib/authed-socket';

export interface UserStatus {
    status: 'online' | 'offline' | 'away';
    lastSeen: Date | string;
}

/** Who is online. Also tells the others that this person is. */
export const usePresence = (userId: string | undefined) => {
    const [statuses, setStatuses] = useState<Record<string, UserStatus>>({});

    useEffect(() => {
        if (!userId) { return; }
        const socket = createAuthedSocket(`${SOCKET_BASE_URL}/presence`, { query: { userId } });
        const set = (uid: string, status: UserStatus['status'], lastSeen: Date | string) =>
            setStatuses((known) => ({ ...known, [uid]: { status, lastSeen } }));

        socket.on('initial-status', (users: ({ uid: string } & UserStatus)[]) => {
            users.forEach((user) => set(user.uid, user.status, user.lastSeen));
            // The list can be older than our own arrival.
            set(userId, 'online', new Date());
        });
        socket.on('user-status-changed', (change: { userId: string } & UserStatus) => set(change.userId, change.status, change.lastSeen));

        return () => { socket.disconnect(); };
    }, [userId]);

    return statuses;
};
