import { useEffect, useState } from 'react';
import { onAuthStateChanged, sendEmailVerification, type User } from 'firebase/auth';
import { MailWarning } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { authMessage } from '@/lib/auth-messages';
import { auth } from '@/lib/firebase';
import { syncProfile } from '@/lib/profile-sync';

/** Asks people who signed up with a password to confirm that the email address is theirs. */
export const ConfirmEmailBar = () => {
  const [user, setUser] = useState<User | null>(null);
  const [message, setMessage] = useState('');
  const [busy, setBusy] = useState(false);

  useEffect(() => onAuthStateChanged(auth, (current) => setUser(current && !current.emailVerified ? current : null)), []);

  // They confirm it in another tab or on another device, and come back.
  useEffect(() => {
    if (!user) { return; }
    const check = async () => {
      if (document.visibilityState !== 'visible') { return; }
      try {
        await user.reload();
        if (!user.emailVerified) { return; }
        await user.getIdToken(true);
        await syncProfile(user);
        setUser(null);
      } catch {
        // Without a connection: the next look tells.
      }
    };
    document.addEventListener('visibilitychange', check);
    window.addEventListener('focus', check);
    return () => {
      document.removeEventListener('visibilitychange', check);
      window.removeEventListener('focus', check);
    };
  }, [user]);

  if (!user?.email) { return null; }
  const sendAgain = async () => {
    setBusy(true);
    try {
      await sendEmailVerification(user);
      setMessage('Sent. Look in the spam folder too.');
    } catch (error) {
      setMessage(authMessage(error) || '');
    } finally {
      setBusy(false);
    }
  };
  return (
    <div role="status" className="flex flex-wrap items-center justify-center gap-x-3 gap-y-1 border-b border-border/20 bg-secondary/40 px-4 py-2 text-xs sm:text-sm">
      <MailWarning className="h-4 w-4 shrink-0" aria-hidden="true" />
      <span className="break-words min-w-0">Please confirm your email: open the link we sent to <strong>{user.email}</strong>. Until then, nobody can find you by this address.</span>
      {message ? <span className="text-muted-foreground">{message}</span> : <Button size="sm" variant="outline" className="h-7" disabled={busy} onClick={sendAgain}>Send again</Button>}
    </div>
  );
};
