import { useState, type FormEvent } from 'react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { Textarea } from '@/components/ui/textarea';
import { apiRequest } from '@/lib/api-request';
import type { ChatPerson } from '@/lib/chat';
import type { ChatRequest } from './ChatList';
import { PersonAvatar } from './PersonAvatar';

const box = 'flex min-h-0 flex-1 flex-col items-center justify-center gap-4 overflow-y-auto p-8 text-center';

/** Somebody who is not in a team or project with this person: chatting starts with a request. */
export function SendRequest({ person }: { person: ChatPerson }) {
  const [text, setText] = useState('');
  const [state, setState] = useState<'writing' | 'sending' | 'sent'>('writing');

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    if (!text.trim() || state !== 'writing') {return;}
    setState('sending');
    try {
      await apiRequest('/api/users/chat-request', { method: 'POST', body: { recipientId: person.uid, message: text.trim() } });
      setState('sent');
    } catch (error) {
      setState('writing');
      toast.error((error as Error).message);
    }
  };

  return (
    <div className={box}>
      <PersonAvatar name={person.name} photoURL={person.photoURL} className="h-20 w-20" />
      <h2 className="text-xl font-bold">{person.name}</h2>
      {state === 'sent' ? (
        <p role="status" className="max-w-sm text-sm text-muted-foreground">Your request was sent. The chat opens when {person.name} accepts it.</p>
      ) : (
        <form onSubmit={submit} className="w-full max-w-sm space-y-3">
          <p className="text-sm text-muted-foreground">You have no team or project together, so {person.name} has to accept first. They will see your name and email address.</p>
          <Textarea value={text} onChange={(event) => setText(event.target.value)} maxLength={500} placeholder="Hi! I would like to talk about…" aria-label="Message with your request" />
          <Button type="submit" className="w-full" disabled={!text.trim() || state === 'sending'}>{state === 'sending' ? 'Sending…' : 'Send request'}</Button>
        </form>
      )}
    </div>
  );
}

export function AnswerRequest({ request, onAnswered }: { request: ChatRequest; onAnswered: (accepted: boolean) => void }) {
  const [busy, setBusy] = useState(false);
  const name = request.senderName || 'Someone';

  const answer = async (status: 'accepted' | 'rejected') => {
    setBusy(true);
    try {
      await apiRequest('/api/users/chat-request/respond', { method: 'POST', body: { senderId: request.senderId, status } });
      onAnswered(status === 'accepted');
    } catch (error) {
      toast.error((error as Error).message);
      setBusy(false);
    }
  };

  return (
    <div className={box}>
      <PersonAvatar name={name} photoURL={request.senderPhoto} className="h-20 w-20" />
      <div>
        <h2 className="text-xl font-bold">{name}</h2>
        <p className="text-sm text-muted-foreground">{request.senderEmail}</p>
      </div>
      {request.message && <p className="max-w-sm whitespace-pre-wrap break-words rounded-xl bg-secondary/50 p-4 text-sm">{request.message}</p>}
      <div className="flex gap-3">
        <Button disabled={busy} onClick={() => answer('accepted')}>Accept</Button>
        <Button disabled={busy} variant="outline" onClick={() => answer('rejected')}>Decline</Button>
      </div>
    </div>
  );
}
