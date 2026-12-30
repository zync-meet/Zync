import { apiRequest } from '@/lib/api-request';
import { cachedRequest } from '@/lib/cached-request';

export interface Meeting {
  id: string;
  title: string;
  description?: string | null;
  status: 'scheduled' | 'live' | 'ended' | 'cancelled';
  startTime: string;
  endTime?: string | null;
  meetLink: string;
  participants: { uid?: string; name?: string; status?: string }[];
  organizerName: string;
  organizerId: string;
}

export interface MeetingFields {
  title: string;
  description: string;
  startTime: string;
  endTime: string;
  participantIds: string[];
}

export const fetchMeetings = (uid: string) => cachedRequest<Meeting[]>('meetings', `/api/meet/user/${uid}`);

export const scheduleMeeting = (fields: MeetingFields) =>
  apiRequest<Meeting>('/api/meet/schedule', { method: 'POST', body: fields });

export const updateMeeting = (id: string, fields: MeetingFields) =>
  apiRequest<Meeting>(`/api/meet/${id}`, { method: 'PATCH', body: fields });

export const deleteMeeting = (id: string) => apiRequest(`/api/meet/${id}`, { method: 'DELETE' });

/** Starts a call now and invites people to it. */
export const startMeeting = (senderId: string, receiverIds: string[]) =>
  apiRequest<{ meetingUrl: string }>('/api/meet/invite', { method: 'POST', body: { senderId, receiverIds } });
