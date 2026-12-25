import { useCallback, useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { ArrowDown, Clock, Loader2 } from 'lucide-react';
import { toast } from 'sonner';
import { LoadFailed } from '@/components/LoadFailed';
import { Button } from '@/components/ui/button';
import { useChatHistory, useWaitingMessages } from '@/hooks/useChatHistory';
import { setChatOnScreen } from '@/hooks/use-chat-notifications';
import { useConfirm } from '@/hooks/use-confirm';
import { apiRequest } from '@/lib/api-request';
import { layoutMessages, type ChatMessage, type ChatPerson } from '@/lib/chat';
import { discard, retry, sendLater } from '@/lib/outbox';
import { applyChange, emitTyping, onTyping } from '@/services/chatSocketService';
import { Composer } from './Composer';
import { MessageRow, MessageText } from './MessageRow';

interface ConversationProps {
  chatId: string;
  me: ChatPerson;
  people: ChatPerson[];
  inRoom: boolean;
  /** A message to scroll to, for example a search result. */
  jumpTo?: { id: string } | null;
  /** Shown above the first message. */
  intro?: ReactNode;
}

const TYPING_EVERY_MS = 2000;
const TYPING_ENDS_MS = 5000;
const NEAR_BOTTOM = 120;

const useTyping = (chatId: string, me: ChatPerson) => {
  const [names, setNames] = useState<Record<string, string>>({});
  const lastSent = useRef(0);

  useEffect(() => {
    setNames({});
    const timers = new Map<string, ReturnType<typeof setTimeout>>();
    const remove = (uid: string) => setNames(({ [uid]: _gone, ...others }) => others);
    const stop = onTyping((event) => {
      if (event.chatId !== chatId || event.userId === me.uid) {return;}
      clearTimeout(timers.get(event.userId));
      if (!event.isTyping) {
        remove(event.userId);
        return;
      }
      setNames((current) => ({ ...current, [event.userId]: event.name || 'Someone' }));
      timers.set(event.userId, setTimeout(() => remove(event.userId), TYPING_ENDS_MS));
    });
    return () => {
      stop();
      timers.forEach(clearTimeout);
    };
  }, [chatId, me.uid]);

  const tell = useCallback((isTyping: boolean) => {
    const now = Date.now();
    if (isTyping ? now - lastSent.current < TYPING_EVERY_MS : lastSent.current === 0) {return;}
    lastSent.current = isTyping ? now : 0;
    emitTyping(chatId, isTyping, me.name);
  }, [chatId, me.name]);

  const list = Object.values(names);
  const label = list.length === 0 ? '' : list.length === 1 ? `${list[0]} is typing…` : list.length === 2 ? `${list[0]} and ${list[1]} are typing…` : 'Several people are typing…';
  return { label, tell };
};

/** Give it `key={chatId}`, so nothing of one chat stays when another opens. */
export function Conversation({ chatId, me, people, inRoom, jumpTo, intro }: ConversationProps) {
  const client = useQueryClient();
  const { confirm } = useConfirm();
  const { messages, error, isLoading, retry: retryLoading, hasOlder, loadingOlder, loadOlder } = useChatHistory(chatId);
  const waiting = useWaitingMessages(chatId, me.uid);
  const typing = useTyping(chatId, me);
  const [replyTo, setReplyTo] = useState<ChatMessage | null>(null);
  const [editing, setEditing] = useState<ChatMessage | null>(null);
  const [highlighted, setHighlighted] = useState<string | null>(null);
  const [atBottom, setAtBottom] = useState(true);
  const box = useRef<HTMLDivElement>(null);
  const keepFromBottom = useRef<number | null>(null);

  const known = new Set(messages.map((message) => message.clientId).filter(Boolean));
  const unsent = waiting.filter((item) => !known.has(item.body.clientId));
  const last = messages[messages.length - 1];

  // Tells the server what was read, but only while the person can see it.
  useEffect(() => {
    if (!last) {return;}
    const read = () => {
      if (!document.hidden && last.senderId !== me.uid) {apiRequest(`/api/chat/${chatId}/read`, { method: 'POST' }).catch(() => {});}
    };
    read();
    document.addEventListener('visibilitychange', read);
    return () => document.removeEventListener('visibilitychange', read);
    // Only a new message counts, not a change of one.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [chatId, last?.id, me.uid]);

  useEffect(() => {
    setChatOnScreen(chatId);
    return () => setChatOnScreen(null);
  }, [chatId]);

  const toBottom = useCallback((behavior: ScrollBehavior = 'auto') => {
    box.current?.scrollTo({ top: box.current.scrollHeight, behavior });
  }, []);

  // Older messages come in above: what was on the screen stays there.
  useLayoutEffect(() => {
    if (keepFromBottom.current !== null && box.current) {
      box.current.scrollTop = box.current.scrollHeight - keepFromBottom.current;
      keepFromBottom.current = null;
    }
  }, [messages[0]?.id]); // eslint-disable-line react-hooks/exhaustive-deps

  useLayoutEffect(() => {
    if (atBottom) {toBottom();}
  }, [last?.id, last?.reactions?.length, unsent.length, typing.label, atBottom, toBottom]);

  const showOlder = useCallback(async (limit?: number) => {
    if (box.current) {keepFromBottom.current = box.current.scrollHeight - box.current.scrollTop;}
    try {
      return await loadOlder(limit);
    } catch (failure) {
      keepFromBottom.current = null;
      toast.error((failure as Error).message);
      return [];
    }
  }, [loadOlder]);

  const jump = useCallback(async (id: string) => {
    let found = document.getElementById(`message-${id}`);
    for (let page = 0; !found && page < 10; page += 1) {
      const older = await showOlder(200);
      if (!older.length) {break;}
      await new Promise(requestAnimationFrame);
      found = document.getElementById(`message-${id}`);
    }
    if (!found) {
      toast.error('This message is no longer here.');
      return;
    }
    setAtBottom(false);
    found.scrollIntoView({ block: 'center' });
    setHighlighted(id);
    setTimeout(() => setHighlighted((current) => (current === id ? null : current)), 2500);
  }, [showOlder]);

  const ready = messages.length > 0;
  useEffect(() => {
    if (jumpTo && ready) {jump(jumpTo.id);}
    // A new object is a new wish to go there.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [jumpTo, ready]);

  const act = async (action: Promise<ChatMessage>) => {
    try {
      applyChange(await action);
      return true;
    } catch (failure) {
      toast.error((failure as Error).message);
      return false;
    }
  };

  const send = (text: string, file: File | null) => {
    setAtBottom(true);
    sendLater({
      kind: 'message',
      scope: chatId,
      method: 'POST',
      path: `/api/chat/${chatId}/messages`,
      label: text || file?.name || 'Message',
      file: file || undefined,
      body: {
        clientId: crypto.randomUUID(),
        text,
        type: file ? (/^image\/(png|jpe?g|gif|webp)$/.test(file.type) ? 'image' : 'file') : 'text',
        ...(replyTo ? { replyTo: replyTo.id } : {}),
      },
    }).catch((failure) => toast.error(`Not sent: ${failure.message}`));
    setReplyTo(null);
  };

  const remove = async (message: ChatMessage) => {
    if (await confirm({ title: 'Delete this message?', description: 'It disappears for everyone in this chat.' })) {
      act(apiRequest(`/api/chat/messages/${message.id}`, { method: 'DELETE' }));
    }
  };

  const joinProject = async (message: ChatMessage) => {
    try {
      await apiRequest(`/api/chat/messages/${message.id}/join`, { method: 'POST' });
      client.invalidateQueries({ queryKey: ['projects'] });
      toast.success(`You are now in ${message.projectName}`);
    } catch (failure) {
      toast.error((failure as Error).message);
    }
  };

  const stopComposing = () => {
    setReplyTo(null);
    setEditing(null);
  };

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div className="relative min-h-0 flex-1">
        <div
          ref={box}
          className="h-full overflow-y-auto px-4 pb-3"
          onScroll={({ currentTarget: { scrollTop, scrollHeight, clientHeight } }) => {
            setAtBottom(scrollHeight - scrollTop - clientHeight < NEAR_BOTTOM);
            if (scrollTop < 60 && hasOlder && !loadingOlder) {showOlder();}
          }}
        >
          {intro}
          {(isLoading || loadingOlder) && <Loader2 aria-label="Loading messages" className="mx-auto my-4 h-5 w-5 animate-spin text-muted-foreground" />}
          {error && <LoadFailed error={error} onRetry={retryLoading} />}
          {!isLoading && !error && !ready && !unsent.length && (
            <p className="py-10 text-center text-sm text-muted-foreground">No messages yet. Say hello!</p>
          )}
          <ul aria-label="Messages">
            {layoutMessages(messages).map(({ message, day, first }) => (
              <div key={message.id} className="contents">
                {day && <li className="my-4 text-center text-xs text-muted-foreground">{day}</li>}
                <MessageRow
                  message={message}
                  me={me.uid}
                  people={people}
                  inRoom={inRoom}
                  first={first}
                  highlighted={highlighted === message.id}
                  onReact={(emoji) => act(apiRequest(`/api/chat/messages/${message.id}/reactions`, { method: 'POST', body: { emoji } }))}
                  onReply={() => {
                    setEditing(null);
                    setReplyTo(message);
                  }}
                  onEdit={() => {
                    setReplyTo(null);
                    setEditing(message);
                  }}
                  onDelete={() => remove(message)}
                  onJump={jump}
                  onJoinProject={() => joinProject(message)}
                />
              </div>
            ))}
            {unsent.map((item) => (
              <li key={item.id} className="mt-1 flex flex-col items-end">
                <div className="max-w-[78%] rounded-2xl bg-foreground/60 px-3 py-2 text-background">
                  {item.file && <p className="break-all text-sm italic">{item.file.name}</p>}
                  {item.body.text && <MessageText text={item.body.text} />}
                </div>
                {item.error ? (
                  <span className="mt-0.5 flex items-center gap-2 text-xs text-destructive">
                    Not sent: {item.error}
                    <button type="button" className="underline" onClick={() => retry(item.id!)}>Try again</button>
                    <button type="button" className="underline" onClick={() => discard(item.id!)}>Delete</button>
                  </span>
                ) : (
                  <span className="mt-0.5 flex items-center gap-1 text-xs text-muted-foreground">
                    <Clock className="h-3 w-3" /> {navigator.onLine ? 'Sending…' : 'Will be sent when you are online'}
                  </span>
                )}
              </li>
            ))}
          </ul>
        </div>
        {!atBottom && (
          <Button size="icon" variant="secondary" aria-label="Go to the newest message" className="absolute bottom-3 right-4 rounded-full shadow" onClick={() => toBottom('smooth')}>
            <ArrowDown className="h-4 w-4" />
          </Button>
        )}
      </div>
      <p aria-live="polite" className="h-4 px-4 text-xs text-muted-foreground">{typing.label}</p>
      <Composer
        replyTo={replyTo}
        editing={editing}
        onCancel={stopComposing}
        onSend={send}
        onTyping={typing.tell}
        onSaveEdit={async (text) => {
          if (await act(apiRequest(`/api/chat/messages/${editing!.id}`, { method: 'PATCH', body: { text } }))) {setEditing(null);}
        }}
      />
    </div>
  );
}
