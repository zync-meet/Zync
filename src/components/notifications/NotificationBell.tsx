import { useState } from 'react';
import { formatDistanceToNow } from 'date-fns';
import { Bell, CheckCircle2, CheckSquare, FileText, Loader2, MessageSquare, Users, Video } from 'lucide-react';
import { useNavigate } from 'react-router-dom';
import { Button } from '@/components/ui/button';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { useNotifications } from '@/hooks/use-notifications';
import { cn } from '@/lib/utils';

const ICONS: [prefix: string, icon: typeof Bell][] = [
  ['task-comment', MessageSquare],
  ['task-done', CheckCircle2],
  ['task', CheckSquare],
  ['chat', MessageSquare],
  ['meeting', Video],
  ['note', FileText],
  ['team', Users],
];

const iconFor = (type: string) => ICONS.find(([prefix]) => type.startsWith(prefix))?.[1] || Bell;

/** The bell with the number of unread notifications, and the inbox behind it. */
export const NotificationBell = ({ uid }: { uid?: string }) => {
  const navigate = useNavigate();
  const [isOpen, setIsOpen] = useState(false);
  const { items, unread, hasMore, loading, failed, reload, open, loadMore, markAllRead } = useNotifications(uid, navigate);

  return (
    <Popover open={isOpen} onOpenChange={setIsOpen}>
      <PopoverTrigger asChild>
        <Button
          variant="ghost"
          size="icon"
          className="relative h-9 w-9 rounded-full"
          aria-label={unread > 0 ? `Notifications, ${unread} unread` : 'Notifications'}
        >
          <Bell className="h-5 w-5" />
          {unread > 0 && (
            <span className="absolute -right-0.5 -top-0.5 flex h-4 min-w-4 items-center justify-center rounded-full bg-red-600 px-1 text-[10px] font-semibold text-white">
              {unread > 99 ? '99+' : unread}
            </span>
          )}
        </Button>
      </PopoverTrigger>
      <PopoverContent align="end" className="w-[min(380px,calc(100vw-1.5rem))] p-0">
        <div className="flex h-12 items-center justify-between border-b border-border/40 px-4">
          <h2 className="text-sm font-semibold">Notifications</h2>
          {unread > 0 && (
            <button type="button" className="text-xs text-muted-foreground hover:text-foreground" onClick={markAllRead}>
              Mark all as read
            </button>
          )}
        </div>
        <div className="max-h-[min(460px,70vh)] overflow-y-auto">
          {loading && <Loader2 className="mx-auto my-8 h-5 w-5 animate-spin text-muted-foreground" aria-label="Loading" />}
          {failed && (
            <p className="px-4 py-8 text-center text-sm text-muted-foreground">
              Could not load your notifications.{' '}
              <button type="button" className="underline" onClick={reload}>Try again</button>
            </p>
          )}
          {!loading && !failed && items.length === 0 && (
            <p className="px-4 py-8 text-center text-sm text-muted-foreground">
              Nothing yet. Tasks, comments, invites and messages for you will show up here.
            </p>
          )}
          <ul>
            {items.map((item) => {
              const Icon = iconFor(item.type);
              return (
                <li key={item.id}>
                  <button
                    type="button"
                    className={cn('flex w-full gap-3 px-4 py-3 text-left hover:bg-secondary/50', !item.readAt && 'bg-secondary/30')}
                    onClick={() => {
                      setIsOpen(false);
                      open(item);
                    }}
                  >
                    <Icon className="mt-0.5 h-4 w-4 shrink-0 text-muted-foreground" aria-hidden />
                    <span className="min-w-0 flex-1">
                      <span className={cn('block text-sm', !item.readAt && 'font-semibold')}>
                        {item.title}
                        {item.count > 1 && ` (${item.count})`}
                      </span>
                      {item.body && <span className="block break-words text-xs text-muted-foreground line-clamp-2">{item.body}</span>}
                      <span className="mt-0.5 block text-[11px] text-muted-foreground">
                        {formatDistanceToNow(new Date(item.createdAt), { addSuffix: true })}
                      </span>
                    </span>
                    {!item.readAt && <span className="mt-1.5 h-2 w-2 shrink-0 rounded-full bg-blue-500" aria-label="Unread" />}
                  </button>
                </li>
              );
            })}
          </ul>
          {hasMore && (
            <Button variant="ghost" size="sm" className="my-1 w-full" onClick={loadMore}>Show older</Button>
          )}
        </div>
      </PopoverContent>
    </Popover>
  );
};
