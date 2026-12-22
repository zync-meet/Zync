import { useEffect, useRef, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Loader2 } from 'lucide-react';
import { useSearchParams } from 'react-router-dom';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { useConfirm } from '@/hooks/use-confirm';
import { apiRequest } from '@/lib/api-request';

interface GoogleStatus {
  /** False when the server has no Google keys. */
  available: boolean;
  connected: boolean;
  email?: string | null;
  needsReconnect?: boolean;
}

const KEY = ['google-calendar-status'];

const describe = (status?: GoogleStatus) => {
  if (!status) {return 'Checking…';}
  if (!status.available) {return 'Not set up on this server yet.';}
  if (status.needsReconnect) {return 'Google stopped the connection. Connect again to keep it in sync.';}
  if (status.connected) {return `Connected${status.email ? ` as ${status.email}` : ''}. Your meetings and the tasks given to you are copied there.`;}
  return 'See Google events in Zync, and copy your meetings and tasks to Google.';
};

export const GoogleCalendarCard = () => {
  const queryClient = useQueryClient();
  const { confirm } = useConfirm();
  const [params, setParams] = useSearchParams();
  const [busy, setBusy] = useState(false);
  const handled = useRef(false);
  const { data: status, isError, refetch } = useQuery({
    queryKey: KEY,
    queryFn: () => apiRequest<GoogleStatus>('/api/google/calendar/status'),
    refetchOnMount: 'always',
  });

  // Google sends the person back to this page with a one-time code.
  useEffect(() => {
    const code = params.get('code');
    const state = params.get('state');
    const refused = params.get('error');
    if (handled.current || !state || (!code && !refused)) {return;}
    handled.current = true;
    setParams({}, { replace: true });
    if (!code) {
      toast('Google Calendar was not connected.');
      return;
    }
    setBusy(true);
    apiRequest<GoogleStatus>('/api/google/calendar/connect', { method: 'POST', body: { code, state } })
      .then((next) => {
        queryClient.setQueryData(KEY, next);
        queryClient.invalidateQueries({ queryKey: ['calendar'] });
        toast.success('Google Calendar connected');
      })
      .catch((error) => toast.error(error.message))
      .finally(() => setBusy(false));
  }, [params, setParams, queryClient]);

  const connect = async () => {
    setBusy(true);
    try {
      const { url } = await apiRequest<{ url: string }>('/api/google/calendar/auth-url', { method: 'POST' });
      window.location.assign(url);
    } catch (error) {
      toast.error((error as Error).message);
      setBusy(false);
    }
  };

  const disconnect = async () => {
    const confirmed = await confirm({
      title: 'Disconnect Google Calendar',
      description: 'Zync will stop reading and updating your Google Calendar. What is already there stays.',
    });
    if (!confirmed) {return;}
    setBusy(true);
    try {
      await apiRequest('/api/google/disconnect', { method: 'DELETE' });
      toast.success('Google Calendar disconnected');
    } catch (error) {
      toast.error((error as Error).message);
    } finally {
      queryClient.invalidateQueries({ queryKey: ['calendar'] });
      await refetch();
      setBusy(false);
    }
  };

  const isConnected = Boolean(status?.connected && !status.needsReconnect);

  return (
    <div className="flex items-center justify-between gap-4 rounded-lg border p-4">
      <div className="min-w-0">
        <p className="font-medium">Google Calendar</p>
        <p className="break-words text-sm text-muted-foreground">
          {isError && !status ? 'Could not check the connection.' : describe(status)}
        </p>
      </div>
      {isError && !status ? (
        <Button variant="outline" onClick={() => refetch()}>Try again</Button>
      ) : (
        <Button variant={isConnected ? 'outline' : 'default'} disabled={busy || !status?.available} onClick={isConnected ? disconnect : connect}>
          {busy && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
          {isConnected ? 'Disconnect' : 'Connect'}
        </Button>
      )}
    </div>
  );
};
