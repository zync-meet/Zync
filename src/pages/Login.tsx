import { useEffect, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import {
  onAuthStateChanged,
  sendPasswordResetEmail,
  signInWithCustomToken,
  signInWithEmailAndPassword,
  type User,
} from 'firebase/auth';
import { ArrowRight, LogOut, RefreshCw } from 'lucide-react';
import { AuthLayout, AuthMessage } from '@/components/auth/AuthLayout';
import { linkWaitingLogin, SocialLogin } from '@/components/auth/SocialLogin';
import { Avatar, AvatarFallback, AvatarImage } from '@/components/ui/avatar';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { authMessage } from '@/lib/auth-messages';
import { signOutAndClearState } from '@/lib/auth-signout';
import { auth } from '@/lib/firebase';
import { postLoginRedirect } from '@/lib/postLoginRedirect';
import { getFullUrl, getUserInitials } from '@/lib/utils';

const Login = () => {
  const navigate = useNavigate();
  const [params, setParams] = useSearchParams();
  const [resetting, setResetting] = useState(false);
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [info, setInfo] = useState<string | null>(null);
  /** Somebody who was logged in already when the page opened. */
  const [known, setKnown] = useState<User | null>(null);

  useEffect(() => {
    const stop = onAuthStateChanged(auth, (user) => {
      setKnown(user);
      stop();
    });
    return stop;
  }, []);

  // LinkedIn comes back with a login or with a reason in the address.
  useEffect(() => {
    const customToken = params.get('customToken');
    const problem = params.get('error');
    if (!customToken && !problem) { return; }
    setParams({}, { replace: true });
    if (!customToken) {
      setError(problem);
      return;
    }
    setBusy(true);
    signInWithCustomToken(auth, customToken)
      .then(({ user }) => postLoginRedirect(navigate, user))
      .catch((reason) => setError(authMessage(reason)))
      .finally(() => setBusy(false));
  }, [params, setParams, navigate]);

  const run = async (action: () => Promise<void>) => {
    setBusy(true);
    setError(null);
    setInfo(null);
    try {
      await action();
    } catch (reason) {
      setError(authMessage(reason));
    } finally {
      setBusy(false);
    }
  };

  const logIn = (event: React.FormEvent) => {
    event.preventDefault();
    void run(async () => {
      const { user } = await signInWithEmailAndPassword(auth, email.trim(), password);
      await linkWaitingLogin(user);
      await postLoginRedirect(navigate, user);
    });
  };

  const sendReset = (event: React.FormEvent) => {
    event.preventDefault();
    void run(async () => {
      try {
        await sendPasswordResetEmail(auth, email.trim());
      } catch (reason) {
        if ((reason as { code?: string }).code !== 'auth/user-not-found') { throw reason; }
      }
      setInfo(`If ${email.trim()} has an account, a link to choose a new password is on its way. Look in the spam folder too.`);
    });
  };

  const show = (reset: boolean) => {
    setResetting(reset);
    setError(null);
    setInfo(null);
  };

  if (known) {
    return (
      <AuthLayout title="Welcome back" description={<>You are logged in as <strong className="text-foreground">{known.email}</strong></>}>
        <Avatar className="h-20 w-20 mx-auto">
          <AvatarImage src={getFullUrl(known.photoURL)} alt="" referrerPolicy="no-referrer" />
          <AvatarFallback className="text-xl">{getUserInitials(known)}</AvatarFallback>
        </Avatar>
        <Button className="w-full" disabled={busy} onClick={() => run(() => postLoginRedirect(navigate, known))}>
          {busy ? <RefreshCw className="h-4 w-4 animate-spin" /> : <>Continue <ArrowRight className="ml-2 h-4 w-4" /></>}
        </Button>
        <Button variant="outline" className="w-full" disabled={busy} onClick={() => run(async () => { await signOutAndClearState(auth); setKnown(null); })}>
          <LogOut className="mr-2 h-4 w-4" />Use another account
        </Button>
        <AuthMessage error={error} />
      </AuthLayout>
    );
  }

  const emailField = (
    <div className="space-y-2">
      <Label htmlFor="email">Email</Label>
      <Input id="email" type="email" autoComplete="email" placeholder="m@example.com" value={email} onChange={(event) => setEmail(event.target.value)} required />
    </div>
  );

  if (resetting) {
    return (
      <AuthLayout
        title="Reset your password"
        description="We send you a link to choose a new one."
        footer={<button type="button" className="text-foreground hover:underline" onClick={() => show(false)}>Back to login</button>}
      >
        <form onSubmit={sendReset} className="space-y-4">
          {emailField}
          <AuthMessage error={error} info={info} />
          <Button type="submit" className="w-full" disabled={busy}>{busy ? 'Sending...' : 'Send the link'}</Button>
        </form>
      </AuthLayout>
    );
  }

  return (
    <AuthLayout
      title="Welcome back"
      description="Sign in to your account to continue"
      footer={<p>Don't have an account? <Link to="/signup" className="text-foreground hover:underline font-medium">Create account</Link></p>}
    >
      <form onSubmit={logIn} className="space-y-4">
        {emailField}
        <div className="space-y-2">
          <div className="flex items-center justify-between">
            <Label htmlFor="password">Password</Label>
            <button type="button" className="text-xs text-muted-foreground hover:text-foreground hover:underline" onClick={() => show(true)}>Forgot password?</button>
          </div>
          <Input id="password" type="password" autoComplete="current-password" value={password} onChange={(event) => setPassword(event.target.value)} required />
        </div>
        <AuthMessage error={error} />
        <Button type="submit" className="w-full" disabled={busy}>{busy ? 'Logging in...' : 'Login'}</Button>
      </form>
      <SocialLogin disabled={busy} onBusy={setBusy} onError={setError} onDone={(user) => postLoginRedirect(navigate, user)} />
    </AuthLayout>
  );
};

export default Login;
