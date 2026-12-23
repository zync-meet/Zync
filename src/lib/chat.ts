import { isSameDay, isToday, isYesterday, format } from 'date-fns';
import { getUserName } from './utils';

export interface ChatPerson {
  uid: string;
  name: string;
  photoURL?: string | null;
}
export interface ChatMessage {
  id: string;
  clientId?: string;
  chatId: string;
  text: string | null;
  senderId: string;
  senderName: string;
  senderPhotoURL?: string | null;
  receiverId?: string | null;
  type: 'text' | 'image' | 'file' | 'project-invite' | 'request';
  fileUrl?: string | null;
  fileName?: string | null;
  fileSize?: number | null;
  projectId?: string | null;
  projectName?: string | null;
  inviteUsedAt?: string | null;
  replyTo?: { id: string; senderId: string; senderName: string; text: string } | null;
  reactions?: { emoji: string; users: string[] }[];
  seen?: boolean;
  delivered?: boolean;
  editedAt?: string | null;
  deletedAt?: string | null;
  createdAt: string;
}
export interface Chat {
  id: string;
  type: 'direct' | 'group' | 'project';
  name?: string;
  ownerId?: string;
  members: ChatPerson[];
  lastMessage?: ChatMessage | null;
  unread: number;
}

export const toPerson = (user: { uid: string; displayName?: string; email?: string; photoURL?: string }): ChatPerson => ({
  uid: user.uid,
  name: getUserName(user),
  photoURL: user.photoURL,
});

export const directChatId = (a: string, b: string) => [a, b].sort().join('_');

/** The other person of a one-to-one chat id; null for groups and projects. */
export const otherUid = (chatId: string, me: string) => {
  if (/^(group|project):/.test(chatId)) {return null;}
  if (chatId.startsWith(`${me}_`)) {return chatId.slice(me.length + 1);}
  return chatId.endsWith(`_${me}`) ? chatId.slice(0, -me.length - 1) : null;
};

export const chatTitle = (chat: Chat, me: string) =>
  chat.type === 'direct' ? chat.members.find((person) => person.uid !== me)?.name || 'Chat' : chat.name || 'Chat';

/** One line about a message, for the list and notifications. */
export const messagePreview = (message?: ChatMessage | null) => {
  if (!message) {return '';}
  if (message.deletedAt) {return 'Message deleted';}
  if (message.type === 'project-invite') {return `Invitation to ${message.projectName || 'a project'}`;}
  return message.text || message.fileName || 'File';
};

export const dayLabel = (date: Date) =>
  isToday(date) ? 'Today' : isYesterday(date) ? 'Yesterday' : format(date, 'EEEE, d MMMM yyyy');

/** Puts a day title where a new day starts, and hides the name when the same person goes on. */
export const layoutMessages = (messages: ChatMessage[]) =>
  messages.map((message, index) => {
    const previous = messages[index - 1];
    const date = new Date(message.createdAt);
    const newDay = !previous || !isSameDay(date, new Date(previous.createdAt));
    const closeInTime = previous && +date - +new Date(previous.createdAt) < 5 * 60 * 1000;
    return {
      message,
      day: newDay ? dayLabel(date) : null,
      first: newDay || !closeInTime || previous.senderId !== message.senderId,
    };
  });

/** The newest page joined with what was loaded before, unless there is a gap between them. */
export const mergeHistory = (known: ChatMessage[], newest: ChatMessage[]) => {
  const start = known.findIndex((message) => message.id === newest[0]?.id);
  return start > 0 ? [...known.slice(0, start), ...newest] : newest;
};

export const addMessage = (messages: ChatMessage[], message: ChatMessage) =>
  messages.some((known) => known.id === message.id) ? messages : [...messages, message];

export const fileSizeLabel = (bytes: number) =>
  bytes < 1024 * 1024 ? `${Math.max(1, Math.round(bytes / 1024))} KB` : `${(bytes / 1024 / 1024).toFixed(1)} MB`;
