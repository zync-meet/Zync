import { useCallback, useEffect, useRef, useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import { apiRequest } from '@/lib/api-request';
import { useRefreshTeams } from '@/hooks/useTeams';
import { createAuthedSocket } from '@/lib/authed-socket';
import { SOCKET_BASE_URL } from '@/lib/utils';

export interface NotificationItem {
  id: string;
  type: string;
  title: string;
  body?: string;
  /** Where it leads, a path inside the app. */
  link?: string | null;
  /** How many events were merged into this one, such as messages from one person. */
  count: number;
  readAt?: string | null;
  createdAt: string;
}

interface Inbox {
  items: NotificationItem[];
  unread: number;
  hasMore: boolean;
}

/** The signed-in person's inbox, kept up to date live. */
export const useNotifications = (uid: string | undefined, onOpen: (link: string) => void) => {
  const [inbox, setInbox] = useState<Inbox | null>(null);
  const [failed, setFailed] = useState(false);
  const queryClient = useQueryClient();
  const refreshTeams = useRefreshTeams();
  const openRef = useRef(onOpen);
  openRef.current = onOpen;

  const reload = useCallback(async () => {
    if (!uid) {return;}
    try {
      setInbox(await apiRequest<Inbox>('/api/notifications'));
      setFailed(false);
    } catch {
      setFailed(true);
    }
  }, [uid]);

  const markRead = useCallback(async (body: { ids: string[] } | { all: true }) => {
    const isRead = (item: NotificationItem) => 'all' in body || body.ids.includes(item.id);
    const readAt = new Date().toISOString();
    setInbox((current) => current && {
      ...current,
      items: current.items.map((item) => (isRead(item) && !item.readAt ? { ...item, readAt } : item)),
    });
    try {
      const { unread } = await apiRequest<{ unread: number }>('/api/notifications/read', { method: 'POST', body });
      setInbox((current) => current && { ...current, unread });
    } catch {
      reload();
    }
  }, [reload]);

  const open = useCallback((item: NotificationItem) => {
    if (!item.readAt) {markRead({ ids: [item.id] });}
    if (item.link) {openRef.current(item.link);}
  }, [markRead]);

  const loadMore = async () => {
    const last = inbox?.items.at(-1);
    if (!last) {return;}
    try {
      const older = await apiRequest<Inbox>(`/api/notifications?before=${encodeURIComponent(last.createdAt)}`);
      setInbox((current) => current && {
        ...older,
        items: [...current.items, ...older.items.filter((item) => !current.items.some((known) => known.id === item.id))],
      });
    } catch (error) {
      toast.error((error as Error).message);
    }
  };

  useEffect(() => {
    setInbox(null);
    if (!uid) {return;}
    const socket = createAuthedSocket(`${SOCKET_BASE_URL}/notifications`);
    // Also after a lost connection, to catch up on what was missed.
    socket.on('connect', reload);
    socket.on('notifications-changed', reload);
    socket.on('teams-changed', refreshTeams);
    socket.on('notification', (item: NotificationItem) => {
      reload();
      if (item.type.startsWith('meeting')) {
        queryClient.invalidateQueries({ queryKey: ['meetings'] });
        queryClient.invalidateQueries({ queryKey: ['calendar'] });
      }
      // Chat has its own pop-up.
      if (item.type === 'chat') {return;}
      toast(item.title, {
        id: item.id,
        description: item.body,
        duration: 5000,
        ...(item.link ? { action: { label: 'Open', onClick: () => open(item) } } : {}),
      });
    });
    reload();
    return () => {
      socket.disconnect();
    };
  }, [uid, reload, open, refreshTeams, queryClient]);

  return {
    items: inbox?.items || [],
    unread: inbox?.unread || 0,
    hasMore: Boolean(inbox?.hasMore),
    loading: !inbox && !failed,
    failed: failed && !inbox,
    reload, open, loadMore,
    markAllRead: () => markRead({ all: true }),
  };
};
