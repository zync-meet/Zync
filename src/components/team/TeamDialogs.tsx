import { type FormEvent, type ReactNode, useState } from 'react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import { type Team, useRefreshTeams } from '@/hooks/useTeams';
import { apiRequest } from '@/lib/api-request';

/** A small form. It stays open, with what was typed, when `onSubmit` fails. */
const FormDialog = ({ title, description, submit, disabled, onSubmit, onClose, children }: {
  title: string; description: string; submit: string; disabled: boolean; onSubmit: () => Promise<unknown>; onClose: () => void; children: ReactNode;
}) => {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const send = async (event: FormEvent) => {
    event.preventDefault();
    setBusy(true);
    setError('');
    try {
      await onSubmit();
      onClose();
    } catch (failure) {
      setError((failure as Error).message);
      setBusy(false);
    }
  };
  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent>
        <form onSubmit={send} className="space-y-4">
          <DialogHeader>
            <DialogTitle>{title}</DialogTitle>
            <DialogDescription>{description}</DialogDescription>
          </DialogHeader>
          {children}
          {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
          <DialogFooter>
            <Button type="submit" disabled={busy || disabled}>{busy ? 'Please wait...' : submit}</Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
};

export const CreateTeamDialog = ({ onClose, onCreated }: { onClose: () => void; onCreated: (team: Team) => void }) => {
  const refresh = useRefreshTeams();
  const [name, setName] = useState('');
  const [emails, setEmails] = useState('');
  const create = async () => {
    const initialInvites = emails.split(/[\s,;]+/).filter(Boolean);
    const team = await apiRequest<Team & { failedInvites?: string[] }>('/api/teams/create', { method: 'POST', body: { name, initialInvites } });
    if (team.failedInvites?.length) {
      toast.error(`Not emailed: ${team.failedInvites.join(', ')}. Send them the invite code instead.`);
    }
    await refresh();
    onCreated(team);
  };
  return (
    <FormDialog title="New team" description="People in a team can share projects, notes and meetings." submit="Create team" disabled={!name.trim()} onSubmit={create} onClose={onClose}>
      <div className="space-y-1.5">
        <Label htmlFor="team-name">Name</Label>
        <Input id="team-name" value={name} maxLength={80} autoFocus onChange={(event) => setName(event.target.value)} />
      </div>
      <div className="space-y-1.5">
        <Label htmlFor="team-emails">Invite by email (optional)</Label>
        <Textarea id="team-emails" rows={2} placeholder="One or more email addresses" value={emails} onChange={(event) => setEmails(event.target.value)} />
      </div>
    </FormDialog>
  );
};

export const JoinTeamDialog = ({ onClose }: { onClose: () => void }) => {
  const [inviteCode, setInviteCode] = useState('');
  const join = async () => {
    const { name } = await apiRequest('/api/teams/join', { method: 'POST', body: { inviteCode } });
    toast.success(`Request sent. You are in ${name} as soon as the owner or an admin accepts.`);
  };
  return (
    <FormDialog title="Join a team" description="Ask somebody in the team for the invite code. They find it on their People page." submit="Ask to join" disabled={inviteCode.length !== 6} onSubmit={join} onClose={onClose}>
      <Input
        aria-label="Invite code"
        inputMode="numeric"
        autoComplete="off"
        autoFocus
        placeholder="6 digits"
        value={inviteCode}
        onChange={(event) => setInviteCode(event.target.value.replace(/\D/g, '').slice(0, 6))}
        className="h-12 text-center font-mono text-lg tracking-widest"
      />
    </FormDialog>
  );
};

export const InviteDialog = ({ team, onClose }: { team: Team; onClose: () => void }) => {
  const [email, setEmail] = useState('');
  const invite = async () => {
    await apiRequest('/api/teams/invite', { method: 'POST', body: { email: email.trim(), teamId: team.id } });
    toast.success(`Invitation sent to ${email.trim()}.`);
  };
  return (
    <FormDialog title={`Invite to ${team.name}`} description="They get an email with the invite code." submit="Send invitation" disabled={!email.trim()} onSubmit={invite} onClose={onClose}>
      <Input type="email" aria-label="Email" autoFocus value={email} onChange={(event) => setEmail(event.target.value)} />
    </FormDialog>
  );
};

export const RenameTeamDialog = ({ team, onClose }: { team: Team; onClose: () => void }) => {
  const refresh = useRefreshTeams();
  const [name, setName] = useState(team.name);
  const rename = async () => {
    await apiRequest(`/api/teams/${team.id}/name`, { method: 'PATCH', body: { name } });
    await refresh();
  };
  return (
    <FormDialog title="Rename team" description="Everybody in the team sees the new name." submit="Save" disabled={!name.trim()} onSubmit={rename} onClose={onClose}>
      <Input aria-label="Name" value={name} maxLength={80} autoFocus onChange={(event) => setName(event.target.value)} />
    </FormDialog>
  );
};
