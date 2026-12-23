import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { AlertTriangle } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { useToast } from '@/hooks/use-toast';
import { apiRequest } from '@/lib/api-request';
import { forgetPerson } from '@/lib/outbox';
import { signOutAndClearState } from '@/lib/auth-signout';
import { auth } from '@/lib/firebase';

interface Handover {
  name: string;
  newOwner: string | null;
}
interface Preview {
  projects: Handover[];
  teams: Handover[];
  notes: number;
  sharedNotes: number;
  meetings: number;
}

const count = (n: number, word: string) => `${n} ${word}${n === 1 ? '' : 's'}`;

/** What will happen to the person's things, in plain words. */
const consequences = ({ projects, teams, notes, sharedNotes, meetings }: Preview) => {
  const lines = (kind: string, items: Handover[]) =>
    items.map(({ name, newOwner }) =>
      newOwner
        ? `The ${kind} “${name}” is handed over to ${newOwner}.`
        : `The ${kind} “${name}” is deleted, because nobody else is in it.`
    );
  return [
    ...lines('project', projects),
    ...lines('team', teams),
    ...(notes
      ? [`${count(notes, 'note')} of yours ${notes === 1 ? 'is' : 'are'} deleted${sharedNotes ? `, including ${sharedNotes} that you shared with others` : ''}.`]
      : []),
    ...(meetings ? [`${count(meetings, 'coming meeting')} of yours ${meetings === 1 ? 'is' : 'are'} cancelled.`] : []),
    'Your one-to-one chats are deleted, also for the other person.',
    'What you wrote in groups, projects and tasks stays there, under the name “Former member”.',
  ];
};

export function DeleteAccountCard() {
  const { toast } = useToast();
  const [asked, setAsked] = useState(false);
  const [codeSent, setCodeSent] = useState(false);
  const [code, setCode] = useState('');
  const [busy, setBusy] = useState(false);
  const preview = useQuery<Preview>({
    queryKey: ['deletionPreview'],
    queryFn: () => apiRequest('/api/users/delete/preview'),
    enabled: asked,
    gcTime: 0,
    staleTime: 0,
  });

  const run = async (action: () => Promise<void>) => {
    setBusy(true);
    try {
      await action();
    } catch (error) {
      toast({ title: 'That did not work', description: (error as Error).message, variant: 'destructive' });
    } finally {
      setBusy(false);
    }
  };

  const sendCode = () =>
    run(async () => {
      setCode('');
      await apiRequest('/api/users/delete/request', { method: 'POST', body: {} });
      setCodeSent(true);
      toast({ title: 'Code sent', description: 'Look in your email for the 6-digit code.' });
    });

  const confirm = () =>
    run(async () => {
      let result: { loginRemoved: boolean };
      try {
        result = await apiRequest('/api/users/delete/confirm', { method: 'POST', body: { code } });
      } catch (error) {
        setCodeSent(false); // every code works only once
        throw error;
      }
      if (!result.loginRemoved) {
        window.alert('Your data is deleted, but the login itself could not be removed. Please write to support so we can remove it.');
      }
      const uid = auth.currentUser?.uid;
      if (uid) {await forgetPerson(uid);}
      await signOutAndClearState(auth);
      window.location.href = '/';
    });

  return (
    <Card className="border-destructive/50">
      <CardHeader>
        <CardTitle className="text-destructive">Delete account</CardTitle>
        <CardDescription>Removes your account and your personal data from Zync. This cannot be undone.</CardDescription>
      </CardHeader>
      <CardContent className="space-y-4">
        {!asked ? (
          <Button variant="destructive" onClick={() => setAsked(true)}>
            Delete my account
          </Button>
        ) : (
          <>
            <div className="rounded-md border border-destructive/20 bg-destructive/10 p-4 text-sm">
              <p className="mb-2 flex items-center gap-2 font-medium text-destructive">
                <AlertTriangle className="h-4 w-4" /> This is what will happen
              </p>
              {preview.data ? (
                <ul className="list-disc space-y-1 pl-5">
                  {consequences(preview.data).map((line) => (
                    <li key={line}>{line}</li>
                  ))}
                </ul>
              ) : preview.isError ? (
                <button type="button" className="underline" onClick={() => preview.refetch()}>
                  Could not load this. Try again
                </button>
              ) : (
                <p>Loading…</p>
              )}
            </div>
            {codeSent && (
              <div className="max-w-sm space-y-2">
                <Label htmlFor="delete-code">Code from your email{auth.currentUser?.email ? ` (${auth.currentUser.email})` : ''}</Label>
                <Input
                  id="delete-code"
                  value={code}
                  onChange={(event) => setCode(event.target.value.replace(/\D/g, ''))}
                  placeholder="123456"
                  inputMode="numeric"
                  autoComplete="one-time-code"
                  maxLength={6}
                />
              </div>
            )}
            <div className="flex flex-wrap gap-2">
              {codeSent ? (
                <>
                  <Button variant="destructive" onClick={confirm} disabled={busy || code.length !== 6}>
                    {busy ? 'Please wait…' : 'Delete my account for good'}
                  </Button>
                  <Button variant="outline" onClick={sendCode} disabled={busy}>
                    Send a new code
                  </Button>
                </>
              ) : (
                <Button variant="destructive" onClick={sendCode} disabled={busy || !preview.data}>
                  {busy ? 'Please wait…' : 'Email me a code to confirm'}
                </Button>
              )}
              <Button
                variant="ghost"
                disabled={busy}
                onClick={() => {
                  setAsked(false);
                  setCodeSent(false);
                  setCode('');
                }}
              >
                Keep my account
              </Button>
            </div>
          </>
        )}
      </CardContent>
    </Card>
  );
}
