import { Component, type ReactNode } from 'react';
import { RefreshCw, TriangleAlert } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { reportError } from '@/lib/error-reports';

interface Props {
  children: ReactNode;
  /** Which part this is, for the report. */
  where: string;
  /** Another value means another page, which gets a fresh start. */
  page?: string;
  fullScreen?: boolean;
}

/** The code of a page could not be loaded. React remembers that, so only loading Zync again helps. */
const NOT_LOADED = /dynamically imported module|importing a module script failed|unable to preload/i;

/** When a part of Zync breaks, shows a way out in its place, not an empty screen. */
export class ErrorBoundary extends Component<Props, { error: Error | null }> {
  state = { error: null as Error | null };

  static getDerivedStateFromError(error: Error) {
    return { error };
  }

  componentDidCatch(error: Error) {
    reportError(error, this.props.where);
  }

  componentDidUpdate(before: Props) {
    if (this.state.error && before.page !== this.props.page) {this.setState({ error: null });}
  }

  render() {
    if (!this.state.error) {return this.props.children;}
    const notLoaded = NOT_LOADED.test(this.state.error.message);
    const offline = notLoaded && !navigator.onLine;
    return (
      <div
        role="alert"
        className={`flex w-full flex-col items-center justify-center gap-4 bg-background p-6 text-center text-foreground ${this.props.fullScreen ? 'min-h-screen' : 'h-full min-h-[320px]'}`}
      >
        <TriangleAlert className="h-8 w-8 text-muted-foreground" aria-hidden />
        <div className="space-y-1">
          <h2 className="text-lg font-semibold">
            {offline ? 'This page is not available offline' : 'Something went wrong here'}
          </h2>
          <p className="max-w-sm text-sm text-muted-foreground">
            {offline
              ? 'Open it once with internet, and it also works without.'
              : notLoaded
                ? 'Zync may have a new version. Load it again to continue.'
                : 'Try again, or load Zync again if it keeps happening.'}
          </p>
        </div>
        <div className="flex gap-2">
          {!notLoaded && (
            <Button variant="outline" onClick={() => this.setState({ error: null })}>
              Try again
            </Button>
          )}
          <Button onClick={() => window.location.reload()}>
            <RefreshCw aria-hidden />
            Load again
          </Button>
        </div>
      </div>
    );
  }
}
