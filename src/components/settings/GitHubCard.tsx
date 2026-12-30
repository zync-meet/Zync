import { Button } from '@/components/ui/button';
import { Github } from '@/components/ui/GithubIcon';
import { useGitHubConnection } from '@/hooks/use-github-connection';

export const GitHubCard = () => {
  const { connected, username, busy, connect, disconnect } = useGitHubConnection();
  return (
    <div className="flex items-center justify-between gap-4 rounded-lg border p-4">
      <Github className="h-8 w-8 shrink-0" />
      <div className="min-w-0 flex-1">
        <p className="font-medium">GitHub</p>
        <p className="text-sm text-muted-foreground break-words">
          {connected ? `Connected as ${username}` : 'See your repositories, commits and pull requests in Zync.'}
        </p>
      </div>
      <Button variant={connected ? 'outline' : 'default'} disabled={busy} onClick={connected ? disconnect : connect}>
        {busy ? 'Please wait...' : connected ? 'Disconnect' : 'Connect'}
      </Button>
    </div>
  );
};
