import { useState } from 'react';
import { ArrowRightLeft, MessageSquare, MoreVertical, Shield, ShieldOff, UserMinus } from 'lucide-react';
import { formatDistanceToNow, isValid } from 'date-fns';
import { toast } from 'sonner';
import { PersonAvatar } from '@/components/chat/PersonAvatar';
import { Button } from '@/components/ui/button';
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from '@/components/ui/dropdown-menu';
import { useConfirm } from '@/hooks/use-confirm';
import { type Contact, type Team, useRefreshTeams } from '@/hooks/useTeams';
import { apiRequest } from '@/lib/api-request';
import { canRemove, roleIn } from '@/lib/teams';
import { getUserName } from '@/lib/utils';
import { PinDialog } from './PinDialog';

interface MemberRowProps {
  person: Contact;
  team: Team;
  uid?: string;
  presence?: { status?: string; lastSeen?: string };
  onChat: (person: any) => void;
}

const ROLES = { owner: 'Owner', admin: 'Admin', member: '' };

const presenceText = ({ status, lastSeen }: NonNullable<MemberRowProps['presence']>) => {
  if (status === 'online') {return 'Online';}
  const seen = new Date(lastSeen || NaN);
  return isValid(seen) ? `Seen ${formatDistanceToNow(seen, { addSuffix: true })}` : 'Offline';
};

export const MemberRow = ({ person, team, uid, presence = {}, onChat }: MemberRowProps) => {
  const { confirm } = useConfirm();
  const refresh = useRefreshTeams();
  const [busy, setBusy] = useState(false);
  const [handingOver, setHandingOver] = useState(false);
  const name = getUserName(person);
  const role = roleIn(team, person.uid);
  const iAmOwner = roleIn(team, uid) === 'owner';
  const isYou = person.uid === uid;

  const run = async (action: () => Promise<unknown>, done: string) => {
    setBusy(true);
    try {
      await action();
      toast.success(done);
      await refresh();
    } catch (error) {
      toast.error((error as Error).message);
    } finally {
      setBusy(false);
    }
  };
  const changeAdmin = () =>
    run(
      () => apiRequest(`/api/teams/${team.id}/${role === 'admin' ? 'demote' : 'promote'}-admin`, { method: 'POST', body: { userId: person.uid } }),
      role === 'admin' ? `${name} is no longer an admin.` : `${name} is now an admin.`
    );
  const removePerson = async () => {
    const sure = await confirm({
      title: 'Remove from team',
      description: `${name} can no longer see ${team.name}.`,
      checkboxLabel: `I confirm I want to remove ${name}`,
    });
    if (sure) {
      await run(() => apiRequest(`/api/teams/${team.id}/members/${encodeURIComponent(person.uid)}`, { method: 'DELETE' }), `${name} was removed.`);
    }
  };

  return (
    <li className="flex items-center gap-3 rounded-xl border border-border/20 bg-card/50 p-3">
      <PersonAvatar name={name} photoURL={person.photoURL} online={presence.status === 'online'} />
      <div className="min-w-0 flex-1">
        <p className="truncate font-medium">
          {name}
          {[isYou && 'You', role && ROLES[role]].filter(Boolean).map((label) => (
            <span key={String(label)} className="ml-2 rounded-full bg-secondary px-2 py-0.5 text-xs font-normal text-muted-foreground">{label}</span>
          ))}
        </p>
        <p className="truncate text-sm text-muted-foreground">{[person.email, !isYou && presenceText(presence)].filter(Boolean).join(' · ')}</p>
      </div>
      {!isYou && (
        <Button size="icon" variant="ghost" className="shrink-0" aria-label={`Message ${name}`} onClick={() => onChat(person)}><MessageSquare className="h-4 w-4" /></Button>
      )}
      {canRemove(team, uid, person.uid) && (
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <Button size="icon" variant="ghost" className="-ml-2 shrink-0" disabled={busy} aria-label={`Actions for ${name}`}><MoreVertical className="h-4 w-4" /></Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end">
            {iAmOwner && (
              <>
                <DropdownMenuItem onSelect={changeAdmin}>
                  {role === 'admin' ? <ShieldOff className="mr-2 h-4 w-4" /> : <Shield className="mr-2 h-4 w-4" />}
                  {role === 'admin' ? 'Take the admin role' : 'Make admin'}
                </DropdownMenuItem>
                <DropdownMenuItem onSelect={() => setHandingOver(true)}><ArrowRightLeft className="mr-2 h-4 w-4" /> Make owner</DropdownMenuItem>
              </>
            )}
            <DropdownMenuItem className="text-destructive focus:text-destructive" onSelect={removePerson}><UserMinus className="mr-2 h-4 w-4" /> Remove from team</DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
      )}
      <PinDialog
        open={handingOver}
        onOpenChange={setHandingOver}
        title="Make owner"
        description={<><strong>{name}</strong> becomes the owner of this team, and you stay in it as an admin. Enter your Security PIN to confirm. You set it in Settings.</>}
        confirmLabel="Make owner"
        onConfirm={async (pin) => {
          await apiRequest(`/api/teams/${team.id}/transfer-ownership`, { method: 'POST', body: { newOwnerId: person.uid, pin } });
          toast.success(`${name} now owns the team. You are an admin.`);
          await refresh();
        }}
      />
    </li>
  );
};
