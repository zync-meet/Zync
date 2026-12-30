import { useCallback, useEffect, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useLiveQuery } from 'dexie-react-hooks';
import { apiRequest } from '@/lib/api-request';
import { mergeHistory, type ChatMessage } from '@/lib/chat';
import { db } from '@/lib/db';
import { historyKey } from '@/services/chatSocketService';

const PAGE = 50;
const load = (chatId: string, limit: number, before?: string) =>
  apiRequest<ChatMessage[]>(`/api/chat/history/${chatId}?limit=${limit}${before ? `&before=${before}` : ''}`);

/** The messages of one chat, and a way to load older ones. */
export const useChatHistory = (chatId: string) => {
  const client = useQueryClient();
  const [complete, setComplete] = useState(false);
  const [loadingOlder, setLoadingOlder] = useState(false);

  const query = useQuery<ChatMessage[]>({
    queryKey: historyKey(chatId),
    queryFn: async () => {
      const newest = await load(chatId, PAGE);
      if (newest.length < PAGE) {setComplete(true);}
      return mergeHistory(client.getQueryData<ChatMessage[]>(historyKey(chatId)) || [], newest);
    },
    staleTime: 30_000,
  });
  useEffect(() => setComplete(false), [chatId]);

  /** @returns the older messages that came in; none when the start of the chat is reached */
  const loadOlder = useCallback(
    async (limit = PAGE) => {
      const first = client.getQueryData<ChatMessage[]>(historyKey(chatId))?.[0];
      if (!first) {return [];}
      setLoadingOlder(true);
      try {
        const older = await load(chatId, limit, first.id);
        if (older.length < limit) {setComplete(true);}
        client.setQueryData<ChatMessage[]>(historyKey(chatId), (messages = []) =>
          messages[0]?.id === first.id ? [...older, ...messages] : messages
        );
        return older;
      } finally {
        setLoadingOlder(false);
      }
    },
    [chatId, client]
  );

  const messages = query.data || [];
  return {
    messages,
    error: messages.length ? null : (query.error as Error | null),
    isLoading: query.isLoading,
    retry: query.refetch,
    hasOlder: !complete && messages.length >= PAGE,
    loadingOlder,
    loadOlder,
  };
};

/** What was written here but did not reach the server yet. */
export const useWaitingMessages = (chatId: string, uid: string) =>
  useLiveQuery(
    async () => (await db.outbox.where({ uid, scope: chatId }).sortBy('id')).filter((item) => item.kind === 'message'),
    [chatId, uid],
    []
  );
