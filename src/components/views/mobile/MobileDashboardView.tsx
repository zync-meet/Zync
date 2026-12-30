import { eachDayOfInterval, formatISO } from "date-fns";
import { GitFork, Clock, GitCommit, GitPullRequest, Star, AlertCircle } from 'lucide-react';
import { Github } from '@/components/ui/GithubIcon';
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import {
  ContributionGraph,
  ContributionGraphBlock,
  ContributionGraphCalendar,
  ContributionGraphLegend,
  ContributionGraphTotalCount,
} from "@/components/kibo-ui/contribution-graph";
import { useGitHubContributions, useGitHubEvents } from "@/hooks/useGitHubData";
import type { User } from "firebase/auth";
import { ConnectGitHub } from "@/components/dashboard/ConnectGitHub";
import { MyDay } from "@/components/dashboard/MyDay";
import { useMe } from "@/hooks/useMe";
;

const formatEventType = (type: string) => {
  const typeMap: Record<string, { label: string; icon: React.JSX.Element }> = {
    PushEvent: { label: 'Pushed to', icon: <GitCommit className="h-3.5 w-3.5" /> },
    PullRequestEvent: { label: 'Pull request', icon: <GitPullRequest className="h-3.5 w-3.5" /> },
    CreateEvent: { label: 'Created', icon: <Star className="h-3.5 w-3.5" /> },
    IssuesEvent: { label: 'Issue', icon: <AlertCircle className="h-3.5 w-3.5" /> },
    WatchEvent: { label: 'Starred', icon: <Star className="h-3.5 w-3.5" /> },
    ForkEvent: { label: 'Forked', icon: <GitFork className="h-3.5 w-3.5" /> },
  };
  return typeMap[type] || { label: type.replace('Event', ''), icon: <Github className="h-3.5 w-3.5" /> };
};

const formatTimeAgo = (dateStr?: string) => {
  if (!dateStr) {return '';}
  const date = new Date(dateStr);
  const now = new Date();
  const diffMs = now.getTime() - date.getTime();
  const diffMins = Math.floor(diffMs / (1000 * 60));
  const diffHours = Math.floor(diffMs / (1000 * 60 * 60));
  const diffDays = Math.floor(diffMs / (1000 * 60 * 60 * 24));

  if (diffMins < 60) {return `${Math.max(1, diffMins)}m ago`;}
  if (diffHours < 24) {return `${diffHours}h ago`;}
  return `${diffDays}d ago`;
};

const GitHubCards = () => {
  const currentYear = new Date().getFullYear();
  const { data: contributions = [] } = useGitHubContributions(currentYear, true);
  const { data: events = [] } = useGitHubEvents(true);

  const contributionMap = contributions.reduce((acc, c) => {
    acc[c.date] = c.count;
    return acc;
  }, {} as Record<string, number>);

  const maxCount = Math.max(...contributions.map((c) => c.count), 1);
  const yearStart = new Date(currentYear, 0, 1);
  const yearEnd = new Date(currentYear, 11, 31);
  const days = eachDayOfInterval({ start: yearStart, end: yearEnd });
  const graphData = days.map((date) => {
    const dateStr = formatISO(date, { representation: "date" });
    const count = contributionMap[dateStr] || 0;
    const level = count === 0 ? 0 : Math.ceil((count / maxCount) * 4);
    return { date: dateStr, count, level: Math.min(level, 4) };
  });

  return (
    <>
      <Card className="bg-card/60 dark:bg-card/40 backdrop-blur-2xl backdrop-saturate-180 border border-white/10 dark:border-white/10 shadow-[0_8px_32px_0_rgba(0,0,0,0.08)] overflow-hidden">
        <CardHeader className="pb-2 text-center">
          <CardTitle className="text-sm flex items-center justify-center gap-2">
            <Github className="h-4 w-4 text-foreground" />
            Contributions (150 Days)
          </CardTitle>
        </CardHeader>
        <CardContent className="pt-0 flex flex-col items-center justify-center px-2">
          <ContributionGraph data={graphData} blockSize={8.5} blockMargin={2} blockRadius={1.5} className="w-full flex flex-col items-center justify-center text-center mx-auto">
            <ContributionGraphTotalCount className="text-sm font-semibold mb-3 text-center block w-full mx-auto" />
            <div className="w-full flex items-center justify-center overflow-hidden mx-auto">
              <ContributionGraphCalendar maxWeeks={21}>
                {({ activity, dayIndex, weekIndex }) => (
                  <ContributionGraphBlock key={`${weekIndex}-${dayIndex}`} activity={activity} dayIndex={dayIndex} weekIndex={weekIndex} />
                )}
              </ContributionGraphCalendar>
            </div>
            <div className="mt-3 flex items-center justify-center w-full mx-auto text-center">
              <ContributionGraphLegend />
            </div>
          </ContributionGraph>
        </CardContent>
      </Card>

      {/* Recent Activities Card (Smooth Touch-Scrollable) */}
      <Card className="bg-card/60 dark:bg-card/40 backdrop-blur-2xl backdrop-saturate-180 border border-white/10 dark:border-white/10 shadow-[0_8px_32px_0_rgba(0,0,0,0.08)]">
        <CardHeader className="pb-2 text-center">
          <CardTitle className="text-sm flex items-center justify-center gap-2">
            <Clock className="h-4 w-4 text-foreground" />
            Recent Activities
          </CardTitle>
        </CardHeader>
        <CardContent className="pt-1 px-3 pb-3 flex flex-col items-center">
          {events.length === 0 ? (
            <p className="text-xs text-muted-foreground text-center py-4">No recent activity</p>
          ) : (
            <div
              className="w-full max-h-[300px] overflow-y-auto overscroll-contain touch-pan-y space-y-2.5 pr-1 scrollbar-thin scrollbar-thumb-muted-foreground/20"
              style={{ WebkitOverflowScrolling: 'touch' }}
            >
              {events.slice(0, 10).map((event: any, index: number) => {
                const { label, icon } = formatEventType(event.type);
                const repoName = typeof event.repo === 'string' ? event.repo : event.repo?.name || 'repository';
                const timeAgo = formatTimeAgo(event.created_at);
                const commitMsg = event.payload?.commits?.[0]?.message;

                return (
                  <div
                    key={event.id || index}
                    className="flex items-center justify-between p-2.5 rounded-xl bg-card/40 dark:bg-white/5 border border-white/10 text-center gap-2"
                  >
                    <div className="p-1.5 rounded-full bg-foreground/5 text-foreground shrink-0 flex items-center justify-center">
                      {icon}
                    </div>
                    <div className="flex-1 min-w-0 text-center">
                      <div className="flex items-center justify-center gap-1.5 text-xs truncate">
                        <span className="font-semibold text-foreground">{label}</span>
                        <span className="text-primary truncate max-w-[140px]">{repoName}</span>
                      </div>
                      {commitMsg && (
                        <p className="text-[10px] text-muted-foreground truncate mt-0.5 max-w-[200px] mx-auto">
                          {commitMsg}
                        </p>
                      )}
                    </div>
                    <span className="text-[10px] text-muted-foreground shrink-0">
                      {timeAgo}
                    </span>
                  </div>
                );
              })}
            </div>
          )}
        </CardContent>
      </Card>
    </>
  );
};

const MobileDashboardView = ({ currentUser }: { currentUser: User }) => {
  const { data: me } = useMe();
  return (
    <div className="w-full flex flex-col box-border px-4 py-4 space-y-5 pb-28 min-h-fit overflow-y-auto overscroll-contain touch-pan-y">
      <MyDay currentUser={currentUser} />
      {me && (me.githubIntegration?.connected ? <GitHubCards /> : <ConnectGitHub />)}
    </div>
  );
};

export default MobileDashboardView;
