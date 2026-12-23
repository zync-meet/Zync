import { useEffect, useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { onAuthStateChanged } from 'firebase/auth';
import { CloudOff } from 'lucide-react';
import { toast } from 'sonner';
import { db } from '@/lib/db';
import { auth } from '@/lib/firebase';
import { onRefused, startOutbox } from '@/lib/outbox';

/** Sending normally takes a moment; only a longer wait is worth a message. */
const SHOW_AFTER_MS = 4000;

/** Says when there is no connection, and how much still waits to be sent. */
export function OfflineBar() {
  const [uid, setUid] = useState(auth.currentUser?.uid);
  const [online, setOnline] = useState(navigator.onLine);
  const [late, setLate] = useState(false);
  const count = useLiveQuery(async () => (uid ? (await db.outbox.where({ uid }).toArray()).filter((item) => !item.error).length : 0), [uid], 0);

  useEffect(() => {
    const update = () => setOnline(navigator.onLine);
    window.addEventListener('online', update);
    window.addEventListener('offline', update);
    const stopOutbox = startOutbox();
    const stopAuth = onAuthStateChanged(auth, (user) => setUid(user?.uid));
    const stopRefused = onRefused((item, _error, awaited) => {
      if (!awaited) {toast.error(`“${item.label}” could not be ${item.kind === 'message' ? 'sent' : 'saved'}: ${item.error}`);}
    });
    return () => {
      window.removeEventListener('online', update);
      window.removeEventListener('offline', update);
      stopOutbox();
      stopAuth();
      stopRefused();
    };
  }, []);

  const waiting = count > 0;
  useEffect(() => {
    setLate(false);
    if (!waiting) {return;}
    const timer = setTimeout(() => setLate(true), SHOW_AFTER_MS);
    return () => clearTimeout(timer);
  }, [waiting]);

  if (!uid || (online && !(waiting && late))) {return null;}
  const changes = count === 1 ? '1 change' : `${count} changes`;
  return (
    <div role="status" className="pointer-events-none fixed inset-x-0 top-2 z-[100] flex justify-center px-4">
      <p className="flex items-center gap-2 rounded-full border border-border bg-popover px-4 py-1.5 text-xs text-popover-foreground shadow-lg">
        <CloudOff className="h-3.5 w-3.5 shrink-0" />
        {online ? `Can't reach the server. ${changes} will be sent later.` : waiting ? `You are offline. ${changes} will be sent when you are back.` : 'You are offline. Changes are kept and sent later.'}
      </p>
    </div>
  );
}
