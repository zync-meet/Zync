import { Loader2 } from 'lucide-react';

/** Shown while the code of a screen is loading. */
export const ViewLoading = () => (
  <div role="status" aria-label="Loading" className="flex h-full min-h-40 items-center justify-center">
    <Loader2 className="h-6 w-6 animate-spin text-muted-foreground" />
  </div>
);
