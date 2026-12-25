import { useState } from 'react';
import { sendPasswordResetEmail } from 'firebase/auth';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { Card, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { authMessage } from '@/lib/auth-messages';
import { auth } from '@/lib/firebase';

/** For people who log in with a password; Google, GitHub and LinkedIn have their own. */
export const PasswordCard = () => {
  const [state, setState] = useState<'ready' | 'busy' | 'sent'>('ready');
  const user = auth.currentUser;
  if (!user?.email || !user.providerData.some(({ providerId }) => providerId === 'password')) { return null; }

  const send = async () => {
    setState('busy');
    try {
      await sendPasswordResetEmail(auth, user.email!);
      setState('sent');
    } catch (error) {
      setState('ready');
      toast.error(authMessage(error));
    }
  };

  return (
    <Card className="bg-card/50 border-border/10 backdrop-blur-xl">
      <CardHeader className="flex-row flex-wrap items-center justify-between gap-4 space-y-0">
        <div className="space-y-1.5">
          <CardTitle>Password</CardTitle>
          <CardDescription>{state === 'sent' ? `The link is on its way to ${user.email}.` : 'We send you a link to choose a new one.'}</CardDescription>
        </div>
        <Button variant="outline" disabled={state !== 'ready'} onClick={send}>{state === 'sent' ? 'Sent' : 'Change password'}</Button>
      </CardHeader>
    </Card>
  );
};
