/**
 * Turning a note's saved JSON into its first live (Yjs) document.
 */
import * as Y from 'yjs';
import { IndexeddbPersistence } from 'y-indexeddb';
import { BlockNoteEditor, type PartialBlock } from '@blocknote/core';
import { blocksToYDoc } from '@blocknote/core/yjs';

/** Name of the fragment the editor is bound to. */
export const NOTE_FRAGMENT = 'document';

const LOCAL_LOAD_TIMEOUT_MS = 3000;

/** Resolves once the browser's copy is loaded, or soon after if storage is blocked. */
export const localCopyLoaded = (persistence: IndexeddbPersistence): Promise<void> =>
  new Promise((resolve) => {
    // The package's typings leave out its event emitter.
    const events = persistence as unknown as {
      synced: boolean;
      once: (event: 'synced', callback: () => void) => void;
    };
    if (events.synced) { resolve(); return; }
    const timer = setTimeout(resolve, LOCAL_LOAD_TIMEOUT_MS);
    events.once('synced', () => {
      clearTimeout(timer);
      resolve();
    });
  });

/** Notes hold editor blocks, plain text (old mobile editor), or an empty object. */
export const toBlocks = (content: unknown): PartialBlock[] => {
  if (typeof content === 'string') {
    if (!content.trim()) { return []; }
    return content.split(/\r?\n/).map((line) => ({
      type: 'paragraph',
      content: line ? [{ type: 'text', text: line, styles: {} }] : [],
    }));
  }
  if (!Array.isArray(content)) { return []; }
  return content.filter((block) => block && typeof block === 'object') as PartialBlock[];
};

/** True when there is nothing a user would miss: no text and no media, at any depth. */
export const isBlank = (blocks: PartialBlock[]): boolean =>
  blocks.every((block) => {
    const { type, content, children } = block as {
      type?: string;
      content?: unknown;
      children?: PartialBlock[];
    };
    if (Array.isArray(children) && !isBlank(children)) { return false; }
    if (typeof content === 'string') { return !content.trim(); }
    if (Array.isArray(content)) {
      return content.every((item) => item?.type === 'text' && !item.text?.trim());
    }
    // No inline content: an image, file, table, divider... all worth keeping.
    return !type || type === 'paragraph';
  });

export const blocksToUpdate = (blocks: PartialBlock[]): Uint8Array => {
  const editor = BlockNoteEditor.create();
  const doc = blocksToYDoc(
    editor,
    blocks.length > 0 ? blocks : [{ type: 'paragraph' }],
    NOTE_FRAGMENT
  );
  const update = Y.encodeStateAsUpdate(doc);
  doc.destroy();
  return update;
};

/**
 * The copy that versions before server-side documents kept in this browser.
 * Returns null when there is none or it has no text. The database is left as it is.
 */
const readLegacyLocalCopy = async (noteId: string): Promise<Uint8Array | null> => {
  const name = `zync-note-${noteId}`;
  if (typeof indexedDB === 'undefined' || !indexedDB.databases) { return null; }
  const known = await indexedDB.databases();
  if (!known.some((db) => db.name === name)) { return null; }
  const doc = new Y.Doc();
  const persistence = new IndexeddbPersistence(name, doc);
  try {
    await localCopyLoaded(persistence);
    const text = doc.getXmlFragment(NOTE_FRAGMENT).toString().replace(/<[^>]*>/g, '');
    return text.trim() ? Y.encodeStateAsUpdate(doc) : null;
  } finally {
    await persistence.destroy();
    doc.destroy();
  }
};

/**
 * First document for a note. The saved version wins; if it is blank but this
 * browser still has text, an older bug probably overwrote the saved version
 * with an empty one, so bring the text back.
 */
export const createSeed = async (noteId: string, content: unknown): Promise<Uint8Array> => {
  const blocks = toBlocks(content);
  if (isBlank(blocks)) {
    const recovered = await readLegacyLocalCopy(noteId).catch(() => null);
    if (recovered) { return recovered; }
  }
  return blocksToUpdate(blocks);
};
