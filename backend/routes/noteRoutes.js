const express = require('express');
const router = express.Router();
const { sendInternalError } = require('../utils/errorResponses');
const Note = require('../models/Note');
const noteDocStore = require('../services/noteDocStore');
const Folder = require('../models/Folder');
const verifyToken = require('../middleware/authMiddleware');
const { normalizeDoc, normalizeDocs } = require('../utils/normalize');
const { paginateArray, setPaginationHeaders } = require('../utils/pagination');
const User = require('../models/User');
const { sendZyncEmail } = require('../services/mailer');
const { getNoteSharedEmailHtml } = require('../utils/emailTemplates');
const { byEmail } = require('../utils/findByEmail');

const mongoose = require('mongoose');
const { notify } = require('../services/notificationService');
const { describePeople } = require('../services/peopleService');
const { accessChanged } = require('../services/noteAccessNews');
const {
  canEditWithLevel,
  combineLevels,
  getFolderAccessLevel,
  getNoteAccessLevel,
  resolveNoteLevel,
} = require('../utils/noteAccess');

const cleanRole = (role, fallback) =>
  role === undefined ? fallback : ['viewer', 'editor'].includes(role) ? role : null;

/** Safe to use inside a Mongo field path. */
const isUid = (uid) => typeof uid === 'string' && /^[^.$\s]{1,128}$/.test(uid);

const peopleWithRoles = async (roles) =>
  (await describePeople(Object.keys(roles))).map((person) => ({ ...person, role: roles[person.uid] }));

/** A note as one person sees it: pins are personal, so others' are not sent. */
const noteFor = (uid, note, extra = {}) => {
  const { pinnedBy = [], ...rest } = normalizeDoc(note);
  return { ...rest, isPinned: pinnedBy.includes(uid), ...extra };
};

/** A usable name, or null. */
const cleanName = (name, max) => (typeof name === 'string' && name.trim() && name.trim().length <= max ? name.trim() : null);

const folderFailed = (res, error) =>
  error.code === 11000 ? res.status(409).json({ error: 'You already have a folder with this name' }) : sendInternalError(res, error);

const canWriteInFolder = async (folderId, uid) => {
  if (!mongoose.isValidObjectId(folderId)) return false;
  return getFolderAccessLevel(await Folder.findById(String(folderId)).lean(), uid) === 'editor';
};

const notesIn = (folderId) => Note.distinct('_id', { folderId: String(folderId) });

const announceShare = async (ownerUid, uids, what, link) => {
  if (uids.length === 0) return;
  const [owner] = await describePeople([ownerUid]);
  await notify({ userIds: uids, type: 'note-shared', title: `${owner.name} shared ${what} with you`, link, actorId: ownerUid });
};

router.post('/folders', verifyToken, async (req, res) => {
  try {
    const { name, ownerId, parentId, type, projectId, color } = req.body;

    if (ownerId && ownerId !== req.user.uid) {
      return res
        .status(403)
        .json({ error: 'Unauthorized: Cannot create folder for another user' });
    }
    const cleaned = cleanName(name, 100);
    if (!cleaned) return res.status(400).json({ error: 'Give the folder a name of up to 100 characters' });
    const finalOwnerId = ownerId || req.user.uid;

    const folder = await Folder.create({
      name,
      ownerId: finalOwnerId,
      parentId: parentId || null,
      type: type || 'personal',
      projectId: projectId || null,
      color: color || '#FFFFFF',
    });

    res.status(201).json(normalizeDoc(folder.toObject()));
  } catch (error) {
    folderFailed(res, error);
  }
});

router.get('/folders', verifyToken, async (req, res) => {
  try {
    const userId = req.user.uid;

    const folders = await Folder.find({
      $or: [{ ownerId: userId }, { collaborators: userId }],
    })
      .sort({ createdAt: -1 })
      .lean();

    const { items, pagination } = paginateArray(
      normalizeDocs(folders),
      req.query
    );
    setPaginationHeaders(res, pagination);

    res.json(items);
  } catch (error) {
    sendInternalError(res, error);
  }
});

router.post('/folders/:id/share', verifyToken, async (req, res) => {
  try {
    const { collaboratorIds } = req.body;
    const role = cleanRole(req.body.role, 'viewer');
    if (!role || !Array.isArray(collaboratorIds) || collaboratorIds.some((uid) => typeof uid !== 'string')) {
      return res.status(400).json({ error: 'Invalid request' });
    }
    const folder = await Folder.findById(req.params.id).lean();
    if (!folder) return res.status(404).json({ error: 'Folder not found' });
    if (folder.ownerId !== req.user.uid) {
      return res.status(403).json({ error: 'Unauthorized: Only owner can share folder' });
    }
    // Only real accounts, so a uid is safe to use as a key below.
    const uids = (await User.distinct('uid', { uid: { $in: collaboratorIds } })).filter((uid) => uid !== folder.ownerId);
    const roles = Object.fromEntries(uids.map((uid) => [`collaboratorRoles.${uid}`, role]));
    const updated = await Folder.findByIdAndUpdate(
      folder._id,
      { $addToSet: { collaborators: { $each: uids } }, ...(uids.length ? { $set: roles } : {}) },
      { returnDocument: 'after', lean: true }
    );
    const added = uids.filter((uid) => !(folder.collaborators || []).includes(uid));
    announceShare(req.user.uid, added, `the folder "${folder.name}"`, '/dashboard/notes');
    accessChanged(await notesIn(folder._id));
    res.json(normalizeDoc(updated));
  } catch (error) {
    sendInternalError(res, error);
  }
});

router.get('/folders/:id/people', verifyToken, async (req, res) => {
  try {
    const folder = await Folder.findById(req.params.id).lean();
    if (!folder || !getFolderAccessLevel(folder, req.user.uid)) {
      return res.status(404).json({ error: 'Folder not found' });
    }
    const roles = { [folder.ownerId]: 'owner' };
    for (const uid of folder.collaborators || []) roles[uid] = getFolderAccessLevel(folder, uid);
    res.json(await peopleWithRoles(roles));
  } catch (error) {
    sendInternalError(res, error);
  }
});

router.put('/folders/:id', verifyToken, async (req, res) => {
  try {
    const { id } = req.params;
    const folder = await Folder.findById(id).lean();
    if (!folder) return res.status(404).json({ error: 'Folder not found' });
    if (folder.ownerId !== req.user.uid) {
      return res.status(403).json({ error: 'Unauthorized' });
    }

    // Allowlist: ownerId and collaborators must not be settable from the body.
    const updates = {};
    for (const field of ['name', 'color', 'parentId', 'type']) {
      if (req.body?.[field] !== undefined) updates[field] = req.body[field];
    }

    if (updates.name !== undefined) {
      updates.name = cleanName(updates.name, 100);
      if (!updates.name) return res.status(400).json({ error: 'Give the folder a name of up to 100 characters' });
    }
    const updated = await Folder.findByIdAndUpdate(
      id,
      { $set: updates },
      { returnDocument: 'after', lean: true }
    );
    res.json(normalizeDoc(updated));
  } catch (error) {
    folderFailed(res, error);
  }
});

router.delete('/folders/:id', verifyToken, async (req, res) => {
  try {
    const { id } = req.params;
    const folder = await Folder.findById(id).lean();
    if (!folder) return res.status(404).json({ error: 'Folder not found' });
    if (folder.ownerId !== req.user.uid) {
      return res
        .status(403)
        .json({ error: 'Unauthorized: Only owner can delete folder' });
    }

    const noteIds = await notesIn(id);
    await Note.deleteMany({ folderId: id, ownerId: folder.ownerId });
    // Notes other people wrote in here are theirs: they only leave the folder.
    await Note.updateMany({ folderId: id }, { $set: { folderId: null } });
    await Folder.findByIdAndDelete(id);
    accessChanged(noteIds);
    res.json({ message: 'Folder deleted successfully' });
  } catch (error) {
    sendInternalError(res, error);
  }
});

router.post('/folders/:id/unshare', verifyToken, async (req, res) => {
  try {
    const { userId } = req.body;
    if (!isUid(userId)) return res.status(400).json({ error: 'Invalid user' });
    const { id } = req.params;
    const folder = await Folder.findById(id).lean();
    if (!folder) return res.status(404).json({ error: 'Folder not found' });
    if (folder.ownerId !== req.user.uid) {
      return res.status(403).json({ error: 'Unauthorized' });
    }

    const updated = await Folder.findByIdAndUpdate(
      folder._id,
      { $pull: { collaborators: userId }, $unset: { [`collaboratorRoles.${userId}`]: 1 } },
      { returnDocument: 'after', lean: true }
    );
    accessChanged(await notesIn(folder._id));
    res.json(normalizeDoc(updated));
  } catch (error) {
    sendInternalError(res, error);
  }
});

router.post('/', verifyToken, async (req, res) => {
  try {
    const { title, content, ownerId, folderId, projectId } = req.body;

    if (ownerId && ownerId !== req.user.uid) {
      return res
        .status(403)
        .json({ error: 'Unauthorized: Cannot create note for another user' });
    }
    const finalOwnerId = ownerId || req.user.uid;

    if (folderId && !(await canWriteInFolder(folderId, req.user.uid))) {
      return res.status(403).json({ error: 'You can only read this folder' });
    }
    const note = await Note.create({
      title: cleanName(title, 200) || 'Untitled',
      kind: req.body.kind === 'canvas' ? 'canvas' : 'text',
      content: content || {},
      ownerId: finalOwnerId,
      folderId: folderId || null,
      projectId: projectId || null,
    });

    res.status(201).json(normalizeDoc(note.toObject()));
  } catch (error) {
    sendInternalError(res, error);
  }
});

router.get('/', verifyToken, async (req, res) => {
  try {
    const userId = req.user.uid;
    const { folderId } = req.query;

    if (folderId && typeof folderId !== 'string') {
      return res.status(400).json({ error: 'Invalid Folder ID format' });
    }

    let filter = {};

    if (folderId) {
      const folder = mongoose.isValidObjectId(folderId) ? await Folder.findOne({ _id: { $eq: folderId } }).lean() : null;
      if (!folder) {
        return res.status(404).json({ error: 'Folder not found' });
      }
      const isOwner = folder.ownerId === userId;
      const isCollaborator =
        folder.collaborators && folder.collaborators.includes(userId);
      if (!isOwner && !isCollaborator) {
        return res.status(403).json({ error: 'Access denied to this folder' });
      }
      filter = { folderId: String(folder._id) };
    } else {
      const sharedFolders = await Folder.find(
        { collaborators: userId },
        { _id: 1 }
      ).lean();
      const sharedFolderIds = sharedFolders.map((f) => f._id.toString());

      filter = {
        $or: [
          { ownerId: userId }, // Condition 1: Notes where the 'ownerId' matches the authenticated user's ID (personal notes).
          { folderId: { $in: sharedFolderIds } }, // Condition 2: Notes whose 'folderId' is present in the 'sharedFolderIds' array (notes within shared folders).
          { sharedWith: userId }, // Condition 3: Notes where the 'sharedWith' array contains the authenticated user's ID (notes explicitly shared with the user).
          { [`permissions.${userId}`]: { $exists: true } }, // Condition 4: Notes whose permissions map grants the user a role (note-level sharing).
        ],
      };
    }

    const notes = await Note.find(filter).select('-yjsState').sort({ updatedAt: -1 }).lean();
    const folderIds = [...new Set(notes.map((note) => note.folderId).filter((id) => mongoose.isValidObjectId(id)))];
    const folders = await Folder.find({ _id: { $in: folderIds } })
      .select('ownerId collaborators collaboratorRoles')
      .lean();
    const folderById = new Map(folders.map((folder) => [String(folder._id), folder]));
    const visible = notes.map((note) =>
      noteFor(userId, note, {
        myAccess: combineLevels(
          getNoteAccessLevel(note, userId),
          getFolderAccessLevel(folderById.get(String(note.folderId)), userId)
        ),
      })
    );

    const { items, pagination } = paginateArray(visible, req.query);
    setPaginationHeaders(res, pagination);

    res.json(items);
  } catch (error) {
    sendInternalError(res, error);
  }
});

router.get('/:id', verifyToken, async (req, res) => {
  try {
    const note = await Note.findById(req.params.id).select('-yjsState').lean();
    if (!note) return res.status(404).json({ error: 'Note not found' });
    const myAccess = await resolveNoteLevel(note, req.user.uid);
    if (!myAccess) return res.status(403).json({ error: 'Access denied' });
    res.json(noteFor(req.user.uid, note, { myAccess }));
  } catch (error) {
    sendInternalError(res, error);
  }
});

/** A copy for the person who asks, in no folder and shared with nobody. */
router.post('/:id/duplicate', verifyToken, async (req, res) => {
  try {
    const note = mongoose.isValidObjectId(req.params.id) && (await Note.findById(req.params.id).lean());
    if (!note || !(await resolveNoteLevel(note, req.user.uid))) return res.status(404).json({ error: 'Note not found' });
    const yjsState = await noteDocStore.snapshot(String(note._id));
    const copy = await Note.create({
      title: `${note.title || 'Untitled'} (Copy)`,
      kind: note.kind,
      content: note.content,
      ownerId: req.user.uid,
      ...(yjsState ? { yjsState, yjsVersion: 1 } : {}),
    });
    const { yjsState: _state, ...fields } = copy.toObject();
    res.status(201).json(noteFor(req.user.uid, fields, { myAccess: 'owner' }));
  } catch (error) {
    sendInternalError(res, error);
  }
});

router.get('/:id/people', verifyToken, async (req, res) => {
  try {
    const note = await Note.findById(req.params.id).select('ownerId permissions sharedWith folderId').lean();
    if (!note || !(await resolveNoteLevel(note, req.user.uid))) {
      return res.status(404).json({ error: 'Note not found' });
    }
    const roles = { [note.ownerId]: 'owner' };
    for (const uid of [...(note.sharedWith || []), ...Object.keys(note.permissions || {})]) {
      roles[uid] = getNoteAccessLevel(note, uid);
    }
    res.json(await peopleWithRoles(roles));
  } catch (error) {
    sendInternalError(res, error);
  }
});

router.put('/:id', verifyToken, async (req, res) => {
  try {
    const { title, content, folderId, permissions } = req.body;

    const note = await Note.findById(req.params.id).lean();
    if (!note) return res.status(404).json({ error: 'Note not found' });

    const accessLevel = await resolveNoteLevel(note, req.user.uid);
    if (!accessLevel) { // No access at all.
      return res.status(403).json({ error: 'Unauthorized' });
    }

    const isOwner = accessLevel === 'owner'; // True when the caller owns the note — required for permission changes.

    const updateData = {}; // Collects the fields to update.

    // Content edits (title/content/folder) require owner or editor access.
    if (canEditWithLevel(accessLevel)) {
      if (title !== undefined) updateData.title = typeof title === 'string' ? title.trim().slice(0, 200) || 'Untitled' : 'Untitled';
      if (content !== undefined) {
        // A note with a live document is edited through the socket; `content` is
        // only a copy written by the live editor. A page loaded before live
        // documents existed must not overwrite it with an old version.
        if (note.yjsVersion && req.body.fromLiveDoc !== true) {
          return res.status(409).json({ error: 'This page is out of date. Please refresh to edit this note.' });
        }
        updateData.content = content;
      }
      const target = folderId || null;
      if (folderId !== undefined && target !== (note.folderId || null)) {
        // Moving a note changes who can see it, so that is up to its owner.
        if (!isOwner) return res.status(403).json({ error: 'Only the note owner can move this note' });
        if (target && !(await canWriteInFolder(target, req.user.uid))) {
          return res.status(403).json({ error: 'You can only read this folder' });
        }
        updateData.folderId = target;
      }
    }

    // Permission changes are owner-only and validated (uid -> viewer|editor).
    if (permissions !== undefined) {
      if (!isOwner) {
        return res.status(403).json({ error: 'Only the note owner can change permissions' });
      }
      if (typeof permissions !== 'object' || permissions === null || Array.isArray(permissions)) {
        return res.status(400).json({ error: 'Invalid permissions object' });
      }
      const clean = {};
      for (const [uid, role] of Object.entries(permissions)) {
        if (role === 'viewer' || role === 'editor') clean[uid] = role;
      }
      updateData.permissions = clean;
    }

    if (typeof req.body.isPinned === 'boolean') {
      await Note.updateOne(
        { _id: note._id },
        { [req.body.isPinned ? '$addToSet' : '$pull']: { pinnedBy: req.user.uid } },
        { timestamps: false }
      );
    }

    if (Object.keys(updateData).length > 0) {
      await Note.findByIdAndUpdate(req.params.id, { $set: updateData }, { returnDocument: 'after', lean: true });
    }

    // Re-fetch so the response reflects any concurrent changes.
    if (updateData.folderId !== undefined || updateData.permissions) accessChanged([note._id]);
    const updatedNote = await Note.findById(req.params.id).lean();
    res.json(noteFor(req.user.uid, updatedNote, { myAccess: accessLevel }));
  } catch (error) {
    res.status(500).json({ error: 'Failed to update note' });
  }
});

router.post('/:id/share', verifyToken, async (req, res) => { // Invites a user (by email) to a note as an editor. Owner-only.
  try {
    const { email, userId } = req.body; // a team mate is picked by uid, anyone else by email
    const role = cleanRole(req.body.role, 'editor');
    if (!role) return res.status(400).json({ error: 'Invalid role' });
    if (!isUid(userId) && (typeof email !== 'string' || !email.includes('@'))) {
      return res.status(400).json({ error: 'A valid email address is required' });
    }

    const note = await Note.findById(req.params.id).lean();
    if (!note) return res.status(404).json({ error: 'Note not found' });
    if (note.ownerId !== req.user.uid) {
      return res.status(403).json({ error: 'Only the note owner can share' });
    }

    // Resolve the invitee's email to a uid (case-insensitive exact match).
    const invitee = await User.findOne(
      isUid(userId) ? { uid: userId } : byEmail(email)
    ).lean();
    if (!invitee) {
      return res.status(404).json({ error: 'Nobody with this confirmed email address uses Zync yet' });
    }

    if (invitee.uid === note.ownerId) {
      return res.status(400).json({ error: 'The note owner cannot be invited again' });
    }

    const isNew = !getNoteAccessLevel(note, invitee.uid);
    const updated = await Note.findByIdAndUpdate(
      note._id,
      { $set: { [`permissions.${invitee.uid}`]: role } },
      { returnDocument: 'after', lean: true }
    );
    accessChanged([note._id]);
    if (!isNew) return res.json(normalizeDoc(updated)); // only the role changed: nothing to announce
    announceShare(req.user.uid, [invitee.uid], `the note "${note.title || 'Untitled note'}"`, `/dashboard/notes?note=${note._id}`);

    // Notify the invitee (best-effort — a mailer misconfig must not fail the share).
    const ownerDoc = await User.findOne({ uid: note.ownerId }).lean();
    const ownerName = ownerDoc?.displayName || 'A teammate';
    sendZyncEmail(
      invitee.email,
      'You were invited to a shared note on Zync',
      getNoteSharedEmailHtml({
        noteTitle: note.title || 'Untitled note',
        ownerName,
        appUrl: process.env.FRONTEND_URL || '',
      }),
      `${ownerName} shared the note "${note.title || 'Untitled note'}" with you on Zync.`
    ).catch((err) => console.error('Failed to send note-share email:', err));

    res.json(normalizeDoc(updated));
  } catch (error) {
    res.status(500).json({ error: 'Failed to share note' });
  }
});

router.post('/:id/unshare', verifyToken, async (req, res) => {
  try {
    const { userId } = req.body;
    if (!isUid(userId)) return res.status(400).json({ error: 'userId is required' });

    const note = await Note.findById(req.params.id).lean();
    if (!note) return res.status(404).json({ error: 'Note not found' });
    if (note.ownerId !== req.user.uid) {
      return res.status(403).json({ error: 'Only the note owner can remove access' });
    }

    const updated = await Note.findByIdAndUpdate(
      note._id,
      { $unset: { [`permissions.${userId}`]: 1 }, $pull: { sharedWith: userId } },
      { returnDocument: 'after', lean: true }
    );

    accessChanged([note._id]);
    res.json(normalizeDoc(updated));
  } catch (error) {
    res.status(500).json({ error: 'Failed to update note sharing' });
  }
});

router.delete('/:id', verifyToken, async (req, res) => {
  try {
    const note = await Note.findById(req.params.id).lean();
    if (!note) return res.status(404).json({ error: 'Note not found' });

    if (note.ownerId !== req.user.uid) {
      return res
        .status(403)
        .json({ error: 'Unauthorized: Only owner can delete note' });
    }

    await Note.findByIdAndDelete(req.params.id);
    accessChanged([note._id]);
    res.json({ message: 'Note deleted successfully' });
  } catch (error) {
    sendInternalError(res, error);
  }
});

module.exports = router;