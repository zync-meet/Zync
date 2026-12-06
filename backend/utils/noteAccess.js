/**
 * Single source of truth for note access levels, shared by the REST routes
 * (routes/noteRoutes.js) and the realtime socket layer (sockets/socketAccess.js)
 * so the two can never disagree about who may read or edit a note.
 */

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

module.exports = { getNoteAccessLevel, canEditWithLevel };
