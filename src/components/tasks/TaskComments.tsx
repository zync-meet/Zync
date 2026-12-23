import { useCallback, useEffect, useState } from 'react';
import { formatDistanceToNow } from 'date-fns';
import { Loader2, Trash2 } from 'lucide-react';
import { toast } from 'sonner';
import { addComment, deleteComment, fetchComments, TaskComment } from '@/api/tasks';
import { Avatar, AvatarFallback, AvatarImage } from '@/components/ui/avatar';
import { Button } from '@/components/ui/button';
import { Textarea } from '@/components/ui/textarea';
import { QUEUED } from '@/lib/outbox';
import type { TaskItem } from '@/lib/tasks';
import { getFullUrl } from '@/lib/utils';

interface TaskCommentsProps {
  task: TaskItem;
  currentUid?: string;
}

export const TaskComments = ({ task, currentUid }: TaskCommentsProps) => {
  const [comments, setComments] = useState<TaskComment[] | null>(null);
  const [failed, setFailed] = useState(false);
  const [text, setText] = useState('');
  const [sending, setSending] = useState(false);
  const { id, projectId, stepId } = task;

  const load = useCallback(() => {
    setFailed(false);
    return fetchComments({ id, projectId, stepId })
      .then(setComments)
      .catch(() => setFailed(true));
  }, [id, projectId, stepId]);

  // The count changes when somebody else writes or removes a comment.
  useEffect(() => {
    load();
  }, [load, task.commentCount]);

  const send = async () => {
    if (!text.trim() || sending) {return;}
    setSending(true);
    try {
      const answer = await addComment(task, text);
      const comment: TaskComment = answer === QUEUED
        ? { id: crypto.randomUUID(), text, createdAt: new Date().toISOString(), authorId: '', authorName: 'You (waiting to be sent)', authorPhotoURL: null }
        : answer as TaskComment;
      setFailed(false);
      setText('');
      setComments((current) => [...(current || []).filter((item) => item.id !== comment.id), comment]);
    } catch (error) {
      toast.error((error as Error).message);
    } finally {
      setSending(false);
    }
  };

  const remove = async (commentId: string) => {
    try {
      await deleteComment(task, commentId);
      setComments((current) => (current || []).filter((item) => item.id !== commentId));
    } catch (error) {
      toast.error((error as Error).message);
    }
  };

  return (
    <section className="space-y-3" aria-label="Comments">
      <h3 className="text-sm font-semibold">Comments</h3>
      {failed ? (
        <p className="text-sm text-muted-foreground">
          Could not load the comments.{' '}
          <button type="button" className="underline" onClick={load}>Try again</button>
        </p>
      ) : !comments ? (
        <Loader2 className="h-4 w-4 animate-spin text-muted-foreground" aria-label="Loading comments" />
      ) : (
        <ul className="space-y-3">
          {comments.map((comment) => (
            <li key={comment.id} className="group flex gap-2.5">
              <Avatar className="h-7 w-7 shrink-0">
                <AvatarImage src={getFullUrl(comment.authorPhotoURL)} alt="" />
                <AvatarFallback className="text-[10px]">{comment.authorName.slice(0, 2).toUpperCase()}</AvatarFallback>
              </Avatar>
              <div className="min-w-0 flex-1">
                <p className="text-xs text-muted-foreground">
                  <span className="font-medium text-foreground">{comment.authorName}</span>{' '}
                  {formatDistanceToNow(new Date(comment.createdAt), { addSuffix: true })}
                </p>
                <p className="whitespace-pre-wrap break-words text-sm">{comment.text}</p>
              </div>
              {(comment.authorId === currentUid || task.projectOwnerId === currentUid) && (
                <Button
                  variant="ghost"
                  size="icon"
                  className="h-7 w-7 shrink-0 text-muted-foreground"
                  aria-label={`Delete comment by ${comment.authorName}`}
                  onClick={() => remove(comment.id)}
                >
                  <Trash2 className="h-3.5 w-3.5" />
                </Button>
              )}
            </li>
          ))}
        </ul>
      )}
      <div className="space-y-2">
        <Textarea
          aria-label="Write a comment"
          placeholder="Write a comment"
          maxLength={5000}
          className="min-h-[60px]"
          value={text}
          onChange={(event) => setText(event.target.value)}
          onKeyDown={(event) => {
            if (event.key === 'Enter' && (event.ctrlKey || event.metaKey)) {send();}
          }}
        />
        <Button size="sm" onClick={send} disabled={!text.trim() || sending}>
          {sending && <Loader2 className="mr-2 h-3.5 w-3.5 animate-spin" />}
          Comment
        </Button>
      </div>
    </section>
  );
};
