import { useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { LogOut, Pencil, Star, Trash2, UserMinus, UserPlus } from 'lucide-react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from '@/components/ui/sheet';
import { useConfirm } from '@/hooks/use-confirm';
import { apiRequest } from '@/lib/api-request';
import { chatTitle, type Chat, type ChatMessage, type ChatPerson } from '@/lib/chat';
import { CHATS_KEY } from '@/services/chatSocketService';
import { ChatImage, FileLink } from './ChatFile';
import { PeoplePicker } from './PeoplePicker';
import { PersonAvatar, RoomIcon } from './PersonAvatar';

interface ChatDetailsProps {
  chat: Chat;
  me: ChatPerson;
  people: ChatPerson[];
  isOnline: (uid: string) => boolean;
  closeFriend: boolean;
  onToggleCloseFriend: () => void;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onLeft: () => void;
}

export function ChatDetails({ chat, me, people, isOnline, closeFriend, onToggleCloseFriend, open, onOpenChange, onLeft }: ChatDetailsProps) {
  const client = useQueryClient();
  const { confirm } = useConfirm();
  const [adding, setAdding] = useState(false);
  const [chosen, setChosen] = useState<string[]>([]);
  const [name, setName] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const title = chatTitle(chat, me.uid);
  const other = chat.members.find((person) => person.uid !== me.uid);
  const files = useQuery<ChatMessage[]>({
    queryKey: ['chat', 'files', chat.id],
    queryFn: () => apiRequest(`/api/chat/${chat.id}/files`),
    enabled: open,
    staleTime: 0,
  });
  const photos = files.data?.filter((message) => message.type === 'image') || [];
  const documents = files.data?.filter((message) => message.type === 'file') || [];

  const run = async (path: string, method: string, body?: object) => {
    setBusy(true);
    try {
      await apiRequest(`/api/chat/${chat.id}${path}`, { method, body });
      await client.invalidateQueries({ queryKey: CHATS_KEY });
      return true;
    } catch (error) {
      toast.error((error as Error).message);
      return false;
    } finally {
      setBusy(false);
    }
  };

  const clear = async () => {
    if (await confirm({ title: 'Clear this chat?', description: 'All messages disappear for you. Other people keep theirs.' })) {
      if (await run('/clear', 'POST')) {onOpenChange(false);}
    }
  };
  const leave = async () => {
    if (await confirm({ title: `Leave ${title}?`, description: 'You no longer see this group and its messages.' })) {
      if (await run(`/members/${me.uid}`, 'DELETE')) {
        onOpenChange(false);
        onLeft();
      }
    }
  };
  const removePerson = async (person: ChatPerson) => {
    if (await confirm({ title: `Remove ${person.name}?`, description: `${person.name} no longer sees this group and its messages.` })) {
      run(`/members/${person.uid}`, 'DELETE');
    }
  };

  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      <SheetContent className="flex w-full flex-col gap-6 overflow-y-auto sm:max-w-sm">
        <SheetHeader className="items-center">
          {chat.type === 'direct'
            ? <PersonAvatar name={title} photoURL={other?.photoURL} online={!!other && isOnline(other.uid)} className="h-20 w-20" />
            : <RoomIcon type={chat.type} className="h-20 w-20" />}
          <SheetTitle className="max-w-full break-words">{title}</SheetTitle>
          <SheetDescription>
            {chat.type === 'project' ? 'Chat of this project. Its people are the people of the project.' : chat.type === 'group' ? `Group of ${chat.members.length}` : 'Chat between the two of you'}
          </SheetDescription>
          {chat.type === 'direct' && (
            <Button variant="outline" size="sm" onClick={onToggleCloseFriend} aria-pressed={closeFriend}>
              <Star className={`mr-2 h-4 w-4 ${closeFriend ? 'fill-yellow-400 text-yellow-500' : ''}`} />
              {closeFriend ? 'Close friend' : 'Add to close friends'}
            </Button>
          )}
        </SheetHeader>

        {chat.type !== 'direct' && (
          <section>
            <div className="mb-2 flex items-center justify-between">
              <h3 className="text-sm font-semibold">People</h3>
              {chat.type === 'group' && (
                <Button variant="ghost" size="sm" onClick={() => {
                  setChosen([]);
                  setAdding(true);
                }}>
                  <UserPlus className="mr-2 h-4 w-4" /> Add
                </Button>
              )}
            </div>
            <ul className="space-y-1">
              {chat.members.map((person) => (
                <li key={person.uid} className="flex items-center gap-3 py-1">
                  <PersonAvatar name={person.name} photoURL={person.photoURL} online={isOnline(person.uid)} className="h-8 w-8" />
                  <span className="min-w-0 flex-1 truncate text-sm">
                    {person.uid === me.uid ? 'You' : person.name}
                    {person.uid === chat.ownerId && <span className="text-muted-foreground"> · Owner</span>}
                  </span>
                  {chat.type === 'group' && chat.ownerId === me.uid && person.uid !== me.uid && (
                    <Button variant="ghost" size="icon" className="h-7 w-7" disabled={busy} aria-label={`Remove ${person.name}`} onClick={() => removePerson(person)}>
                      <UserMinus className="h-4 w-4" />
                    </Button>
                  )}
                </li>
              ))}
            </ul>
          </section>
        )}

        <section>
          <h3 className="mb-2 text-sm font-semibold">Photos</h3>
          {photos.length
            ? <div className="grid grid-cols-3 gap-1">{photos.map((message) => <ChatImage key={message.id} message={message} className="aspect-square h-auto w-full" />)}</div>
            : <p className="text-sm text-muted-foreground">{files.isLoading ? 'Loading…' : files.error ? 'Could not load the photos.' : 'No photos yet.'}</p>}
        </section>
        <section>
          <h3 className="mb-2 text-sm font-semibold">Files</h3>
          {documents.length
            ? <ul>{documents.map((message) => <li key={message.id}><FileLink message={message} /></li>)}</ul>
            : <p className="text-sm text-muted-foreground">{files.isLoading ? 'Loading…' : files.error ? 'Could not load the files.' : 'No files yet.'}</p>}
        </section>

        <div className="mt-auto flex flex-col gap-2">
          {chat.type === 'group' && (
            <Button variant="outline" onClick={() => setName(chat.name || '')}><Pencil className="mr-2 h-4 w-4" /> Rename group</Button>
          )}
          <Button variant="outline" onClick={clear} disabled={busy}><Trash2 className="mr-2 h-4 w-4" /> Clear chat for me</Button>
          {chat.type === 'group' && (
            <Button variant="outline" className="text-destructive" onClick={leave} disabled={busy}><LogOut className="mr-2 h-4 w-4" /> Leave group</Button>
          )}
        </div>
      </SheetContent>

      <Dialog open={adding} onOpenChange={setAdding}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader><DialogTitle>Add people to {title}</DialogTitle></DialogHeader>
          <PeoplePicker
            people={people.filter((person) => !chat.members.some((member) => member.uid === person.uid))}
            chosen={chosen}
            onChange={setChosen}
          />
          <DialogFooter>
            <Button
              disabled={busy || !chosen.length}
              onClick={async () => {
                if (await run('/members', 'POST', { uids: chosen })) {setAdding(false);}
              }}
            >
              Add
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
      <Dialog open={name !== null} onOpenChange={(isOpen) => !isOpen && setName(null)}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader><DialogTitle>Rename group</DialogTitle></DialogHeader>
          <form
            className="space-y-4"
            onSubmit={async (event) => {
              event.preventDefault();
              if (name?.trim() && (await run('', 'PATCH', { name: name.trim() }))) {setName(null);}
            }}
          >
            <Input value={name || ''} maxLength={80} aria-label="Name of the group" onChange={(event) => setName(event.target.value)} />
            <DialogFooter><Button type="submit" disabled={busy || !name?.trim()}>Save</Button></DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </Sheet>
  );
}
