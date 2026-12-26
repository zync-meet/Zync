import type { Socket } from 'socket.io-client';
import { createAuthedSocket } from '@/lib/authed-socket';
import { addMessage, type ChatMessage } from '@/lib/chat';
import { flushOutbox, onSent } from '@/lib/outbox';
import { queryClient } from '@/lib/query-client';
import { SOCKET_BASE_URL } from '@/lib/utils';

export interface TypingEvent {
  chatId: string;
  userId: string;
  name: string;
  isTyping: boolean;
}

export const CHATS_KEY = ['chats'];
export const historyKey = (chatId: string) => ['chat', 'history', chatId];

let socket: Socket | null = null;
let users = 0;
let listTimer: ReturnType<typeof setTimeout> | undefined;
const typingListeners = new Set<(event: TypingEvent) => void>();
const messageListeners = new Set<(message: ChatMessage) => void>();

/** Many messages at once reload the list of chats only once. */
const refreshChats = () => {
  clearTimeout(listTimer);
  listTimer = setTimeout(() => queryClient.invalidateQueries({ queryKey: CHATS_KEY }), 250);
};
const changeHistory = (chatId: string, change: (messages: ChatMessage[]) => ChatMessage[]) =>
  queryClient.setQueryData<ChatMessage[]>(historyKey(chatId), (messages) => messages && change(messages));

const changeEverywhere = (ids: string[], fields: Partial<ChatMessage>) => {
  const wanted = new Set(ids);
  queryClient.setQueriesData<ChatMessage[]>({ queryKey: ['chat', 'history'] }, (messages) =>
    messages?.some((message) => wanted.has(message.id))
      ? messages.map((message) => (wanted.has(message.id) ? { ...message, ...fields } : message))
      : messages
  );
};

export const applyMessage = (message: ChatMessage) => {
  changeHistory(message.chatId, (messages) => addMessage(messages, message));
  refreshChats();
};
export const applyChange = (message: ChatMessage) => {
  // Quotes of a deleted message must not keep its text. The server does the same.
  const withoutQuote = (known: ChatMessage) =>
    message.deletedAt && known.replyTo?.id === message.id ? { ...known, replyTo: { ...known.replyTo, text: 'Deleted message' } } : known;
  changeHistory(message.chatId, (messages) => messages.map((known) => (known.id === message.id ? message : withoutQuote(known))));
  refreshChats();
};

onSent((item, result) => {
  if (item.kind === 'message') {applyMessage(result);}
});

/** Keeps chats up to date while at least one screen needs it. Returns a function that stops it. */
export const connectChat = () => {
  users += 1;
  if (!socket) {
    socket = createAuthedSocket(`${SOCKET_BASE_URL}/chat`);
    socket.on('connect', () => {
      // Whatever happened while there was no connection.
      queryClient.invalidateQueries({ queryKey: ['chat', 'history'] });
      refreshChats();
      flushOutbox();
    });
    socket.on('new-message', (message: ChatMessage) => {
      applyMessage(message);
      messageListeners.forEach((listener) => listener(message));
    });
    socket.on('message-changed', applyChange);
    socket.on('message-delivered', ({ messageIds }: { messageIds: string[] }) => changeEverywhere(messageIds, { delivered: true }));
    socket.on('message-seen', ({ messageIds }: { messageIds: string[] }) => changeEverywhere(messageIds, { delivered: true, seen: true }));
    socket.on('messages-cleared', ({ chatId }: { chatId: string }) => {
      changeHistory(chatId, () => []);
      refreshChats();
    });
    socket.on('chat-read', refreshChats);
    socket.on('chats-changed', refreshChats);
    socket.on('user-typing', (event: TypingEvent) => typingListeners.forEach((listener) => listener(event)));
  }
  return () => {
    users -= 1;
    if (users === 0) {
      socket?.disconnect();
      socket = null;
    }
  };
};

export const emitTyping = (chatId: string, isTyping: boolean, name: string) => {
  if (socket?.connected) {socket.emit('typing', { chatId, isTyping, name });}
};

const listenTo = <T>(listeners: Set<(value: T) => void>) => (listener: (value: T) => void) => {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
};
export const onTyping = listenTo(typingListeners);
export const onMessage = listenTo(messageListeners);
