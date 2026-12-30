import { useCallback } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { cachedRequest } from '@/lib/cached-request';
import { auth } from '@/lib/firebase';

export interface Team {
  id: string;
  name: string;
  ownerId: string;
  members: string[];
  admins?: string[];
  pendingMembers?: string[];
  inviteCode?: string;
  logoId?: string | null;
}

export interface Contact {
  uid: string;
  email?: string;
  displayName?: string;
  photoURL?: string;
}

/** The teams of this person. */
export const useTeams = (enabled = true) => {
  const uid = auth.currentUser?.uid;
  return useQuery<Team[]>({
    queryKey: ['teams', uid],
    queryFn: () => cachedRequest('teams', '/api/teams/mine'),
    enabled: enabled && !!uid,
    refetchOnMount: 'always',
  });
};

/** Everyone in one team. */
export const useTeamPeople = (teamId?: string) =>
  useQuery<Contact[]>({
    queryKey: ['team-people', teamId],
    queryFn: () => cachedRequest(`team:${teamId}`, `/api/users?teamId=${teamId}`),
    enabled: !!teamId,
    refetchOnMount: 'always',
  });

const NOBODY: any[] = [];

/** Everyone this person knows from a team or a project, and themselves. */
export const useContacts = (enabled = true) => {
  const uid = auth.currentUser?.uid;
  const { data } = useQuery<any[]>({
    queryKey: ['contacts', uid],
    queryFn: () => cachedRequest('contacts', '/api/users'),
    enabled: enabled && !!uid,
    refetchOnMount: 'always',
    refetchOnWindowFocus: 'always',
  });
  return data || NOBODY;
};

/** Loads everything about teams again. */
export const useRefreshTeams = () => {
  const queryClient = useQueryClient();
  return useCallback(
    () => Promise.all(['teams', 'team-people', 'contacts', 'teamDetails', 'teamActivity', 'me'].map((key) => queryClient.invalidateQueries({ queryKey: [key] }))),
    [queryClient]
  );
};
