/**
 * Authorization helpers for the realtime (Socket.IO) layer.
 *
 * Authentication (who is this socket?) lives in ./socketAuth. This module
 * answers the second question: is that user ALLOWED to join this note room,
 * project room or chat? Rules mirror the REST routes exactly.
 *
 * All DB-backed checks FAIL CLOSED: if the database is unavailable or the id is
 * malformed the answer is "no access".
 */
const mongoose = require('mongoose');
const Note = require('../models/Note');
const Folder = require('../models/Folder');
const Project = require('../models/Project');
const { getNoteAccessLevel } = require('../utils/noteAccess');

const isDbReady = () => mongoose.connection.readyState === 1;
const isValidId = (id) =>
  typeof id === 'string' && id.length <= 64 && mongoose.Types.ObjectId.isValid(id);

/**
 * Access level for a note: 'owner' | 'editor' | 'viewer' | null.
 * Folder collaborators can read (matching GET /api/notes/:id) but not edit
 * (matching PUT /api/notes/:id), so they get 'viewer'.
 */
async function getNoteLevel(uid, noteId) {
  if (!uid || !isValidId(noteId) || !isDbReady()) return null;
  try {
    const note = await Note.findById(noteId)
      .select('ownerId permissions sharedWith folderId')
      .lean();
    if (!note) return null;
    const level = getNoteAccessLevel(note, uid);
    if (level) return level;
    if (note.folderId) {
      const folder = await Folder.findById(note.folderId)
        .select('ownerId collaborators')
        .lean();
      if (
        folder &&
        (folder.ownerId === uid ||
          (Array.isArray(folder.collaborators) && folder.collaborators.includes(uid)))
      ) {
        return 'viewer';
      }
    }
    return null;
  } catch (err) {
    console.error('[SocketAccess] note lookup failed:', err.message);
    return null;
  }
}

/** True if the user owns the project or is on its team (matches GET /api/projects/:id). */
async function canAccessProject(uid, projectId) {
  if (!uid || !isValidId(projectId) || !isDbReady()) return false;
  try {
    const project = await Project.findById(projectId).select('ownerUid team').lean();
    if (!project) return false;
    return (
      project.ownerUid === uid ||
      (Array.isArray(project.team) && project.team.includes(uid))
    );
  } catch (err) {
    console.error('[SocketAccess] project lookup failed:', err.message);
    return false;
  }
}

/**
 * Chat ids are "<uidA>_<uidB>" (same convention the REST history route uses).
 * A user may act on a chat only if their uid is one of its participants.
 */
const chatParticipants = (chatId) =>
  typeof chatId === 'string' && chatId.length <= 300 ? chatId.split('_') : [];

const isChatParticipant = (chatId, uid) => !!uid && chatParticipants(chatId).includes(uid);

/** Both the sender and the intended recipient must be participants of the chat. */
const isValidChatPair = (chatId, uid, otherUid) => {
  const parts = chatParticipants(chatId);
  return (
    typeof otherUid === 'string' &&
    !!otherUid &&
    parts.includes(uid) &&
    parts.includes(otherUid)
  );
};

module.exports = {
  getNoteLevel,
  canAccessProject,
  isChatParticipant,
  isValidChatPair,
  isValidId,
};
