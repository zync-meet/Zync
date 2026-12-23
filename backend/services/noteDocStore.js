/**
 * Server copy of each note's live (Yjs) document.
 *
 * Every device used to keep only its own copy and save the whole note as JSON,
 * so a device with an old or empty copy could overwrite newer text. The server
 * now holds the document and merges edits into it. Merging a Yjs update twice,
 * or out of order, is harmless, so clients can always safely resend.
 *
 * Writes are batched for a moment. If the process dies before a batch is
 * written, the client still has the edit and resends it when it reconnects.
 */
const Y = require('yjs');
const Note = require('../models/Note');

const FLUSH_DELAY_MS = 1000;
const RETRY_DELAY_MS = 5000;
const MAX_WRITE_ATTEMPTS = 5;
// MongoDB rejects documents over 16 MB, and a note also stores its JSON copy.
const MAX_STATE_BYTES = 8 * 1024 * 1024;

/** noteId -> { pending: Uint8Array[], timer, queue: Promise } */
const entries = new Map();

const entryFor = (noteId) => {
  if (!entries.has(noteId)) {
    entries.set(noteId, { pending: [], timer: null, queue: Promise.resolve() });
  }
  return entries.get(noteId);
};

/** Run fn after all earlier work for this note, so reads and writes never interleave. */
const enqueue = (noteId, fn) => {
  const entry = entryFor(noteId);
  const run = entry.queue.then(() => fn(entry));
  const settled = run.catch(() => {});
  entry.queue = settled;
  settled.then(() => {
    if (entry.queue === settled && !entry.pending.length && !entry.timer) entries.delete(noteId);
  });
  return run;
};

/** Mongo returns a BSON Binary for lean() reads; Yjs needs plain bytes. */
const toBytes = (value) => {
  if (!value) return null;
  const bytes =
    value._bsontype === 'Binary' ? value.buffer.subarray(0, value.position) : value;
  return bytes.length ? new Uint8Array(bytes) : null;
};

const merge = (state, updates) => {
  const doc = new Y.Doc();
  try {
    if (state) Y.applyUpdate(doc, state);
    for (const update of updates) {
      try {
        Y.applyUpdate(doc, update);
      } catch (err) {
        console.warn('[NoteDocStore] Dropped a malformed update:', err.message);
      }
    }
    return Y.encodeStateAsUpdate(doc);
  } finally {
    doc.destroy();
  }
};

const read = (noteId) => Note.findById(noteId).select('+yjsState yjsVersion content').lean();

/**
 * Write only if nobody else wrote since we read (another server instance may).
 * Timestamps stay untouched: opening an old note must not mark it as edited.
 */
const writeState = async (noteId, version, state) => {
  const result = await Note.updateOne(
    { _id: noteId, yjsVersion: version ?? null },
    { $set: { yjsState: Buffer.from(state), yjsVersion: (version || 0) + 1 } },
    { timestamps: false }
  );
  return result.modifiedCount === 1;
};

const flushEntry = async (noteId, entry) => {
  clearTimeout(entry.timer);
  entry.timer = null;
  if (!entry.pending.length) return;
  const updates = entry.pending;
  entry.pending = [];
  try {
    for (let attempt = 0; attempt < MAX_WRITE_ATTEMPTS; attempt += 1) {
      const note = await read(noteId);
      const state = toBytes(note && note.yjsState);
      if (!state) return; // note deleted, or never initialised
      const next = merge(state, updates);
      if (next.length > MAX_STATE_BYTES) {
        console.error(`[NoteDocStore] Note ${noteId} is over the size limit; edits not stored`);
        return;
      }
      if (await writeState(noteId, note.yjsVersion, next)) return;
    }
    throw new Error('too many concurrent writers');
  } catch (err) {
    console.error(`[NoteDocStore] Could not store note ${noteId}, will retry:`, err.message);
    entry.pending = [...updates, ...entry.pending];
    schedule(noteId, entry, RETRY_DELAY_MS);
    throw err;
  }
};

function schedule(noteId, entry, delay) {
  if (entry.timer) return;
  entry.timer = setTimeout(() => {
    enqueue(noteId, (current) => flushEntry(noteId, current)).catch(() => {});
  }, delay);
  if (typeof entry.timer.unref === 'function') entry.timer.unref();
}

/**
 * Current document, including edits not written yet.
 * `state` is null for a note that has never been opened with the live editor;
 * its saved JSON `content` is returned so an editor can initialise it.
 */
const load = (noteId) =>
  enqueue(noteId, async (entry) => {
    await flushEntry(noteId, entry);
    const note = await read(noteId);
    if (!note) return null;
    const state = toBytes(note.yjsState);
    return state ? { state } : { state: null, content: note.content ?? null };
  });

/**
 * Initialise the document. Only the first caller wins and everybody gets the
 * winning state back: two clients each building a document from the same JSON
 * would otherwise duplicate the whole text when merged.
 */
const init = (noteId, update) =>
  enqueue(noteId, async () => {
    const seed = new Uint8Array(update);
    const check = new Y.Doc();
    Y.applyUpdate(check, seed); // throws if malformed
    const valid = check.getXmlFragment('document').length > 0 || check.getMap('canvas').size > 0;
    check.destroy();
    if (!valid) throw new Error('Empty initial document');

    const note = await read(noteId);
    if (!note) return null;
    const existing = toBytes(note.yjsState);
    if (existing) return { state: existing, created: false };
    if (await writeState(noteId, note.yjsVersion, seed)) return { state: seed, created: true };
    const winner = toBytes((await read(noteId))?.yjsState);
    if (!winner) throw new Error('Could not initialise note');
    return { state: winner, created: false };
  });

/** Queue an edit to be merged into the stored document. */
const append = (noteId, update) => {
  const entry = entryFor(noteId);
  entry.pending.push(new Uint8Array(update));
  schedule(noteId, entry, FLUSH_DELAY_MS);
};

/** Writes what is still waiting for one note. */
const flush = (noteId) =>
  entries.has(noteId) ? enqueue(noteId, (entry) => flushEntry(noteId, entry)) : Promise.resolve();

/** Write everything still pending (used on shutdown). */
const flushAll = () =>
  Promise.allSettled(
    [...entries.keys()].map((noteId) => enqueue(noteId, (entry) => flushEntry(noteId, entry)))
  );

/** A copy of the live document of a note, with every edit so far. */
const snapshot = async (noteId) => {
  const loaded = await load(noteId);
  return loaded?.state ? Buffer.from(loaded.state) : null;
};

module.exports = { snapshot, load, init, append, flush, flushAll };
