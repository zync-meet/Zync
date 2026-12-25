import { useEffect } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { onAuthStateChanged } from 'firebase/auth';
import { detectLocation } from '@/api/geo';
import { auth } from '@/lib/firebase';
import { syncProfile } from '@/lib/profile-sync';

/** Tells the server about the person who is logged in, at every start of the app. */
export const useUserSync = () => {
  const queryClient = useQueryClient();

  useEffect(() => onAuthStateChanged(auth, async (user) => {
    if (!user) { return; }
    try {
      await syncProfile(user);
      detectLocation().catch(() => undefined);
      await queryClient.invalidateQueries({ queryKey: ['me', user.uid] });
    } catch (error) {
      // The next start tries again; the pages say themselves when the server is away.
      console.warn(error);
    }
  }), [queryClient]);
};
