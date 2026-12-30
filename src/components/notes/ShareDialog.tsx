import { FormEvent, useCallback, useEffect, useState } from 'react';
import { Copy, Loader2, X } from 'lucide-react';
import { toast } from 'sonner';
import { Avatar, AvatarFallback, AvatarImage } from '@/components/ui/avatar';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { getFullUrl } from '@/lib/utils';
import { fetchSharePeople, removeShare, SharePerson, ShareRole, shareWith } from '@/services/notesService';

export interface ShareDialogTarget {
  kind: 'note' | 'folder';
  id: string;
  name: string;
  /** Only the owner can change who has access. Others see the list. */
  canManage: boolean;
}

interface ShareDialogProps {
  target: ShareDialogTarget | null;
  /** People this person already works with. */
  users: any[];
  onClose: () => void;
}

const ROLE_LABELS = { owner: 'Owner', editor: 'Can edit', viewer: 'Can view' };

const RoleSelect = ({ value, onChange, label }: { value: ShareRole; onChange: (role: ShareRole) => void; label: string }) => (
  <Select value={value} onValueChange={(role) => onChange(role as ShareRole)}>
    <SelectTrigger className="h-9 w-[115px] shrink-0 text-xs" aria-label={label}><SelectValue /></SelectTrigger>
    <SelectContent>
      <SelectItem value="viewer">{ROLE_LABELS.viewer}</SelectItem>
      <SelectItem value="editor">{ROLE_LABELS.editor}</SelectItem>
    </SelectContent>
  </Select>
);

/** Who can open a note or a folder, and what they may do with it. */
export const ShareDialog = ({ target, users, onClose }: ShareDialogProps) => {
  const [people, setPeople] = useState<SharePerson[] | null>(null);
  const [failed, setFailed] = useState(false);
  const [personId, setPersonId] = useState('');
  const [email, setEmail] = useState('');
  const [role, setRole] = useState<ShareRole>('viewer');
  const [busy, setBusy] = useState(false);
  const { kind, id } = target || {};

  const load = useCallback(async () => {
    if (!kind || !id) {return;}
    try {
      setPeople(await fetchSharePeople({ kind, id }));
      setFailed(false);
    } catch {
      setFailed(true);
    }
  }, [kind, id]);

  useEffect(() => {
    setPeople(null);
    setPersonId('');
    setEmail('');
    setRole('viewer');
    load();
  }, [load]);

  if (!target) {return null;}

  const run = async (action: () => Promise<unknown>, done?: string) => {
    setBusy(true);
    try {
      await action();
      if (done) {toast.success(done);}
      return true;
    } catch (error) {
      toast.error((error as Error).message);
      return false;
    } finally {
      await load();
      setBusy(false);
    }
  };

  const addPerson = async (event: FormEvent) => {
    event.preventDefault();
    const who = email.trim() ? { email: email.trim() } : { userId: personId };
    if (await run(() => shareWith(target, who, role), 'Shared')) {
      setPersonId('');
      setEmail('');
    }
  };

  const copyLink = async () => {
    try {
      await navigator.clipboard.writeText(`${window.location.origin}/dashboard/notes?note=${target.id}`);
      toast.success('Link copied. It opens only for people on this list.');
    } catch {
      toast.error('Could not copy the link');
    }
  };

  const candidates = users.filter((user) => !people?.some((person) => person.uid === user.uid));

  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="max-h-[90vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle className="break-words pr-6">Share “{target.name}”</DialogTitle>
          <DialogDescription>
            {!target.canManage
              ? `Only the owner can change who has access to this ${target.kind}.`
              : target.kind === 'folder'
                ? 'People here can open every note in this folder.'
                : 'Choose who can open this note, and whether they can change it.'}
          </DialogDescription>
        </DialogHeader>

        {target.canManage && (
          <form onSubmit={addPerson} className="space-y-3">
            <div className="flex gap-2">
              <Select value={personId} onValueChange={(value) => { setPersonId(value); setEmail(''); }}>
                <SelectTrigger className="h-9" aria-label="Person"><SelectValue placeholder="Choose a person" /></SelectTrigger>
                <SelectContent>
                  {candidates.map((user) => (
                    <SelectItem key={user.uid} value={user.uid}>{user.displayName || user.email}</SelectItem>
                  ))}
                  {candidates.length === 0 && (
                    <p className="px-2 py-3 text-xs text-muted-foreground">Nobody else to choose. Add people on the People page.</p>
                  )}
                </SelectContent>
              </Select>
              <RoleSelect value={role} onChange={setRole} label="What they can do" />
            </div>
            {target.kind === 'note' && (
              <div className="space-y-1.5">
                <Label htmlFor="share-email" className="text-xs text-muted-foreground">Or their email, if they use Zync but are not in your team</Label>
                <Input
                  id="share-email"
                  type="email"
                  className="h-9"
                  value={email}
                  onChange={(event) => { setEmail(event.target.value); setPersonId(''); }}
                />
              </div>
            )}
            <Button type="submit" size="sm" disabled={busy || (!personId && !email.trim())}>
              {busy && <Loader2 className="mr-2 h-3.5 w-3.5 animate-spin" />} Share
            </Button>
          </form>
        )}

        <section aria-label="People with access">
          <h3 className="mb-1 text-sm font-semibold">People with access</h3>
          {failed && !people ? (
            <p className="text-sm text-muted-foreground">
              Could not load the list. <button type="button" className="underline" onClick={load}>Try again</button>
            </p>
          ) : !people ? (
            <Loader2 className="h-4 w-4 animate-spin text-muted-foreground" aria-label="Loading" />
          ) : (
            <ul>
              {people.map((person) => (
                <li key={person.uid} className="flex min-h-12 items-center gap-3">
                  <Avatar className="h-7 w-7">
                    <AvatarImage src={getFullUrl(person.photoURL)} alt="" />
                    <AvatarFallback className="text-[10px]">{person.name.slice(0, 2).toUpperCase()}</AvatarFallback>
                  </Avatar>
                  <span className="min-w-0 flex-1 truncate text-sm">{person.name}</span>
                  {person.role === 'owner' || !target.canManage ? (
                    <span className="text-xs text-muted-foreground">{ROLE_LABELS[person.role]}</span>
                  ) : (
                    <>
                      <RoleSelect
                        value={person.role}
                        label={`What ${person.name} can do`}
                        onChange={(next) => run(() => shareWith(target, { userId: person.uid }, next))}
                      />
                      <Button
                        variant="ghost"
                        size="icon"
                        className="h-8 w-8 shrink-0"
                        aria-label={`Remove ${person.name}`}
                        disabled={busy}
                        onClick={() => run(() => removeShare(target, person.uid), `${person.name} no longer has access`)}
                      >
                        <X className="h-4 w-4" />
                      </Button>
                    </>
                  )}
                </li>
              ))}
            </ul>
          )}
        </section>

        {target.kind === 'note' && (
          <Button variant="outline" size="sm" className="gap-2" onClick={copyLink}>
            <Copy className="h-3.5 w-3.5" /> Copy link
          </Button>
        )}
      </DialogContent>
    </Dialog>
  );
};
