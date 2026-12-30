import { useEffect, useState } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { createUserWithEmailAndPassword, onAuthStateChanged, sendEmailVerification, updateProfile } from 'firebase/auth';
import { AuthLayout, AuthMessage } from '@/components/auth/AuthLayout';
import { SocialLogin } from '@/components/auth/SocialLogin';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { authMessage } from '@/lib/auth-messages';
import { auth } from '@/lib/firebase';
import { postLoginRedirect } from '@/lib/postLoginRedirect';
import { syncProfile } from '@/lib/profile-sync';
import { checkPwnedPassword } from '@/services/pwnedPasswordCheck';

const Signup = () => {
  const navigate = useNavigate();
  const { state } = useLocation();
  const [name, setName] = useState('');
  const [email, setEmail] = useState<string>(state?.email || '');
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Somebody who is logged in already does not need this page.
  useEffect(() => {
    const stop = onAuthStateChanged(auth, (user) => {
      stop();
      if (user) { void postLoginRedirect(navigate, user); }
    });
    return stop;
  }, [navigate]);

  const signUp = async (event: React.FormEvent) => {
    event.preventDefault();
    setBusy(true);
    setError(null);
    try {
      // Only the first 5 letters of a fingerprint of the password leave this browser.
      if ((await checkPwnedPassword(password)).isCompromised) {
        setError('This password is known from stolen password lists. Please choose another one.');
        return;
      }
      const { user } = await createUserWithEmailAndPassword(auth, email.trim(), password);
      // The account exists now. What fails below can be done again later.
      await Promise.allSettled([updateProfile(user, { displayName: name.trim() }), syncProfile(user, name.trim()), sendEmailVerification(user)]);
      await postLoginRedirect(navigate, user);
    } catch (reason) {
      setError(authMessage(reason));
    } finally {
      setBusy(false);
    }
  };

  return (
    <AuthLayout
      title="Create an account"
      description="Plan, write and talk with your team in one place."
      footer={<p>Already have an account? <Link to="/login" className="text-foreground hover:underline font-medium">Login</Link></p>}
    >
      <form onSubmit={signUp} className="space-y-4">
        <div className="space-y-2">
          <Label htmlFor="name">Your name</Label>
          <Input id="name" autoComplete="name" maxLength={80} value={name} onChange={(event) => setName(event.target.value)} required pattern=".*\S.*" />
        </div>
        <div className="space-y-2">
          <Label htmlFor="email">Email</Label>
          <Input id="email" type="email" autoComplete="email" placeholder="m@example.com" value={email} onChange={(event) => setEmail(event.target.value)} required />
        </div>
        <div className="space-y-2">
          <Label htmlFor="password">Password</Label>
          <Input id="password" type="password" autoComplete="new-password" minLength={8} aria-describedby="password-hint" value={password} onChange={(event) => setPassword(event.target.value)} required />
          <p id="password-hint" className="text-xs text-muted-foreground">At least 8 characters.</p>
        </div>
        <AuthMessage error={error} />
        <Button type="submit" className="w-full" disabled={busy}>{busy ? 'Creating account...' : 'Sign Up'}</Button>
        <p className="text-xs text-muted-foreground text-center">
          By signing up you agree to the <Link to="/terms" className="underline">Terms</Link> and the <Link to="/privacy-policy" className="underline">Privacy Policy</Link>.
        </p>
      </form>
      <SocialLogin disabled={busy} onBusy={setBusy} onError={setError} onDone={(user) => postLoginRedirect(navigate, user)} />
    </AuthLayout>
  );
};

export default Signup;
