import Dexie, { type Table } from "dexie";

export interface UserData {
  id: string;
  email?: string;
  [key: string]: any;
}

export interface ProjectData {
  id: string;
  userId: string;
  [key: string]: any;
}

/** Something the person did that the server does not have yet. */
export interface OutboxItem {
  id?: number;
  uid: string;
  kind: 'message' | 'task' | 'note';
  /** The chat or project it belongs to. */
  scope: string;
  method: string;
  path: string;
  body: Record<string, any>;
  /** What it does to a task, to show it before it is sent. */
  task?: { action: 'create' | 'update' | 'delete' | 'comment'; id: string; stepId?: string | null };
  /** Only the newest item with the same key is sent. */
  key?: string;
  /** A file to upload first; its address is then put into the body. */
  file?: File;
  /** What it is, for messages to the person. */
  label: string;
  createdAt: string;
  attempts: number;
  /** Why the server refused it. It is not sent again unless the person asks. */
  error?: string;
}

export class ZyncAppDB extends Dexie {
  userData!: Table<UserData, string>;
  projectData!: Table<ProjectData, string>;
  outbox!: Table<OutboxItem, number>;
  /** The last answers of the server, for when it cannot be reached. */
  cache!: Table<{ id: string; uid: string; value: unknown }, string>;

  constructor() {
    super("zyncAppDB");
    this.version(1).stores({
      userData: "id, updatedAt",
      projectData: "id, userId, updatedAt",
    });
    this.version(2).stores({ outbox: "++id, uid, [uid+scope], [uid+key]", cache: "id, uid" });
  }
}

export const db = new ZyncAppDB();
