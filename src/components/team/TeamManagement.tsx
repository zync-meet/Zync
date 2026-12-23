import { useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { formatDistanceToNow } from 'date-fns';
import { Avatar, AvatarFallback, AvatarImage } from '@/components/ui/avatar';
import { Button } from '@/components/ui/button';
import { useToast } from '@/hooks/use-toast';
import { apiRequest } from '@/lib/api-request';
import { canManage, describeEvent, type TeamEvent } from '@/lib/teams';
import { getFullUrl, getUserInitials } from '@/lib/utils';

const SHOWN_AT_FIRST = 6;

interface TeamManagementProps {
  team: { id: string; ownerId?: string; admins?: string[]; members?: string[]; pendingMembers?: string[] };
  uid?: string;
  /** Called after somebody was let in. */
  onMembersChanged?: () => void;
}

/** Join requests and the latest activity. Shows nothing to ordinary members. */
export function TeamManagement({ team, uid, onMembersChanged }: TeamManagementProps) {
  const { toast } = useToast();
  const queryClient = useQueryClient();
  const [showAll, setShowAll] = useState(false);
  const [busy, setBusy] = useState(false);
  const enabled = canManage(team, uid);
  const details = useQuery({
    queryKey: ['teamDetails', team.id, (team.pendingMembers || []).join()],
    queryFn: () => apiRequest(`/api/teams/${team.id}/details`),
    enabled,
    staleTime: 0,
  });
  const activity = useQuery<TeamEvent[]>({
    // Changes to the team show up in the list at once.
    queryKey: ['teamActivity', team.id, JSON.stringify([team])],
    queryFn: () => apiRequest(`/api/teams/${team.id}/activity`),
    enabled,
    staleTime: 0,
    placeholderData: (previous) => previous,
  });
  if (!enabled) {return null;}

  const answer = async (person: { uid: string; displayName: string }, accept: boolean) => {
    setBusy(true);
    try {
      await apiRequest(`/api/teams/${team.id}/${accept ? 'accept' : 'reject'}-member`, { method: 'POST', body: { userId: person.uid } });
      toast({ description: accept ? `${person.displayName} is now in the team.` : `The request of ${person.displayName} was declined.` });
    } catch (error) {
      toast({ title: 'That did not work', description: (error as Error).message, variant: 'destructive' });
    } finally {
      setBusy(false);
      queryClient.invalidateQueries({ queryKey: ['teamDetails', team.id] });
      queryClient.invalidateQueries({ queryKey: ['teamActivity', team.id] });
      onMembersChanged?.();
    }
  };

  const pending = details.data?.pendingMemberDetails || [];
  const events = activity.data || [];
  return (
    <>
      {pending.length > 0 && (
        <section className="space-y-3" aria-label="Requests to join">
          <h3 className="text-lg font-semibold">Requests to join</h3>
          {pending.map((person: any) => (
            <div key={person.uid} className="flex flex-wrap items-center gap-3 rounded-xl border border-border/10 bg-card/50 p-3">
              <Avatar className="h-10 w-10">
                <AvatarImage src={getFullUrl(person.photoURL) || undefined} referrerPolicy="no-referrer" />
                <AvatarFallback>{getUserInitials(person)}</AvatarFallback>
              </Avatar>
              <div className="min-w-0 flex-1">
                <p className="truncate font-medium">{person.displayName}</p>
                <p className="truncate text-xs text-muted-foreground">{person.email}</p>
              </div>
              <Button size="sm" disabled={busy} onClick={() => answer(person, true)}>Accept</Button>
              <Button size="sm" variant="outline" disabled={busy} onClick={() => answer(person, false)}>Decline</Button>
            </div>
          ))}
        </section>
      )}
      <section className="space-y-3" aria-label="Team activity">
        <h3 className="text-lg font-semibold">Team activity</h3>
        {activity.isError ? (
          <button type="button" className="text-sm underline" onClick={() => activity.refetch()}>Could not load this. Try again</button>
        ) : events.length === 0 ? (
          <p className="text-sm text-muted-foreground">
            {activity.isLoading ? 'Loading…' : 'Nothing yet. New members, roles and changes to the team show up here.'}
          </p>
        ) : (
          <ul className="divide-y divide-border/10 rounded-xl border border-border/10 bg-card/50">
            {(showAll ? events : events.slice(0, SHOWN_AT_FIRST)).map((event) => (
              <li key={event.id} className="flex items-baseline justify-between gap-4 px-4 py-2.5 text-sm">
                <span className="min-w-0 break-words">{describeEvent(event, uid)}</span>
                <time dateTime={event.createdAt} className="shrink-0 text-xs text-muted-foreground">
                  {formatDistanceToNow(new Date(event.createdAt), { addSuffix: true })}
                </time>
              </li>
            ))}
          </ul>
        )}
        {events.length > SHOWN_AT_FIRST && (
          <Button variant="ghost" size="sm" onClick={() => setShowAll(!showAll)}>
            {showAll ? 'Show less' : `Show all ${events.length}`}
          </Button>
        )}
      </section>
    </>
  );
}
