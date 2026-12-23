import { FolderKanban, Users } from 'lucide-react';
import { Avatar, AvatarFallback, AvatarImage } from '@/components/ui/avatar';
import type { Chat } from '@/lib/chat';
import { cn, getFullUrl } from '@/lib/utils';

const initials = (name: string) =>
  name.trim().split(/\s+/).slice(0, 2).map((word) => word[0]).join('').toUpperCase() || '?';

export function PersonAvatar({ name, photoURL, online, className }: {
  name: string;
  photoURL?: string | null;
  online?: boolean;
  className?: string;
}) {
  return (
    <span className="relative shrink-0">
      <Avatar className={cn('h-10 w-10', className)}>
        <AvatarImage src={getFullUrl(photoURL || undefined)} referrerPolicy="no-referrer" alt="" />
        <AvatarFallback className="text-xs">{initials(name)}</AvatarFallback>
      </Avatar>
      {online && (
        <span role="img" aria-label="Online" className="absolute bottom-0 right-0 h-2.5 w-2.5 rounded-full border-2 border-background bg-green-500" />
      )}
    </span>
  );
}

export function RoomIcon({ type, className }: { type: Chat['type']; className?: string }) {
  const Icon = type === 'project' ? FolderKanban : Users;
  return (
    <span className={cn('flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-secondary text-muted-foreground', className)}>
      <Icon className="h-[45%] w-[45%]" />
    </span>
  );
}
