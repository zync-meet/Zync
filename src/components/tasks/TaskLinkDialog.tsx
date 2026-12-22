import { useEffect, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { toast } from 'sonner';
import type { Project } from '@/api/projects';
import { apiRequest } from '@/lib/api-request';
import { flattenTasks, TaskItem } from '@/lib/tasks';
import { TaskDialog } from './TaskDialog';

/** Opens the task named in the address (?task=<id>), as links in notifications and notes do. */
export const TaskLinkDialog = ({ currentUser, users }: { currentUser: any; users?: any[] }) => {
  const [params, setParams] = useSearchParams();
  const [task, setTask] = useState<TaskItem | null>(null);
  const taskId = params.get('task');
  const uid = currentUser?.uid;

  const close = () => {
    setTask(null);
    setParams((current) => {
      current.delete('task');
      return current;
    }, { replace: true });
  };

  useEffect(() => {
    if (!taskId || !uid) {return;}
    let cancelled = false;
    apiRequest<Project[]>('/api/projects')
      .then((projects) => {
        if (cancelled) {return;}
        const found = flattenTasks(projects).find((item) => item.id === taskId);
        if (found) {
          setTask(found);
        } else {
          toast.error('This task no longer exists, or you cannot open it.');
          close();
        }
      })
      .catch((error) => !cancelled && toast.error(error.message));
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [taskId, uid]);

  return <TaskDialog task={task} users={users} onClose={close} />;
};
