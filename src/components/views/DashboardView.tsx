import type { User } from 'firebase/auth';
import { ConnectGitHub } from '@/components/dashboard/ConnectGitHub';
import GitHubActivity from '@/components/dashboard/GitHubActivity';
import { MyDay } from '@/components/dashboard/MyDay';
import { useMe } from '@/hooks/useMe';

const DashboardView = ({ currentUser }: { currentUser: User | null }) => {
  const { data: me } = useMe();
  if (!currentUser) { return null; }
  return (
    <div className="max-w-7xl mx-auto w-full p-6 md:p-8 space-y-8">
      <MyDay currentUser={currentUser} />
      {me && (me.githubIntegration?.connected ? <GitHubActivity currentUser={currentUser} /> : <ConnectGitHub />)}
    </div>
  );
};

export default DashboardView;
