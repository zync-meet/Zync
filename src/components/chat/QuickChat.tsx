import { X } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { directChatId, type ChatPerson } from '@/lib/chat';
import { Conversation } from './Conversation';
import { PersonAvatar } from './PersonAvatar';

/** A small chat beside another screen. */
export function QuickChat({ me, person, online, onOpenFull, onClose }: {
  me: ChatPerson;
  person: ChatPerson;
  online: boolean;
  onOpenFull: () => void;
  onClose: () => void;
}) {
  const chatId = directChatId(me.uid, person.uid);
  return (
    <div className="flex h-full min-h-0 flex-col">
      <header className="flex items-center gap-2 border-b border-border/10 p-3">
        <PersonAvatar name={person.name} photoURL={person.photoURL} online={online} className="h-8 w-8" />
        <span className="min-w-0 flex-1 truncate text-sm font-semibold">{person.name}</span>
        <Button variant="ghost" size="sm" onClick={onOpenFull}>Open full chat</Button>
        <Button variant="ghost" size="icon" className="h-8 w-8" aria-label="Close chat" onClick={onClose}><X className="h-4 w-4" /></Button>
      </header>
      <Conversation key={chatId} chatId={chatId} me={me} people={[me, person]} inRoom={false} />
    </div>
  );
}
