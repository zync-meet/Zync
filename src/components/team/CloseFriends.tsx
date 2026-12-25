import { useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import { PersonAvatar } from '@/components/chat/PersonAvatar';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import type { Contact } from '@/hooks/useTeams';
import { apiRequest } from '@/lib/api-request';
import { getUserName } from '@/lib/utils';

interface CloseFriendsProps {
  uid?: string;
  /** The uids that were chosen, once they are loaded. */
  chosen?: string[];
  people: Contact[];
  isOnline: (uid: string) => boolean;
  onOpen: (person: Contact) => void;
}

/** People this person writes to often. Only they see the list. */
export const CloseFriends = ({ uid, chosen: saved, people, isOnline, onOpen }: CloseFriendsProps) => {
  const queryClient = useQueryClient();
  const chosen = saved || [];
  const [editing, setEditing] = useState(false);
  const [busy, setBusy] = useState('');
  const others = people.filter((person) => person.uid !== uid);
  const friends = others.filter((person) => chosen.includes(person.uid));

  const toggle = async (friendId: string) => {
    const mark = (isFriend: boolean) =>
      queryClient.setQueryData(['me', uid], (me: any) => me && {
        ...me,
        closeFriends: [...(me.closeFriends || []).filter((id: string) => id !== friendId), ...(isFriend ? [friendId] : [])],
      });
    const was = chosen.includes(friendId);
    setBusy(friendId);
    // An answer that is still on its way would bring the old list back.
    await queryClient.cancelQueries({ queryKey: ['me', uid] });
    mark(!was);
    try {
      mark((await apiRequest('/api/users/close-friends/toggle', { method: 'POST', body: { friendId } })).isCloseFriend);
    } catch (error) {
      mark(was);
      toast.error((error as Error).message);
    } finally {
      setBusy('');
    }
  };

  return (
    <section aria-label="Close friends">
      <div className="mb-1 flex items-center justify-between">
        <h2 className="text-sm font-medium text-muted-foreground">Close friends</h2>
        <Button variant="ghost" size="sm" disabled={!saved} onClick={() => setEditing(true)}>Edit</Button>
      </div>
      {friends.length ? (
        <ul>
          {friends.map((person) => (
            <li key={person.uid}>
              <button type="button" onClick={() => onOpen(person)} className="flex w-full items-center gap-3 rounded-lg px-2 py-1.5 text-left text-sm hover:bg-secondary/50">
                <PersonAvatar name={getUserName(person)} photoURL={person.photoURL} online={isOnline(person.uid)} className="h-8 w-8" />
                <span className="truncate">{getUserName(person)}</span>
              </button>
            </li>
          ))}
        </ul>
      ) : (
        <p className="text-sm text-muted-foreground">People you write to often. Only you see this list.</p>
      )}
      <Dialog open={editing} onOpenChange={setEditing}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Close friends</DialogTitle>
            <DialogDescription>Choose the people you write to often. Only you see this list.</DialogDescription>
          </DialogHeader>
          <ul className="max-h-[60vh] overflow-y-auto">
            {others.map((person) => (
              <li key={person.uid}>
                <label className="flex min-h-12 cursor-pointer items-center gap-3 rounded-lg px-2 hover:bg-secondary/50">
                  <Checkbox checked={chosen.includes(person.uid)} disabled={busy === person.uid} onCheckedChange={() => toggle(person.uid)} />
                  <PersonAvatar name={getUserName(person)} photoURL={person.photoURL} className="h-8 w-8" />
                  <span className="truncate text-sm">{getUserName(person)}</span>
                </label>
              </li>
            ))}
            {!others.length && <li className="py-6 text-center text-sm text-muted-foreground">There is nobody to choose yet. People from your teams and projects appear here.</li>}
          </ul>
        </DialogContent>
      </Dialog>
    </section>
  );
};
