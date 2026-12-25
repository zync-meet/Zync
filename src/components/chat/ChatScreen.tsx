import { useEffect, useMemo, useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { ArrowLeft, Info, MessageSquare } from 'lucide-react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { useChats } from '@/hooks/useChats';
import { useMe } from '@/hooks/useMe';
import { apiRequest } from '@/lib/api-request';
import { chatTitle, directChatId, otherUid, toPerson, type Chat, type ChatPerson } from '@/lib/chat';
import { CHATS_KEY } from '@/services/chatSocketService';
import { ChatDetails } from './ChatDetails';
import { ChatList, type ChatRequest } from './ChatList';
import { AnswerRequest, SendRequest } from './ChatRequests';
import { Conversation } from './Conversation';
import { NewGroupDialog } from './NewGroupDialog';
import { PersonAvatar, RoomIcon } from './PersonAvatar';

interface AppUser {
  uid: string;
  displayName?: string;
  email?: string;
  photoURL?: string;
}

interface ChatScreenProps {
  currentUser: { uid: string; displayName?: string | null; email?: string | null; photoURL?: string | null };
  /** Everybody this person shares a team, a project or an accepted request with. */
  users: AppUser[];
  userStatuses: Record<string, { status?: string } | undefined>;
  chatId: string | null;
  onOpenChat: (chatId: string | null) => void;
  /** The list and the chat take turns on a phone. */
  mobile?: boolean;
}

export function ChatScreen({ currentUser, users, userStatuses, chatId, onOpenChat, mobile }: ChatScreenProps) {
  const client = useQueryClient();
  const chats = useChats();
  const { data: account } = useMe();
  const [stranger, setStranger] = useState<ChatPerson | null>(null);
  const [request, setRequest] = useState<ChatRequest | null>(null);
  const [jumpTo, setJumpTo] = useState<{ chatId: string; id: string } | null>(null);
  const [details, setDetails] = useState(false);
  const [newGroup, setNewGroup] = useState(false);

  const me = toPerson({ uid: currentUser.uid, displayName: account?.displayName || currentUser.displayName || undefined, email: currentUser.email || undefined, photoURL: currentUser.photoURL || undefined });
  const people = useMemo(() => users.filter((user) => user.uid !== currentUser.uid).map(toPerson), [users, currentUser.uid]);
  const requests: ChatRequest[] = (account?.chatRequests || []).filter((item: ChatRequest) => item.status === 'pending');
  const closeFriends = account?.closeFriends || [];
  const isOnline = (uid: string) => userStatuses[uid]?.status === 'online';

  // New chat requests come with the account, which is otherwise loaded only once.
  useEffect(() => {
    client.invalidateQueries({ queryKey: ['me'] });
  }, [client]);

  const chat = useMemo<Chat | null>(() => {
    if (!chatId) {return null;}
    const listed = chats.data?.find((item) => item.id === chatId);
    if (listed) {return listed;}
    const person = people.find((item) => item.uid === otherUid(chatId, me.uid));
    return person ? { id: chatId, type: 'direct', members: [me, person], unread: 0 } : null;
    // `me` is a new object on every render; only the uid matters here.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [chatId, chats.data, people, me.uid]);

  const show = (next: { chatId?: string | null; stranger?: ChatPerson; request?: ChatRequest }) => {
    setStranger(next.stranger || null);
    setRequest(next.request || null);
    setDetails(false);
    setJumpTo(null);
    onOpenChat(next.chatId || null);
  };

  const toggleCloseFriend = async (uid: string) => {
    try {
      await apiRequest('/api/users/close-friends/toggle', { method: 'POST', body: { friendId: uid } });
      client.invalidateQueries({ queryKey: ['me'] });
    } catch (error) {
      toast.error((error as Error).message);
    }
  };

  const other = chat?.type === 'direct' ? chat.members.find((person) => person.uid !== me.uid) : undefined;
  const somethingOpen = Boolean(chatId || stranger || request);

  return (
    <div className="flex h-full min-h-0 w-full">
      {(!mobile || !somethingOpen) && (
        <ChatList
          className={mobile ? 'w-full' : 'w-80 shrink-0 border-r border-border/10'}
          chats={chats.data || []}
          loading={chats.isLoading && !people.length}
          error={chats.data ? null : chats.error}
          onRetry={chats.refetch}
          me={me.uid}
          people={people}
          requests={requests}
          closeFriends={closeFriends}
          isOnline={isOnline}
          selected={chatId}
          onOpenChat={(id) => show({ chatId: id })}
          onOpenPerson={(person) =>
            people.some((item) => item.uid === person.uid) ? show({ chatId: directChatId(me.uid, person.uid) }) : show({ stranger: person })
          }
          onOpenRequest={(item) => show({ request: item })}
          onOpenMessage={(message) => {
            show({ chatId: message.chatId });
            setJumpTo({ chatId: message.chatId, id: message.id });
          }}
          onNewGroup={() => setNewGroup(true)}
        />
      )}
      {(!mobile || somethingOpen) && (
        <div className="flex min-w-0 flex-1 flex-col">
          {(mobile || chat) && (
            <header className="flex items-center gap-3 border-b border-border/10 px-3 py-2">
              {mobile && <Button variant="ghost" size="icon" aria-label="Back to all chats" onClick={() => show({})}><ArrowLeft className="h-5 w-5" /></Button>}
              {chat && (
                <>
                  {other ? <PersonAvatar name={other.name} photoURL={other.photoURL} online={isOnline(other.uid)} className="h-9 w-9" /> : <RoomIcon type={chat.type} className="h-9 w-9" />}
                  <div className="min-w-0 flex-1">
                    <h2 className="truncate font-semibold">{chatTitle(chat, me.uid)}</h2>
                    <p className="truncate text-xs text-muted-foreground">
                      {other ? (isOnline(other.uid) ? 'Online' : 'Offline') : `${chat.type === 'project' ? 'Project' : 'Group'} · ${chat.members.length} people`}
                    </p>
                  </div>
                  <Button variant="ghost" size="icon" aria-label="Chat details" onClick={() => setDetails(true)} className={mobile ? 'mr-10' : undefined}><Info className="h-5 w-5" /></Button>
                </>
              )}
            </header>
          )}
          {request ? (
            <AnswerRequest
              key={request.senderId}
              request={request}
              onAnswered={async (accepted) => {
                await Promise.all([client.invalidateQueries({ queryKey: ['me'] }), client.invalidateQueries({ queryKey: CHATS_KEY })]);
                show({ chatId: accepted ? directChatId(me.uid, request.senderId) : null });
              }}
            />
          ) : stranger ? (
            <SendRequest key={stranger.uid} person={stranger} />
          ) : chat ? (
            <Conversation
              key={chat.id}
              chatId={chat.id}
              me={me}
              people={chat.members}
              inRoom={chat.type !== 'direct'}
              jumpTo={jumpTo?.chatId === chat.id ? jumpTo : null}
            />
          ) : (
            <div className="flex flex-1 flex-col items-center justify-center gap-3 p-6 text-center text-sm text-muted-foreground">
              <MessageSquare className="h-10 w-10 opacity-30" />
              {!chatId ? 'Choose a chat, or start a new one.' : chats.isLoading ? 'Loading…' : 'This chat is not available to you.'}
            </div>
          )}
          {chat && (
            <ChatDetails
              key={`details-${chat.id}`}
              chat={chat}
              me={me}
              people={people}
              isOnline={isOnline}
              closeFriend={!!other && closeFriends.includes(other.uid)}
              onToggleCloseFriend={() => other && toggleCloseFriend(other.uid)}
              open={details}
              onOpenChange={setDetails}
              onLeft={() => show({})}
            />
          )}
        </div>
      )}
      <NewGroupDialog
        open={newGroup}
        onOpenChange={setNewGroup}
        people={people}
        onCreated={async (id) => {
          await client.invalidateQueries({ queryKey: CHATS_KEY });
          show({ chatId: id });
        }}
      />
    </div>
  );
}
