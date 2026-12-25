import { useState } from 'react';
import { MessageSquare, Plus, Users } from 'lucide-react';
import { QuickChat } from '@/components/chat/QuickChat';
import { LoadFailed } from '@/components/LoadFailed';
import { CloseFriends } from '@/components/team/CloseFriends';
import { MemberRow } from '@/components/team/MemberRow';
import { CreateTeamDialog, JoinTeamDialog } from '@/components/team/TeamDialogs';
import { TeamManagement } from '@/components/team/TeamManagement';
import { TeamSettings } from '@/components/team/TeamSettings';
import { Button } from '@/components/ui/button';
import { TeamLogoDisplay } from '@/components/ui/TeamLogoDisplay';
import { useMe } from '@/hooks/useMe';
import { type Contact, type Team, useContacts, useRefreshTeams, useTeamPeople, useTeams } from '@/hooks/useTeams';
import { toPerson } from '@/lib/chat';
import { auth } from '@/lib/firebase';
import { cn } from '@/lib/utils';
import { ViewLoading } from '@/loading/ViewLoading';

interface PeopleViewProps {
  userStatuses: Record<string, any>;
  onChat: (person: any) => void;
  onMessages?: () => void;
  /** Without it, a chat always opens on its own page. */
  quickChat?: boolean;
  /** Made-up people for the front page. */
  sample?: { me: any; teams: Team[]; people: Contact[] };
}

/** Teams and the people in them, on a computer and on a phone. */
const PeopleView = ({ userStatuses, onChat, onMessages, quickChat, sample }: PeopleViewProps) => {
  const { data: account } = useMe();
  const me = sample?.me || account;
  const uid = sample ? sample.me.uid : auth.currentUser?.uid;
  const teamList = useTeams(!sample);
  const contacts = useContacts(!sample);
  const refresh = useRefreshTeams();
  const [chosenId, setChosenId] = useState<string | null>(null);
  const [dialog, setDialog] = useState<'create' | 'join' | null>(null);
  const [chatWith, setChatWith] = useState<Contact | null>(null);

  const teams = sample?.teams || teamList.data || [];
  const team = teams.find(({ id }) => id === chosenId) || teams[0];
  const teamPeople = useTeamPeople(sample ? undefined : team?.id);
  const members = sample?.people || teamPeople.data;
  const isOnline = (id: string) => userStatuses[id]?.status === 'online';

  const dialogs = (
    <>
      {dialog === 'create' && <CreateTeamDialog onClose={() => setDialog(null)} onCreated={({ id }) => setChosenId(id)} />}
      {dialog === 'join' && <JoinTeamDialog onClose={() => setDialog(null)} />}
    </>
  );
  const open = (kind: 'create' | 'join') => () => !sample && setDialog(kind);

  if (!sample && teamList.isPending) {return <ViewLoading />;}
  if (!sample && !teamList.data) {return <LoadFailed error={teamList.error} busy={teamList.isFetching} onRetry={teamList.refetch} />;}
  if (!team) {
    return (
      <div className="flex h-full flex-col items-center justify-center gap-4 p-6 text-center">
        <Users className="h-10 w-10 text-muted-foreground" />
        <div className="max-w-sm">
          <h2 className="text-lg font-semibold">You are not in a team yet</h2>
          <p className="mt-1 text-sm text-muted-foreground">Create one and invite people, or join with a code that somebody gave you.</p>
        </div>
        <div className="flex gap-2">
          <Button onClick={open('create')}>New team</Button>
          <Button variant="outline" onClick={open('join')}>Join a team</Button>
        </div>
        {dialogs}
      </div>
    );
  }

  return (
    <div className="flex h-full flex-col gap-6 overflow-y-auto p-4 lg:flex-row lg:gap-0 lg:overflow-hidden lg:p-0">
      <aside className="shrink-0 space-y-6 lg:w-64 lg:overflow-y-auto lg:border-r lg:border-border/20 lg:p-4">
        <section aria-label="Teams">
          <div className="flex gap-2 overflow-x-auto lg:flex-col lg:gap-1">
            {teams.map((item) => (
              <button
                key={item.id}
                type="button"
                aria-pressed={item.id === team.id}
                onClick={() => setChosenId(item.id)}
                className={cn('flex max-w-[14rem] shrink-0 items-center gap-2 rounded-lg p-2 text-left text-sm font-medium', item.id === team.id ? 'bg-secondary' : 'text-muted-foreground hover:bg-secondary/50')}
              >
                <TeamLogoDisplay logoId={item.logoId} teamName={item.name} className="h-8 w-8" />
                <span className="truncate">{item.name}</span>
              </button>
            ))}
          </div>
          <div className="mt-2 flex gap-2">
            <Button variant="outline" size="sm" className="lg:flex-1" onClick={open('create')}><Plus className="mr-1 h-4 w-4" /> New team</Button>
            <Button variant="outline" size="sm" className="lg:flex-1" onClick={open('join')}>Join</Button>
          </div>
        </section>
        <CloseFriends
          uid={uid}
          chosen={me && (me.closeFriends || [])}
          people={sample?.people || contacts}
          isOnline={isOnline}
          onOpen={(person) => (quickChat && window.matchMedia('(min-width: 1024px)').matches ? setChatWith(person) : onChat(person))}
        />
      </aside>

      <main className="min-w-0 space-y-8 lg:flex-1 lg:overflow-y-auto lg:p-8">
        <div className="flex items-center justify-between gap-4">
          <h1 className="min-w-0 break-words text-2xl font-bold">{team.name}</h1>
          {onMessages && <Button variant="outline" className="shrink-0" onClick={onMessages}><MessageSquare className="mr-2 h-4 w-4" /> Messages</Button>}
        </div>
        <section aria-label="Members" className="space-y-3">
          <h2 className="text-lg font-semibold">Members</h2>
          {members ? (
            <ul className="space-y-2">
              {members.map((person) => (
                <MemberRow key={person.uid} person={person} team={team} uid={uid} presence={userStatuses[person.uid] || (person as any)} onChat={onChat} />
              ))}
            </ul>
          ) : teamPeople.isPending ? (
            <ViewLoading />
          ) : (
            <LoadFailed error={teamPeople.error} busy={teamPeople.isFetching} onRetry={teamPeople.refetch} />
          )}
        </section>
        {!sample && <TeamManagement team={team} uid={uid} onMembersChanged={refresh} />}
      </main>

      <aside className="shrink-0 lg:flex lg:w-80 lg:flex-col lg:border-l lg:border-border/20">
        {chatWith ? (
          <QuickChat
            me={toPerson({ uid: uid || '', displayName: me?.displayName, photoURL: me?.photoURL })}
            person={toPerson(chatWith)}
            online={isOnline(chatWith.uid)}
            onClose={() => setChatWith(null)}
            onOpenFull={() => onChat(chatWith)}
          />
        ) : (
          <div className="lg:overflow-y-auto lg:p-6"><TeamSettings key={team.id} team={team} uid={uid} /></div>
        )}
      </aside>
      {dialogs}
    </div>
  );
};

export default PeopleView;
