import { apiRequest } from '@/lib/api-request';
import { sendLater } from '@/lib/outbox';

export type ShareRole = 'viewer' | 'editor';

export interface SharePerson {
    uid: string;
    name: string;
    photoURL: string | null;
    role: ShareRole | 'owner';
}

export interface Folder {
    id: string;
    _id?: string;
    name: string;
    ownerId: string;
    parentId: string | null;
    type: 'personal' | 'team' | 'project';
    color: string;
    collaborators?: string[];
    collaboratorRoles?: Record<string, ShareRole>;
}

export interface Note {
    id: string;
    _id?: string;
    title: string;
    kind?: 'text' | 'canvas';
    content: any;
    ownerId: string;
    folderId: string | null;
    createdAt?: any;
    updatedAt: any;
    isPinned?: boolean;
    permissions?: Record<string, 'viewer' | 'editor' | 'owner'>;
    /** What the signed-in person may do with this note, directly or through its folder. */
    myAccess?: ShareRole | 'owner';
}

/** `fromLiveDoc`: the content is a copy of the live document; without it the server refuses to replace one. */
/** Also works without a connection: the newest value is kept on this device and sent later. */
export const updateNote = (id: string, data: Partial<Note> & { fromLiveDoc?: boolean }) =>
    sendLater({
        kind: 'note',
        scope: id,
        method: 'PUT',
        path: `/api/notes/${id}`,
        body: data,
        key: `note:${id}:${Object.keys(data).sort().join(',')}`,
        label: data.title || 'Note',
    });

type ShareTarget = { kind: 'note' | 'folder'; id: string };

const sharePath = ({ kind, id }: ShareTarget) => `/api/notes/${kind === 'folder' ? 'folders/' : ''}${id}`;

/** Everyone who can open this note or folder, the owner first. */
export const fetchSharePeople = (target: ShareTarget) => apiRequest<SharePerson[]>(`${sharePath(target)}/people`);

/** Gives somebody access, or changes the role they have. Notes also accept an email address. */
export const shareWith = (target: ShareTarget, who: { userId: string } | { email: string }, role: ShareRole) =>
    apiRequest(`${sharePath(target)}/share`, {
        method: 'POST',
        body: target.kind === 'folder' && 'userId' in who ? { collaboratorIds: [who.userId], role } : { ...who, role },
    });

export const removeShare = (target: ShareTarget, userId: string) =>
    apiRequest(`${sharePath(target)}/unshare`, { method: 'POST', body: { userId } });
