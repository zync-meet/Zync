import { WifiOff } from 'lucide-react';
import { Button } from '@/components/ui/button';

/** Shown in place of a list that could not be loaded, so that it does not look empty. */
export const LoadFailed = ({ error, busy, onRetry }: { error: Error | null; busy?: boolean; onRetry: () => unknown }) => (
  <div className="flex flex-col items-center gap-4 px-4 py-16 text-center">
    <WifiOff className="h-8 w-8 text-muted-foreground" />
    <p role="alert" className="max-w-sm text-sm text-muted-foreground">{error?.message || 'Something went wrong.'}</p>
    <Button variant="outline" disabled={busy} onClick={() => onRetry()}>{busy ? 'Loading...' : 'Try again'}</Button>
  </div>
);
