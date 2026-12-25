import {
  type AuthError,
  GithubAuthProvider,
  GoogleAuthProvider,
  linkWithCredential,
  signInWithPopup,
  type User,
} from 'firebase/auth';
import { Button } from '@/components/ui/button';
import { Github } from '@/components/ui/GithubIcon';
import { auth } from '@/lib/firebase';
import { authMessage } from '@/lib/auth-messages';
import { API_BASE_URL } from '@/lib/utils';

const GOOGLE_PATH =
  'M488 261.8C488 403.3 391.1 504 248 504 110.8 504 0 393.2 0 256S110.8 8 248 8c66.8 0 123 24.5 166.3 64.9l-67.5 64.9C258.5 52.6 94.3 116.6 94.3 256c0 86.5 69.1 156.6 153.7 156.6 98.2 0 135-70.4 140.8-106.9H248v-85.3h236.1c2.3 12.7 3.9 24.9 3.9 41.4z';
const LINKEDIN_PATH =
  'M19 0h-14c-2.761 0-5 2.239-5 5v14c0 2.761 2.239 5 5 5h14c2.762 0 5-2.239 5-5v-14c0-2.761-2.238-5-5-5zm-11 19h-3v-11h3v11zm-1.5-12.268c-.966 0-1.75-.79-1.75-1.764s.784-1.764 1.75-1.764 1.75.79 1.75 1.764-.783 1.764-1.75 1.764zm13.5 12.268h-3v-5.604c0-3.368-4-3.113-4 0v5.604h-3v-11h3v1.765c1.396-2.586 7-2.777 7 2.476v6.759z';

const githubProvider = () => {
  const provider = new GithubAuthProvider();
  provider.addScope('repo');
  provider.addScope('read:user');
  provider.setCustomParameters({ prompt: 'consent' });
  return provider;
};
const googleProvider = () => {
  const provider = new GoogleAuthProvider();
  provider.setCustomParameters({ prompt: 'select_account' });
  return provider;
};

/** Gives the server the GitHub access, so it can show repositories. It asks GitHub itself who this is. */
const saveGithubAccess = async (user: User, accessToken: string) => {
  try {
    await fetch(`${API_BASE_URL}/api/github/connect`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${await user.getIdToken()}` },
      body: JSON.stringify({ accessToken }),
    });
  } catch (error) {
    // They are logged in all the same, and can connect GitHub in Settings.
    console.warn('Could not save the GitHub access:', error);
  }
};

type Name = 'Google' | 'GitHub';
/** A login that Firebase refused because the address already has an account. It is added after the next login. */
let waiting: { credential: ReturnType<typeof GoogleAuthProvider.credentialFromError>; name: Name; email?: string } | null = null;

/** Joins a refused login to the account, once its owner has logged in the way they used before. */
export const linkWaitingLogin = async (user: User) => {
  if (!waiting?.credential || waiting.email !== user.email) { return; }
  const { credential } = waiting;
  waiting = null;
  await linkWithCredential(user, credential).catch((error) => console.warn('Could not join the two logins:', error));
};

interface SocialLoginProps {
  disabled: boolean;
  onBusy: (busy: boolean) => void;
  onError: (message: string | null) => void;
  onDone: (user: User) => void | Promise<void>;
}

export const SocialLogin = ({ disabled, onBusy, onError, onDone }: SocialLoginProps) => {
  const logIn = async (name: Name) => {
    const kind = name === 'GitHub' ? GithubAuthProvider : GoogleAuthProvider;
    onBusy(true);
    onError(null);
    try {
      const result = await signInWithPopup(auth, name === 'GitHub' ? githubProvider() : googleProvider());
      await linkWaitingLogin(result.user);
      const accessToken = name === 'GitHub' && kind.credentialFromResult(result)?.accessToken;
      if (accessToken) { await saveGithubAccess(result.user, accessToken); }
      await onDone(result.user);
    } catch (error) {
      if ((error as AuthError).code === 'auth/account-exists-with-different-credential') {
        waiting = { credential: kind.credentialFromError(error as AuthError), name, email: (error as AuthError).customData?.email };
        onError(`You already have an account with this email address. Log in the way you did before. After that, ${name} works too.`);
      } else {
        onError(authMessage(error));
      }
    } finally {
      onBusy(false);
    }
  };

  return (
    <>
      <div className="relative">
        <div className="absolute inset-0 flex items-center"><span className="w-full border-t" /></div>
        <p className="relative flex justify-center text-xs uppercase"><span className="bg-background px-2 text-muted-foreground">Or continue with</span></p>
      </div>
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
        <Button type="button" variant="outline" disabled={disabled} onClick={() => logIn('GitHub')}>
          <Github className="mr-2 h-4 w-4" />GitHub
        </Button>
        <Button type="button" variant="outline" disabled={disabled} onClick={() => logIn('Google')}>
          <svg className="mr-2 h-4 w-4" aria-hidden="true" viewBox="0 0 488 512"><path fill="currentColor" d={GOOGLE_PATH} /></svg>Google
        </Button>
        <Button type="button" variant="outline" disabled={disabled} onClick={() => { onBusy(true); window.location.href = `${API_BASE_URL}/api/linkedin/auth`; }}>
          <svg className="mr-2 h-4 w-4" aria-hidden="true" viewBox="0 0 24 24"><path fill="currentColor" d={LINKEDIN_PATH} /></svg>LinkedIn
        </Button>
      </div>
    </>
  );
};
