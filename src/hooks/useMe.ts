import { useEffect, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { onAuthStateChanged, type User } from 'firebase/auth';
import { ApiError } from '@/lib/api-request';
import { cachedRequest } from '@/lib/cached-request';
import { auth } from '@/lib/firebase';

export interface Team {
  id: string;
  name: string;
  ownerId: string;
  members: string[];
  inviteCode?: string;
  [key: string]: any;
}

export interface UserData {
  id: string;
  uid: string;
  email: string;
  displayName?: string;
  photoURL?: string;
  teamId?: Team | string | null;
  teamMemberships?: string[];
  closeFriends?: string[];
  timezone?: string | null;
  country?: string | null;
  countryCode?: string | null;
  city?: string | null;
  [key: string]: any;
}

/** The account as the server has it, or null when the server does not know the person yet. */
const fetchMe = async () => {
  try {
    return await cachedRequest<UserData>('me', '/api/users/me');
  } catch (error) {
    if (error instanceof ApiError && error.status === 404) {return null;}
    throw error;
  }
};

/** The account of the signed-in person. Without internet it is the copy of the last time. */
export const useMe = () => {
  const [user, setUser] = useState<User | null>(auth.currentUser);
  useEffect(() => onAuthStateChanged(auth, setUser), []);
  return useQuery<UserData | null>({
    queryKey: ['me', user?.uid],
    queryFn: fetchMe,
    enabled: !!user,
    staleTime: Number.POSITIVE_INFINITY,
    retryDelay: (attempt) => Math.min(1000 * 2 ** attempt, 8000),
  });
};
