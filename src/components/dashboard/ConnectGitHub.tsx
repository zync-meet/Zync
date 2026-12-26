import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import { Github } from '@/components/ui/GithubIcon';
import { useGitHubConnection } from '@/hooks/use-github-connection';

/** Stands where the GitHub activity will be. */
export const ConnectGitHub = () => {
  const { busy, connect } = useGitHubConnection();
  return (
    <Card className="glass-card">
      <CardContent className="pt-6 flex flex-col sm:flex-row items-center gap-4 text-center sm:text-left">
        <Github className="h-10 w-10 shrink-0" />
        <div className="flex-1">
          <p className="font-medium">Do you use GitHub?</p>
          <p className="text-sm text-muted-foreground">Connect it to see your commits, pull requests and repositories here.</p>
        </div>
        <Button variant="outline" disabled={busy} onClick={connect}>{busy ? 'Please wait...' : 'Connect GitHub'}</Button>
      </CardContent>
    </Card>
  );
};
