import { useEffect, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { onAuthStateChanged } from 'firebase/auth';
import { apiRequest } from '@/lib/api-request';
import { cachedRequest } from '@/lib/cached-request';
import { auth } from '@/lib/firebase';
import { toDay } from '@/lib/tasks';

export interface ActivityPerson {
  uid: string;
  name: string;
  photoURL?: string | null;
  /** Seconds of use on each day that had any. */
  days: Record<string, number>;
}

export interface ActivityEvent {
  id: string;
  uid: string;
  title: string;
  project?: string | null;
  actorName?: string | null;
  at: string;
}

export interface ActivityData {
  people: ActivityPerson[];
  events: ActivityEvent[];
}

const MINUTE_MS = 60 * 1000;
const IDLE_AFTER_MS = 5 * MINUTE_MS;
const SIGNS_OF_LIFE = ['pointerdown', 'pointermove', 'keydown', 'scroll'];
const todayKey = (uid?: string) => ['active-today', uid, toDay(new Date())];

/** The last 30 days of this person, and of the teams they look after. */
export const useActivity = (uid?: string) =>
  useQuery<ActivityData>({
    queryKey: ['activity', uid],
    queryFn: () => cachedRequest('activity', `/api/sessions?today=${toDay(new Date())}`),
    enabled: !!uid,
    refetchInterval: MINUTE_MS,
    refetchOnMount: 'always',
  });

/** Seconds of use today, as last counted. */
export const useActiveToday = (uid?: string) =>
  useQuery<{ seconds: number }>({ queryKey: todayKey(uid), enabled: false }).data?.seconds;

/** Counts a minute whenever this person did something in the last five. */
export const useActivityTracker = () => {
  const queryClient = useQueryClient();
  const [uid, setUid] = useState(auth.currentUser?.uid);
  useEffect(() => onAuthStateChanged(auth, (user) => setUid(user?.uid)), []);
  useEffect(() => {
    if (!uid) {return;}
    let lastSign = Date.now();
    const notice = () => {
      lastSign = Date.now();
    };
    const count = async () => {
      if (Date.now() - lastSign > IDLE_AFTER_MS) {return;}
      try {
        queryClient.setQueryData(todayKey(uid), await apiRequest('/api/sessions/active', { method: 'POST', body: { day: toDay(new Date()) } }));
      } catch {
        // Without internet these minutes are not counted. Nobody has to do anything about it.
      }
    };
    SIGNS_OF_LIFE.forEach((sign) => window.addEventListener(sign, notice, { passive: true, capture: true }));
    count();
    const timer = setInterval(count, MINUTE_MS);
    return () => {
      clearInterval(timer);
      SIGNS_OF_LIFE.forEach((sign) => window.removeEventListener(sign, notice, { capture: true }));
    };
  }, [uid, queryClient]);
};
