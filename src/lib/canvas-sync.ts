import * as Y from 'yjs';

/*
 * A canvas in a live document: every element is one entry of a map, so people
 * can work on different elements at once. For the same element the newer version
 * wins, by the rule Excalidraw itself uses.
 */

export interface CanvasElement {
  id: string;
  type: string;
  version: number;
  versionNonce: number;
  updated: number;
  isDeleted: boolean;
  text?: string;
}
export interface CanvasFile {
  id: string;
  dataURL: string;
  mimeType: string;
  created: number;
}

/** Marks our own changes, so they are not drawn again. */
export const LOCAL = Symbol('this canvas');
/** Everything added while offline is sent in one message, so all images together must fit in one. */
export const MAX_IMAGE_BYTES = 2 * 1024 * 1024;
export const MAX_IMAGES_BYTES = 3 * 1024 * 1024;
const KEEP_DELETED_MS = 24 * 60 * 60 * 1000;

export const elementsOf = (doc: Y.Doc) => doc.getMap<CanvasElement>('elements');
export const filesOf = (doc: Y.Doc) => doc.getMap<CanvasFile>('files');
export const settingsOf = (doc: Y.Doc) => doc.getMap<unknown>('canvas');

export const emptyCanvas = (): Uint8Array => {
  const doc = new Y.Doc();
  // Always the same change by the same "person", so two people who open it first do not differ.
  doc.clientID = 1;
  settingsOf(doc).set('format', 1);
  const update = Y.encodeStateAsUpdate(doc);
  doc.destroy();
  return update;
};

export const isNewer = (a: CanvasElement, b?: CanvasElement) =>
  !b || a.version > b.version || (a.version === b.version && a.versionNonce < b.versionNonce);

/** Saves what changed. @returns the number of changed elements */
export const pushElements = (doc: Y.Doc, elements: readonly CanvasElement[]): number => {
  const shared = elementsOf(doc);
  const changed = elements.filter((element) => isNewer(element, shared.get(element.id)));
  if (changed.length) {
    doc.transact(() => changed.forEach((element) => shared.set(element.id, structuredClone(element))), LOCAL);
  }
  return changed.length;
};

/**
 * Joining two drawings can give elements a new place in the order, which counts
 * as a change. Every device works that out alike, so it must not be sent: two
 * devices would answer each other's correction for ever.
 * Changes in place, because an element may be in the middle of being drawn.
 */
export const keepVersions = (doc: Y.Doc, joined: readonly CanvasElement[]) => {
  const shared = elementsOf(doc);
  joined.forEach((element) => {
    const known = shared.get(element.id);
    if (known && element.version > known.version) {
      Object.assign(element, { version: known.version, versionNonce: known.versionNonce });
    }
  });
};

/** Saves new images. @returns the ids of images that are too large */
export const pushFiles = (doc: Y.Doc, files: Record<string, CanvasFile>, used: Set<string>): string[] => {
  const shared = filesOf(doc);
  let total = [...shared.values()].reduce((sum, file) => sum + file.dataURL.length, 0);
  const refused: string[] = [];
  doc.transact(() => {
    Object.values(files).forEach((file) => {
      if (shared.has(file.id) || !used.has(file.id)) {return;}
      const size = file.dataURL.length;
      if (size > MAX_IMAGE_BYTES || total + size > MAX_IMAGES_BYTES) {
        refused.push(file.id);
        return;
      }
      total += size;
      shared.set(file.id, { id: file.id, dataURL: file.dataURL, mimeType: file.mimeType, created: file.created });
    });
  }, LOCAL);
  return refused;
};

/** Forgets elements deleted long ago and images nobody uses any more. */
export const tidy = (doc: Y.Doc, now = Date.now()) => {
  const elements = elementsOf(doc);
  const files = filesOf(doc);
  doc.transact(() => {
    elements.forEach((element, id) => {
      if (element.isDeleted && now - element.updated > KEEP_DELETED_MS) {elements.delete(id);}
    });
    const used = new Set([...elements.values()].map((element) => (element as { fileId?: string }).fileId));
    files.forEach((_file, id) => {
      if (!used.has(id)) {files.delete(id);}
    });
  }, LOCAL);
};

/** The words on a canvas, for searching notes. */
export const canvasText = (elements: Iterable<CanvasElement>) =>
  [...elements].filter((element) => !element.isDeleted && element.text).map((element) => element.text).join('\n').slice(0, 20000);
