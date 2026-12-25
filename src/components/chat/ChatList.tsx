import { useEffect, useState, type ReactNode } from 'react';
import { useQuery } from '@tanstack/react-query';
import { format, isToday } from 'date-fns';
import { Search, Star, UsersRound } from 'lucide-react';
import { LoadFailed } from '@/components/LoadFailed';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { apiRequest } from '@/lib/api-request';
import { chatTitle, messagePreview, type Chat, type ChatMessage, type ChatPerson } from '@/lib/chat';
import { cn } from '@/lib/utils';
import { PersonAvatar, RoomIcon } from './PersonAvatar';

export interface ChatRequest {
  senderId: string;
  senderName?: string;
  senderEmail?: string;
  senderPhoto?: string;
  message?: string;
  status: string;
}

interface ChatListProps {
  chats: Chat[];
  loading: boolean;
  error: Error | null;
  onRetry: () => void;
  me: string;
  people: ChatPerson[];
  requests: ChatRequest[];
  closeFriends: string[];
  isOnline: (uid: string) => boolean;
  selected: string | null;
  onOpenChat: (chatId: string) => void;
  onOpenPerson: (person: ChatPerson) => void;
  onOpenRequest: (request: ChatRequest) => void;
  onOpenMessage: (message: ChatMessage) => void;
  onNewGroup: () => void;
  className?: string;
}

const useDebounced = (value: string, delay: number) => {
  const [settled, setSettled] = useState(value);
  useEffect(() => {
    const timer = setTimeout(() => setSettled(value), delay);
    return () => clearTimeout(timer);
  }, [value, delay]);
  return settled;
};

const when = (date: string) => format(new Date(date), isToday(new Date(date)) ? 'HH:mm' : 'd MMM');

const Row = ({ icon, title, line, end, selected, strong, onClick }: {
  icon: ReactNode;
  title: ReactNode;
  line?: string;
  end?: ReactNode;
  selected?: boolean;
  strong?: boolean;
  onClick: () => void;
}) => (
  <li>
    <button
      type="button"
      onClick={onClick}
      aria-current={selected || undefined}
      className={cn('flex w-full items-center gap-3 rounded-xl p-2.5 text-left transition-colors', selected ? 'bg-foreground/10' : 'hover:bg-foreground/5')}
    >
      {icon}
      <span className="min-w-0 flex-1">
        <span className="flex items-center gap-1 text-sm font-semibold"><span className="truncate">{title}</span></span>
        {line && <span className={cn('block truncate text-xs', strong ? 'text-foreground' : 'text-muted-foreground')}>{line}</span>}
      </span>
      {end}
    </button>
  </li>
);

const Section = ({ title, children }: { title: string; children: ReactNode }) => (
  <section>
    <h3 className="mb-1 px-3 text-xs font-semibold uppercase tracking-wider text-muted-foreground">{title}</h3>
    <ul>{children}</ul>
  </section>
);

export function ChatList({
  chats, loading, error, onRetry, me, people, requests, closeFriends, isOnline, selected,
  onOpenChat, onOpenPerson, onOpenRequest, onOpenMessage, onNewGroup, className,
}: ChatListProps) {
  const [filter, setFilter] = useState('');
  const query = useDebounced(filter.trim(), 300);
  const searching = filter.trim().length > 0;
  const wide = query.length > 1 && searching;
  const messages = useQuery<ChatMessage[]>({
    queryKey: ['chat', 'search', query],
    queryFn: () => apiRequest(`/api/chat/search?q=${encodeURIComponent(query)}`),
    enabled: wide,
    staleTime: 0,
    gcTime: 60_000,
  });
  const strangers = useQuery<{ uid: string; displayName: string; photoURL?: string }[]>({
    queryKey: ['chat', 'people', query],
    queryFn: () => apiRequest(`/api/users/search?query=${encodeURIComponent(query)}`),
    enabled: wide,
    staleTime: 0,
    gcTime: 60_000,
  });

  const matches = (text: string) => text.toLowerCase().includes(filter.trim().toLowerCase());
  const shownChats = chats.filter((chat) => matches(chatTitle(chat, me)));
  const inDirect = new Set(chats.filter((chat) => chat.type === 'direct').flatMap((chat) => chat.members.map((person) => person.uid)));
  const known = new Set([me, ...people.map((person) => person.uid), ...inDirect]);
  const isClose = (uid: string) => closeFriends.includes(uid);
  const shownPeople = people
    .filter((person) => !inDirect.has(person.uid) && matches(person.name))
    .sort((a, b) => Number(isClose(b.uid)) - Number(isClose(a.uid)) || a.name.localeCompare(b.name));
  const otherPeople = wide ? (strangers.data || []).filter((person) => !known.has(person.uid)) : [];
  const foundMessages = wide ? messages.data || [] : [];
  const titleOf = (chatId: string) => {
    const chat = chats.find((item) => item.id === chatId);
    return chat ? chatTitle(chat, me) : 'Chat';
  };
  const friendStar = (uid?: string) => uid && isClose(uid) && <Star aria-label="Close friend" className="h-3 w-3 shrink-0 fill-yellow-400 text-yellow-500" />;
  const nothing = searching && !shownChats.length && !shownPeople.length && !otherPeople.length && !foundMessages.length && !messages.isFetching && !strangers.isFetching;

  return (
    <div className={cn('flex min-h-0 flex-col', className)}>
      <div className="space-y-3 border-b border-border/10 p-4">
        <div className="flex items-center justify-between">
          <h2 className="text-xl font-bold tracking-tight">Messages</h2>
          <Button variant="ghost" size="sm" onClick={onNewGroup}><UsersRound className="mr-2 h-4 w-4" /> New group</Button>
        </div>
        <div className="relative">
          <Search className="absolute left-3 top-3 z-10 h-4 w-4 text-muted-foreground" />
          <Input type="search" value={filter} onChange={(event) => setFilter(event.target.value)} placeholder="Search people and messages…" aria-label="Search people and messages" className="pl-9" />
        </div>
      </div>
      <div className="min-h-0 flex-1 space-y-4 overflow-y-auto p-2">
        {!searching && requests.length > 0 && (
          <Section title={`Requests (${requests.length})`}>
            {requests.map((request) => (
              <Row
                key={request.senderId}
                icon={<PersonAvatar name={request.senderName || 'Someone'} photoURL={request.senderPhoto} />}
                title={request.senderName || 'Someone'}
                line="wants to chat with you"
                strong
                onClick={() => onOpenRequest(request)}
              />
            ))}
          </Section>
        )}
        {shownChats.length > 0 && (
          <Section title="Chats">
            {shownChats.map((chat) => {
              const other = chat.type === 'direct' ? chat.members.find((person) => person.uid !== me) : undefined;
              const last = chat.lastMessage;
              const author = last && (last.senderId === me ? 'You: ' : chat.type === 'direct' ? '' : `${last.senderName}: `);
              return (
                <Row
                  key={chat.id}
                  icon={other ? <PersonAvatar name={other.name} photoURL={other.photoURL} online={isOnline(other.uid)} /> : <RoomIcon type={chat.type} />}
                  title={<>{chatTitle(chat, me)} </>}
                  line={last ? `${author}${messagePreview(last)}` : 'No messages yet'}
                  strong={chat.unread > 0}
                  selected={selected === chat.id}
                  onClick={() => onOpenChat(chat.id)}
                  end={
                    <span className="flex shrink-0 flex-col items-end gap-1">
                      <span className="flex items-center gap-1 text-[10px] text-muted-foreground">{friendStar(other?.uid)}{last && when(last.createdAt)}</span>
                      {chat.unread > 0 && (
                        <span aria-label={`${chat.unread} unread`} className="min-w-5 rounded-full bg-foreground px-1.5 text-center text-[10px] font-semibold leading-5 text-background">
                          {chat.unread > 99 ? '99+' : chat.unread}
                        </span>
                      )}
                    </span>
                  }
                />
              );
            })}
          </Section>
        )}
        {shownPeople.length > 0 && (
          <Section title="People">
            {shownPeople.map((person) => (
              <Row
                key={person.uid}
                icon={<PersonAvatar name={person.name} photoURL={person.photoURL} online={isOnline(person.uid)} />}
                title={person.name}
                line="Start a chat"
                end={friendStar(person.uid)}
                onClick={() => onOpenPerson(person)}
              />
            ))}
          </Section>
        )}
        {foundMessages.length > 0 && (
          <Section title="Messages">
            {foundMessages.map((message) => (
              <Row
                key={message.id}
                icon={<PersonAvatar name={message.senderName} photoURL={message.senderPhotoURL} />}
                title={titleOf(message.chatId)}
                line={`${message.senderId === me ? 'You' : message.senderName}: ${messagePreview(message)}`}
                end={<span className="shrink-0 text-[10px] text-muted-foreground">{when(message.createdAt)}</span>}
                onClick={() => onOpenMessage(message)}
              />
            ))}
          </Section>
        )}
        {otherPeople.length > 0 && (
          <Section title="Other people on Zync">
            {otherPeople.map((person) => (
              <Row
                key={person.uid}
                icon={<PersonAvatar name={person.displayName} photoURL={person.photoURL} />}
                title={person.displayName}
                line="Send a chat request"
                onClick={() => onOpenPerson({ uid: person.uid, name: person.displayName, photoURL: person.photoURL })}
              />
            ))}
          </Section>
        )}
        {loading && <p className="p-4 text-center text-sm text-muted-foreground">Loading…</p>}
        {error && <LoadFailed error={error} onRetry={onRetry} />}
        {nothing && <p className="p-4 text-center text-sm text-muted-foreground">Nothing found.</p>}
        {!searching && !loading && !error && !chats.length && !people.length && !requests.length && (
          <p className="p-4 text-center text-sm text-muted-foreground">Nobody to chat with yet. Invite people to your team or a project, or search for somebody above.</p>
        )}
      </div>
    </div>
  );
}
