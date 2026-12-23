import { useQuery } from '@tanstack/react-query';
import { apiRequest } from '@/lib/api-request';
import type { Chat } from '@/lib/chat';
import { CHATS_KEY } from '@/services/chatSocketService';

/** Every chat of the signed-in person, newest first. Live updates come from connectChat. */
export const useChats = (enabled = true) =>
  useQuery<Chat[]>({
    queryKey: CHATS_KEY,
    queryFn: () => apiRequest('/api/chat'),
    enabled,
    staleTime: 30_000,
  });

export const useUnreadChats = (enabled = true) => {
  const { data } = useChats(enabled);
  return (data || []).reduce((sum, chat) => sum + chat.unread, 0);
};
