const { isShared } = require('../sockets/cluster');
const logger = require('../utils/logger');

let namespace = null;

/** Every open connection to these notes looks up again what its person may do. */
const recheckHere = (noteIds) => {
  for (const noteId of noteIds) {
    for (const socketId of namespace.adapter.rooms.get(noteId) || []) {
      namespace.sockets.get(socketId)?.recheckAccess?.(noteId)
        .catch((err) => logger.error('[NoteSocket] Access not checked:', err.message));
    }
  }
};

const setNamespace = (notesNamespace) => {
  namespace = notesNamespace;
  namespace.on('check-access', recheckHere);
};

/** Call this after sharing changed, so that it counts at once for people who have the note open. */
const accessChanged = (ids) => {
  if (!namespace || !ids.length) return;
  const noteIds = ids.map(String);
  recheckHere(noteIds);
  if (isShared()) namespace.serverSideEmit('check-access', noteIds);
};

module.exports = { accessChanged, setNamespace };
