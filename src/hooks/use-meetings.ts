import { useQuery, useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import { deleteMeeting, fetchMeetings, Meeting } from '@/api/meetings';
import { useConfirm } from '@/hooks/use-confirm';

/** Meetings the person organizes or is invited to: coming ones first, then recent ones. */
export const useMeetings = (uid: string | undefined, enabled = true) => {
  const queryClient = useQueryClient();
  const { confirm } = useConfirm();
  const { data: meetings = [], isLoading, error, isFetching, refetch } = useQuery({
    queryKey: ['meetings', uid],
    queryFn: () => fetchMeetings(uid!),
    enabled: enabled && !!uid,
    refetchInterval: 30000,
    // A saved copy of the list is shown first, but others may have changed it since.
    refetchOnMount: 'always',
  });

  const reload = () => {
    refetch();
    queryClient.invalidateQueries({ queryKey: ['calendar'] });
  };

  const remove = async (meeting: Meeting) => {
    const isOver = meeting.status === 'ended';
    const confirmed = await confirm({
      title: isOver ? 'Delete meeting' : 'Cancel meeting',
      description: isOver
        ? `Remove “${meeting.title}” from the list for everyone?`
        : `“${meeting.title}” will be removed for everyone, and people you invited will be told.`,
    });
    if (!confirmed) {return;}
    try {
      await deleteMeeting(meeting.id);
      toast.success(isOver ? 'Meeting deleted' : 'Meeting cancelled');
    } catch (error) {
      toast.error((error as Error).message);
    }
    reload();
  };

  return { meetings, isLoading, error, busy: isFetching, reload, remove };
};
