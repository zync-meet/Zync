/**
 * Single source of truth for note access levels, shared by the REST routes
 * (routes/noteRoutes.js) and the realtime socket layer (sockets/socketAccess.js)
 * so the two can never disagree about who may read or edit a note.
 */

const mongoose = require('mongoose');
const Folder = require('../models/Folder');

/**
 * Resolve a user's access level for a note document.
 * @returns {'owner'|'editor'|'viewer'|null}
 */
const getNoteAccessLevel = (note, uid) => {
  if (!note || !uid) return null;
  if (note.ownerId === uid) return 'owner';
  const role = note.permissions && note.permissions[uid];
  if (role === 'editor' || role === 'viewer') return role;
  if (Array.isArray(note.sharedWith) && note.sharedWith.includes(uid)) return 'editor';
  return null;
};

/** True when the given access level may edit the note (owner or editor). */
const canEditWithLevel = (level) => level === 'owner' || level === 'editor';

/** What a folder gives this person on the notes inside: 'editor' | 'viewer' | null. */
const getFolderAccessLevel = (folder, uid) => {
  if (!folder || !uid) return null;
  if (folder.ownerId === uid) return 'editor';
  if (!(folder.collaborators || []).includes(uid)) return null;
  return folder.collaboratorRoles?.[uid] === 'editor' ? 'editor' : 'viewer';
};

/** The better of the note's own sharing and that of the folder it is in. */
const combineLevels = (noteLevel, folderLevel) =>
  canEditWithLevel(noteLevel) ? noteLevel : folderLevel === 'editor' ? 'editor' : noteLevel || folderLevel;

/** Access to a note, counting its folder. The one place REST and sockets both ask. */
const resolveNoteLevel = async (note, uid) => {
  const level = getNoteAccessLevel(note, uid);
  if (!note?.folderId || canEditWithLevel(level) || !mongoose.isValidObjectId(note.folderId)) return level;
  const folder = await Folder.findById(note.folderId).select('ownerId collaborators collaboratorRoles').lean();
  return combineLevels(level, getFolderAccessLevel(folder, uid));
};

module.exports = {
  canEditWithLevel,
  combineLevels,
  getFolderAccessLevel,
  getNoteAccessLevel,
  resolveNoteLevel,
};
