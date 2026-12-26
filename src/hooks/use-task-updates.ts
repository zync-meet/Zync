import { useEffect, useRef } from 'react';
import {
  connectTaskSocket,
  disconnectTaskSocket,
  joinProject,
  leaveProject,
  onTaskCreated,
  onTaskUpdated,
  onTaskDeleted,
  onReconnected,
  onTaskAssigned,
  TaskEvent,
} from '@/services/taskSocketService';

import { onRefused, onSent } from '@/lib/outbox';

interface UseTaskUpdatesOptions {
  userId: string | undefined; // The userId property, which is either a string representing the user's ID or undefined if no user is logged in.
  projectIds?: string[]; // The projectIds property, which is an optional array of strings representing the IDs of the projects to join.
  onTaskChange?: (event: 'created' | 'updated' | 'deleted' | 'assigned', data: TaskEvent) => void; // The onTaskChange property, which is an optional callback function that will be triggered when a task event occurs, receiving the event type and task data as arguments.
}

/**
 * Hook that connects to the task socket and triggers a callback
 * whenever task data changes. Optionally joins specific project rooms.
 */
export function useTaskUpdates({ userId, projectIds, onTaskChange }: UseTaskUpdatesOptions) {
  const onTaskChangeRef = useRef(onTaskChange);
  onTaskChangeRef.current = onTaskChange;

  useEffect(() => {
    if (!userId) { return; }

    connectTaskSocket(userId);

    return () => {
      disconnectTaskSocket(); // Disconnects from the task socket, stopping the flow of task updates.
    };
  }, [userId]);

  // A plain string, so that a refreshed list with the same projects changes nothing.
  const projectKey = [...new Set(projectIds || [])].sort().join(',');

  useEffect(() => {
    if (!userId || !projectKey) { return; }
    const ids = projectKey.split(',');
    ids.forEach(joinProject);
    return () => ids.forEach(leaveProject);
  }, [userId, projectKey]);

  useEffect(() => {
    if (!userId) { return; }

    const unsubCreated = onTaskCreated((data) => {
      onTaskChangeRef.current?.('created', data);
    });

    const unsubUpdated = onTaskUpdated((data) => {
      onTaskChangeRef.current?.('updated', data);
    });

    const unsubDeleted = onTaskDeleted((data) => {
      onTaskChangeRef.current?.('deleted', data);
    });

    const unsubAssigned = onTaskAssigned((data) => {
      onTaskChangeRef.current?.('assigned', data);
    });

    // Changes made here without a connection, once they are sent or refused, and
    // whatever others did while there was no connection.
    const settled = (item: { kind: string; scope: string }) => {
      if (item.kind === 'task') { onTaskChangeRef.current?.('updated', { projectId: item.scope }); }
    };
    const unsubSent = onSent((item, _result, awaited) => { if (!awaited) { settled(item); } });
    const unsubRefused = onRefused(settled);
    const unsubReconnected = onReconnected(() => onTaskChangeRef.current?.('updated', { projectId: '' }));

    return () => {
      unsubSent();
      unsubRefused();
      unsubReconnected();
      unsubCreated();
      unsubUpdated();
      unsubDeleted();
      unsubAssigned();
    };
  }, [userId]);
}