import { useState } from 'react';
import { Link } from 'react-router-dom';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Textarea } from '@/components/ui/textarea';
import type { UserData } from '@/hooks/useMe';
import { apiRequest } from '@/lib/api-request';

const MAX = 2000;

export const SupportCard = ({ me }: { me: UserData }) => {
  const [message, setMessage] = useState('');
  const [sending, setSending] = useState(false);

  const send = async (event: React.FormEvent) => {
    event.preventDefault();
    setSending(true);
    try {
      const [firstName, ...rest] = (me.displayName || 'Zync user').split(' ');
      await apiRequest('/api/support', { method: 'POST', body: { firstName, lastName: rest.join(' '), email: me.email, message } });
      setMessage('');
      toast.success('Your message is sent');
    } catch (error) {
      toast.error((error as Error).message);
    } finally {
      setSending(false);
    }
  };

  return (
    <Card className="bg-card/50 border-border/10 backdrop-blur-xl">
      <CardHeader>
        <CardTitle>Write to us</CardTitle>
        <CardDescription>A question, a problem or an idea. We answer to {me.email}.</CardDescription>
      </CardHeader>
      <CardContent>
        <form className="space-y-4" onSubmit={send}>
          <Textarea aria-label="Your message" placeholder="How can we help?" className="min-h-[140px]" maxLength={MAX} value={message} onChange={(event) => setMessage(event.target.value)} required />
          <p className="text-xs text-muted-foreground text-right">{message.length}/{MAX}</p>
          <Button type="submit" className="w-full" disabled={sending || !message.trim()}>{sending ? 'Sending...' : 'Send'}</Button>
          <p className="text-xs text-center text-muted-foreground">
            <Link to="/terms" className="underline">Terms</Link> and <Link to="/privacy-policy" className="underline">Privacy Policy</Link>
          </p>
        </form>
      </CardContent>
    </Card>
  );
};
