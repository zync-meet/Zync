import { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import { fetchRepoAccess, giveRepoAccess, removeMember, type Project } from '@/api/projects';
import { fetchAssignees, type Assignee } from '@/api/tasks';
import { PersonAvatar } from '@/components/chat/PersonAvatar';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { useConfirm } from '@/hooks/use-confirm';
import { directChatId } from '@/lib/chat';
import { auth } from '@/lib/firebase';
import { QUEUED, sendLater } from '@/lib/outbox';

const ACCESS = { yes: 'Can open the repository', invited: 'GitHub invitation sent', 'no-github': 'Has not connected GitHub' };

const invite = (project: Project, uid: string) => {
  const chatId = directChatId(auth.currentUser!.uid, uid);
  return sendLater({
    kind: 'message',
    scope: chatId,
    method: 'POST',
    path: `/api/chat/${chatId}/messages`,
    label: `Invitation to ${project.name}`,
    body: { clientId: crypto.randomUUID(), type: 'project-invite', projectId: project.id, text: `Join my project "${project.name}"` },
  });
};

/** Who is in the project. The owner invites and removes people; a member can leave. */
export const ProjectPeople = ({ project, open, onOpenChange, onChanged }: {
  project: Project; open: boolean; onOpenChange: (open: boolean) => void; onChanged: () => unknown;
}) => {
  const me = auth.currentUser?.uid;
  const isOwner = project.ownerUid === me;
  const navigate = useNavigate();
  const { confirm } = useConfirm();
  const queryClient = useQueryClient();
  const key = ['project-people', project.id];
  const { data: people, error } = useQuery({
    queryKey: [...key, project.team], queryFn: () => fetchAssignees(project.id), enabled: open, refetchOnMount: 'always', retry: false,
  });
  const { data: access, error: accessError } = useQuery({
    queryKey: [...key, 'repo', project.team], queryFn: () => fetchRepoAccess(project.id), enabled: open && isOwner && !!project.githubRepoName && !!project.team?.length, retry: false,
  });
  const [invited, setInvited] = useState<string[]>([]);
  const [busy, setBusy] = useState('');

  const run = async (uid: string, action: () => Promise<unknown>) => {
    setBusy(uid);
    try {
      await action();
    } catch (problem) {
      toast.error((problem as Error).message);
    } finally {
      setBusy('');
    }
  };
  const sendInvitation = (person: Assignee) =>
    run(person.uid, async () => {
      const result = await invite(project, person.uid);
      setInvited((current) => [...current, person.uid]);
      toast.success(result === QUEUED ? 'You are offline. The invitation is sent when you are back.' : `${person.displayName} got an invitation in the chat`);
    });
  const remove = async (person: Assignee) => {
    const leaving = person.uid === me;
    const sure = await confirm({
      title: leaving ? 'Leave this project?' : `Remove ${person.displayName}?`,
      description: `${leaving ? 'You lose' : 'They lose'} access to the project, its tasks and its chat. Open tasks stay, without a person.`,
      checkboxLabel: leaving ? 'Yes, I want to leave' : 'Yes, remove this person',
    });
    if (!sure) {return;}
    await run(person.uid, async () => {
      await removeMember(project.id, person.uid);
      if (leaving) {
        onOpenChange(false);
        navigate('/dashboard/workspace');
      }
      await Promise.all([onChanged(), queryClient.invalidateQueries({ queryKey: key })]);
    });
  };
  const openRepo = (person: Assignee) =>
    run(person.uid, async () => {
      await giveRepoAccess(project.id, person.uid);
      toast.success(`GitHub sent ${person.displayName} an invitation to the repository`);
      await queryClient.invalidateQueries({ queryKey: key });
    });

  const row = (person: Assignee, detail: string | undefined, buttons: React.ReactNode) => (
    <li key={person.uid} className="flex items-center gap-3 py-2">
      <PersonAvatar name={person.displayName} photoURL={person.photoURL} className="h-9 w-9" />
      <span className="min-w-0 flex-1">
        <span className="block truncate text-sm font-medium">{person.displayName}{person.uid === me && ' (you)'}</span>
        {detail && <span className="block text-xs text-muted-foreground">{detail}</span>}
      </span>
      {buttons}
    </li>
  );
  const members = people?.filter((person) => person.inProject) || [];
  const others = people?.filter((person) => !person.inProject) || [];

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[90dvh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>People in {project.name}</DialogTitle>
          <DialogDescription>Everyone here sees the tasks, the plan and the chat of the project.</DialogDescription>
        </DialogHeader>
        {!people ? (
          <p role={error ? 'alert' : 'status'} className="py-6 text-center text-sm text-muted-foreground">{error ? error.message : 'Loading...'}</p>
        ) : (
          <>
            <ul aria-label="In the project" className="divide-y divide-border/20">
              {members.map((person) => {
                const owns = person.uid === project.ownerUid;
                const repo = access?.[person.uid];
                return row(
                  person,
                  owns ? 'Owner' : repo && repo !== 'no' ? ACCESS[repo] : undefined,
                  <>
                    {repo === 'no' && <Button size="sm" variant="outline" disabled={!!busy} onClick={() => openRepo(person)}>Give repository access</Button>}
                    {!owns && (isOwner || person.uid === me) && (
                      <Button size="sm" variant="ghost" className="text-destructive hover:text-destructive" disabled={!!busy} onClick={() => remove(person)}>
                        {person.uid === me ? 'Leave' : 'Remove'}
                      </Button>
                    )}
                  </>
                );
              })}
            </ul>
            {accessError && <p className="text-xs text-muted-foreground">{accessError.message}</p>}
            {isOwner && (
              <section>
                <h3 className="text-sm font-semibold">Invite</h3>
                {others.length ? (
                  <ul aria-label="People to invite" className="divide-y divide-border/20">
                    {others.map((person) => row(
                      person,
                      undefined,
                      <Button size="sm" variant="outline" disabled={!!busy || invited.includes(person.uid)} onClick={() => sendInvitation(person)}>
                        {invited.includes(person.uid) ? 'Invited' : 'Invite'}
                      </Button>
                    ))}
                  </ul>
                ) : (
                  <p className="mt-1 text-sm text-muted-foreground">
                    Everyone you know is already here. <Link to="/dashboard/people" className="underline">Add somebody to your team</Link> first.
                  </p>
                )}
              </section>
            )}
          </>
        )}
      </DialogContent>
    </Dialog>
  );
};
