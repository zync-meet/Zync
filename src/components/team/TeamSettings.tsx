import { type ChangeEvent, useRef, useState } from 'react';
import { Camera, Copy, LogOut, MailPlus, Pencil, Trash2 } from 'lucide-react';
import { toast } from 'sonner';
import ProfilePhotoCropper from '@/components/ProfilePhotoCropper';
import { Button } from '@/components/ui/button';
import { TeamLogoDisplay } from '@/components/ui/TeamLogoDisplay';
import { useConfirm } from '@/hooks/use-confirm';
import { type Team, useRefreshTeams } from '@/hooks/useTeams';
import { apiRequest } from '@/lib/api-request';
import { canManage, roleIn } from '@/lib/teams';
import { upload } from '@/lib/upload';
import { PinDialog } from './PinDialog';
import { InviteDialog, RenameTeamDialog } from './TeamDialogs';

/** The invite code, and what the owner and the admins can change. */
export const TeamSettings = ({ team, uid }: { team: Team; uid?: string }) => {
  const { confirm } = useConfirm();
  const refresh = useRefreshTeams();
  const fileRef = useRef<HTMLInputElement>(null);
  const [photo, setPhoto] = useState('');
  const [open, setOpen] = useState<'invite' | 'rename' | 'delete' | null>(null);
  const [busy, setBusy] = useState(false);
  const mayManage = canManage(team, uid);
  const close = () => setOpen(null);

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
  const choosePhoto = (event: ChangeEvent<HTMLInputElement>) => {
    const [file] = event.target.files || [];
    if (file) {setPhoto(URL.createObjectURL(file));}
    event.target.value = '';
  };
  const closePhoto = () => {
    URL.revokeObjectURL(photo);
    setPhoto('');
  };
  const savePhoto = (image: Blob) => {
    closePhoto();
    return run(() => upload(`/api/upload/team-photo/${team.id}`, image, 'team-photo.jpg'), 'Photo changed.');
  };
  const copyCode = () =>
    navigator.clipboard.writeText(team.inviteCode || '').then(
      () => toast.success('Invite code copied.'),
      () => toast.error('Copying did not work. Please select the code and copy it.')
    );
  const leave = async () => {
    const sure = await confirm({
      title: 'Leave team',
      description: `You will no longer see ${team.name}. To come back, you need the invite code and somebody has to let you in.`,
      checkboxLabel: 'Yes, I want to leave',
    });
    if (sure) {await run(() => apiRequest(`/api/teams/${team.id}/leave`, { method: 'POST' }), `You left ${team.name}.`);}
  };

  return (
    <section aria-label="Team settings" className="space-y-4">
      <TeamLogoDisplay logoId={team.logoId} teamName={team.name} className="mx-auto hidden h-24 w-24 text-2xl lg:flex" />
      {team.inviteCode && (
        <div>
          <h3 className="mb-1.5 text-sm font-medium text-muted-foreground">Invite code</h3>
          <div className="flex items-center justify-between rounded-lg border border-border/20 bg-card/50 py-1 pl-3 pr-1">
            <code className="font-mono text-lg font-bold tracking-widest">{team.inviteCode}</code>
            <Button variant="ghost" size="icon" aria-label="Copy invite code" onClick={copyCode}><Copy className="h-4 w-4" /></Button>
          </div>
        </div>
      )}
      <div className="flex flex-wrap gap-2 lg:flex-col">
        {mayManage && (
          <>
            <Button size="sm" onClick={() => setOpen('invite')}><MailPlus className="mr-2 h-4 w-4" /> Invite by email</Button>
            <Button size="sm" variant="outline" onClick={() => setOpen('rename')}><Pencil className="mr-2 h-4 w-4" /> Rename</Button>
            <Button size="sm" variant="outline" disabled={busy} onClick={() => fileRef.current?.click()}><Camera className="mr-2 h-4 w-4" /> Change photo</Button>
            <input ref={fileRef} type="file" accept="image/*" aria-label="Team photo" className="hidden" onChange={choosePhoto} />
          </>
        )}
        {roleIn(team, uid) === 'owner' ? (
          <Button size="sm" variant="ghost" className="text-destructive hover:text-destructive" onClick={() => setOpen('delete')}><Trash2 className="mr-2 h-4 w-4" /> Delete team</Button>
        ) : (
          <Button size="sm" variant="ghost" className="text-destructive hover:text-destructive" disabled={busy} onClick={leave}><LogOut className="mr-2 h-4 w-4" /> Leave team</Button>
        )}
      </div>
      {open === 'invite' && <InviteDialog team={team} onClose={close} />}
      {open === 'rename' && <RenameTeamDialog team={team} onClose={close} />}
      <PinDialog
        open={open === 'delete'}
        onOpenChange={(isOpen) => !isOpen && close()}
        title="Delete team"
        description={<><strong>{team.name}</strong> is deleted for everybody in it. This cannot be undone. Projects and chats stay. Enter your Security PIN to confirm. You set it in Settings.</>}
        confirmLabel="Delete team"
        destructive
        onConfirm={async (pin) => {
          await apiRequest(`/api/teams/${team.id}`, { method: 'DELETE', body: { pin } });
          toast.success(`${team.name} was deleted.`);
          await refresh();
        }}
      />
      <ProfilePhotoCropper open={!!photo} imageSrc={photo} title="Adjust photo" onClose={closePhoto} onCropComplete={savePhoto} />
    </section>
  );
};
