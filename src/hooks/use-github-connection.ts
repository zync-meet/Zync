import { useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { type AuthError, GithubAuthProvider, linkWithPopup, reauthenticateWithPopup, type User } from 'firebase/auth';
import { toast } from 'sonner';
import { useConfirm } from '@/hooks/use-confirm';
import { useMe } from '@/hooks/useMe';
import { apiRequest } from '@/lib/api-request';
import { authMessage } from '@/lib/auth-messages';
import { auth } from '@/lib/firebase';

/** Asks GitHub for access, also when this GitHub account was joined to a Zync login before. */
const askGitHub = async (user: User) => {
  const provider = new GithubAuthProvider();
  provider.addScope('repo');
  provider.addScope('read:user');
  try {
    const joined = user.providerData.some(({ providerId }) => providerId === provider.providerId);
    const result = joined ? await reauthenticateWithPopup(user, provider) : await linkWithPopup(user, provider);
    return GithubAuthProvider.credentialFromResult(result)?.accessToken;
  } catch (error) {
    // Somebody can use the same GitHub account for two Zync accounts.
    if ((error as AuthError).code === 'auth/credential-already-in-use') {
      return GithubAuthProvider.credentialFromError(error as AuthError)?.accessToken;
    }
    throw error;
  }
};

export const useGitHubConnection = () => {
  const { data: me } = useMe();
  const { confirm } = useConfirm();
  const queryClient = useQueryClient();
  const [busy, setBusy] = useState(false);

  const run = async (action: () => Promise<string | undefined>) => {
    setBusy(true);
    try {
      const done = await action();
      await Promise.all([queryClient.invalidateQueries({ queryKey: ['me'] }), queryClient.invalidateQueries({ queryKey: ['github'] })]);
      if (done) { toast.success(done); }
    } catch (error) {
      const message = (error as AuthError).code ? authMessage(error) : (error as Error).message;
      if (message) { toast.error(message); }
    } finally {
      setBusy(false);
    }
  };

  const connect = () =>
    run(async () => {
      if (!auth.currentUser) { return; }
      const accessToken = await askGitHub(auth.currentUser);
      if (!accessToken) { throw new Error('GitHub gave no access. Please try again.'); }
      const { username } = await apiRequest('/api/github/connect', { method: 'POST', body: { accessToken } });
      return `GitHub is connected as ${username}`;
    });

  const disconnect = async () => {
    const confirmed = await confirm({
      title: 'Disconnect GitHub',
      description: 'Your projects stay, but Zync no longer sees your repositories.',
    });
    if (!confirmed) { return; }
    await run(async () => {
      await apiRequest('/api/github/disconnect', { method: 'DELETE' });
      return 'GitHub is disconnected';
    });
  };

  return {
    connected: Boolean(me?.githubIntegration?.connected),
    username: me?.githubIntegration?.username as string | undefined,
    busy,
    connect,
    disconnect,
  };
};
