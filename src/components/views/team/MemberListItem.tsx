import { useState } from 'react';
import { Button } from '@/components/ui/button';
import { Avatar, AvatarFallback, AvatarImage } from '@/components/ui/avatar';
import { Badge } from '@/components/ui/badge';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { MoreVertical, MessageSquare, Crown, Shield, ShieldOff, UserMinus, ArrowRightLeft } from 'lucide-react';
import { formatDistanceToNow } from 'date-fns';
import { getFullUrl, getUserName, getUserInitials, cn } from '@/lib/utils';
import { PinDialog } from '@/components/team/PinDialog';
import { apiRequest } from '@/lib/api-request';
import { canRemove, roleIn } from '@/lib/teams';
import { useToast } from '@/hooks/use-toast';
import { useConfirm } from '@/hooks/use-confirm';

export function MemberListItem({
  user,
  currentUser,
  teamInfo,
  statusData,
  onChat,
  refreshTeamQueries,
}: any) {
  const { toast } = useToast();
  const { confirm } = useConfirm();
  const [actionLoading, setActionLoading] = useState(false);
  const [transferDialogOpen, setTransferDialogOpen] = useState(false);

  const status = statusData?.status || 'offline';
  const lastSeenDate = statusData?.lastSeen ? new Date(statusData.lastSeen) : null;
  let statusText = status;
  if (lastSeenDate && !isNaN(lastSeenDate.getTime())) {
    try {
      const duration = formatDistanceToNow(lastSeenDate, { addSuffix: false })
        .replace('less than a minute', '1m')
        .replace(' minutes', 'm')
        .replace(' minute', 'm')
        .replace(' hours', 'h')
        .replace(' hour', 'h')
        .replace(' days', 'd')
        .replace(' day', 'd');
      statusText = status === 'online' ? `Online (${duration})` : `Offline ${duration}`;
    } catch (e) {}
  }

  const displayName = getUserName(user);
  const isMemberOwner = roleIn(teamInfo, user.uid) === 'owner';
  const isMemberAdmin = roleIn(teamInfo, user.uid) === 'admin';
  const isYou = user.uid === currentUser?.uid;
  const amITheOwner = roleIn(teamInfo, currentUser?.uid) === 'owner';
  const mayRemove = canRemove(teamInfo, currentUser?.uid, user.uid);

  const act = async (action: () => Promise<unknown>, done: string) => {
    setActionLoading(true);
    try {
      await action();
      toast({ description: done });
      refreshTeamQueries();
    } catch (error) {
      toast({ title: 'That did not work', description: (error as Error).message, variant: 'destructive' });
    } finally {
      setActionLoading(false);
    }
  };
  const handleRemoveMember = async () => {
    const isConfirmed = await confirm({
      title: 'Remove Member',
      description: 'Remove this member from the team?',
      checkboxLabel: 'I confirm I want to remove this member'
    });
    if (!isConfirmed) {return;}
    
    await act(
      () => apiRequest(`/api/teams/${teamInfo.id}/members/${encodeURIComponent(user.uid)}`, { method: 'DELETE' }),
      `${displayName} was removed from the team.`
    );
  };

  const handleToggleAdmin = () =>
    act(
      () => apiRequest(`/api/teams/${teamInfo.id}/${isMemberAdmin ? 'demote' : 'promote'}-admin`, { method: 'POST', body: { userId: user.uid } }),
      isMemberAdmin ? `${displayName} is no longer an admin.` : `${displayName} is now an admin.`
    );

  const handleTransferOwnership = async (pin: string) => {
    await apiRequest(`/api/teams/${teamInfo.id}/transfer-ownership`, { method: 'POST', body: { newOwnerId: user.uid, pin } });
    toast({ description: `${displayName} now owns the team. You are an admin.` });
    refreshTeamQueries();
  };

  return (
    <>
      <div className="flex items-center justify-between p-4 rounded-xl border border-border/10 bg-card/50 hover:bg-card/80 transition-all shadow-sm">
        <div className="flex items-center gap-4">
          <div className="relative">
            <Avatar className="h-12 w-12 border border-transparent ring-1 ring-border/10 transition-all">
              <AvatarImage src={getFullUrl(user.photoURL)} className="object-cover" referrerPolicy="no-referrer" />
              <AvatarFallback className="bg-muted text-foreground font-bold">{getUserInitials(user)}</AvatarFallback>
            </Avatar>
            <span
              className={cn(
                'absolute bottom-0.5 right-0.5 w-3 h-3 rounded-full border-2 border-background shadow-none',
                status === 'online' ? 'bg-green-500' : status === 'away' ? 'bg-amber-500' : 'bg-slate-300 dark:bg-slate-600'
              )}
            />
          </div>
          
          <div className="flex flex-col">
            <div className="flex items-center gap-2">
              <span className="font-bold text-base">{displayName}</span>
              {isYou && <span className="text-[10px] text-primary bg-primary/10 px-1.5 py-0.5 rounded-full font-semibold">You</span>}
              {isMemberOwner && (
                <span className="text-[10px] text-amber-500 bg-amber-500/10 px-1.5 py-0.5 rounded-full font-bold flex items-center gap-1">
                  <Crown className="h-3 w-3" /> Owner
                </span>
              )}
              {isMemberAdmin && !isMemberOwner && (
                <span className="text-[10px] text-blue-500 bg-blue-500/10 px-1.5 py-0.5 rounded-full font-bold flex items-center gap-1">
                  <Shield className="h-3 w-3" /> Admin
                </span>
              )}
            </div>
            <span className="text-sm text-muted-foreground">{user.email}</span>
          </div>
        </div>

        <div className="flex items-center gap-4">
          <div className="flex flex-col items-end gap-1 text-right">
            <Badge
              variant="secondary"
              className={cn(
                'text-[10px] px-2 h-5 font-medium capitalize border-0',
                status === 'online' ? 'bg-green-500/10 text-green-600 dark:text-green-400' : 'bg-card/50 border border-border/10 text-muted-foreground'
              )}
            >
              {statusText}
            </Badge>
          </div>

          <div className="flex items-center gap-2 border-l border-border/10 pl-4 ml-2">
            {!isYou && (
              <Button size="icon" variant="ghost" className="h-9 w-9 rounded-full" onClick={() => onChat(user)} aria-label={`Message ${displayName}`}>
                <MessageSquare className="h-4 w-4 text-muted-foreground" />
              </Button>
            )}
            
            {mayRemove && (
              <DropdownMenu>
                <DropdownMenuTrigger asChild>
                  <Button size="icon" variant="ghost" className="h-9 w-9 rounded-full" disabled={actionLoading} aria-label={`Actions for ${displayName}`}>
                    <MoreVertical className="h-4 w-4 text-muted-foreground" />
                  </Button>
                </DropdownMenuTrigger>
                <DropdownMenuContent align="end" className="w-48">
                  {amITheOwner && (
                    <DropdownMenuItem onClick={() => setTransferDialogOpen(true)} className="cursor-pointer text-amber-600 dark:text-amber-500">
                      <ArrowRightLeft className="mr-2 h-4 w-4" /> Transfer Ownership
                    </DropdownMenuItem>
                  )}
                  {amITheOwner && (
                    <DropdownMenuItem onClick={handleToggleAdmin} className="cursor-pointer">
                      {isMemberAdmin ? <ShieldOff className="mr-2 h-4 w-4" /> : <Shield className="mr-2 h-4 w-4" />}
                      {isMemberAdmin ? 'Demote Admin' : 'Make Admin'}
                    </DropdownMenuItem>
                  )}
                  <DropdownMenuItem onClick={handleRemoveMember} className="cursor-pointer text-destructive focus:bg-destructive focus:text-destructive-foreground">
                    <UserMinus className="mr-2 h-4 w-4" /> Remove Member
                  </DropdownMenuItem>
                </DropdownMenuContent>
              </DropdownMenu>
            )}
          </div>
        </div>
      </div>

      <PinDialog
        open={transferDialogOpen}
        onOpenChange={setTransferDialogOpen}
        title="Transfer ownership"
        description={<><strong>{displayName}</strong> becomes the owner of this team, and you stay in it as an admin. Enter your Security PIN to confirm.</>}
        confirmLabel="Transfer ownership"
        onConfirm={handleTransferOwnership}
      />
    </>
  );
}
