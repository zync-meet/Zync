const express = require('express');
const { isValidObjectId } = require('mongoose');
const multer = require('multer');
const authMiddleware = require('../middleware/authMiddleware');
const Team = require('../models/Team');
const User = require('../models/User');
const chatFiles = require('../services/chatFiles');
const { openChat } = require('../services/chatService');
const { deleteCloudinaryAsset, uploadImageBuffer } = require('../services/cloudinaryService');
const { recordActivity } = require('../services/teamActivity');
const cache = require('../utils/cache');
const { optimizeImage } = require('../utils/imageOptimizer');
const { getRedisClient, isAvailable } = require('../utils/redisClient');
const { handleErrors, RequestError } = require('../utils/requestError');
const { canManageTeam } = require('../utils/teamAccess');

const router = express.Router();

const MAX_BYTES = 10 * 1024 * 1024;
const DAILY_UPLOAD_LIMIT = 50;

/** Nothing that a browser would run as a page, such as HTML or SVG. */
const PHOTO_TYPES = new Set(['image/png', 'image/jpeg', 'image/gif', 'image/webp']);
const FILE_TYPES = new Set([
  ...PHOTO_TYPES,
  'text/plain',
  'text/csv',
  'text/markdown',
  'application/pdf',
  'application/zip',
  'application/json',
  'application/msword',
  'application/vnd.ms-excel',
  'application/vnd.ms-powerpoint',
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  'application/vnd.openxmlformats-officedocument.presentationml.presentation',
]);

const accept = (types) =>
  multer({
    storage: multer.memoryStorage(),
    limits: { fileSize: MAX_BYTES },
    fileFilter: (req, file, done) =>
      types.has(file.mimetype) ? done(null, true) : done(new RequestError(400, 'File type not allowed')),
  }).single('file');

const countUpload = async (uid) => {
  if (!isAvailable()) return;
  const client = getRedisClient();
  const key = `zync:upload:user:${uid}:${new Date().toISOString().slice(0, 10)}`;
  const count = await client.incr(key).catch(() => 0);
  await client.expire(key, 24 * 60 * 60).catch(() => {});
  if (count > DAILY_UPLOAD_LIMIT) throw new RequestError(429, `Daily upload limit of ${DAILY_UPLOAD_LIMIT} reached`);
};

router.post('/', authMiddleware, accept(FILE_TYPES), handleErrors(async (req, res) => {
  if (!req.file) throw new RequestError(400, 'No file uploaded');
  await countUpload(req.user.uid);

  // Multer reads file names as latin1; browsers send UTF-8.
  const name = Buffer.from(req.file.originalname, 'latin1').toString('utf8').slice(0, 200);
  const file = await chatFiles.save({ buffer: req.file.buffer, name, contentType: req.file.mimetype, uid: req.user.uid });
  res.json({ fileUrl: file.url, originalname: name, size: file.size });
}));

const PHOTO_SIZE = 500;
/** Saves the new photo first. Only when `save` has worked the old one is deleted. */
const replacePhoto = async (file, folder, name, oldUrl, save) => {
  if (!file) throw new RequestError(400, 'No file uploaded');
  const picture = await optimizeImage(file.buffer, PHOTO_SIZE).catch(() => {
    throw new RequestError(400, 'This picture cannot be read. Please choose another one.');
  });
  const { secure_url: url } = await uploadImageBuffer(picture, folder, `${name}_${Date.now()}`);
  await save(url);
  if (oldUrl) await deleteCloudinaryAsset(oldUrl);
  return url;
};

router.post('/profile-photo', authMiddleware, accept(PHOTO_TYPES), handleErrors(async (req, res) => {
  const { uid } = req.user;
  const user = await User.findOne({ uid }).select('photoURL').lean();
  const photoURL = await replacePhoto(req.file, 'zync-profiles', `profile_${uid}`, user?.photoURL, (url) =>
    User.updateOne({ uid }, { $set: { photoURL: url } })
  );
  await cache.invalidate(`user:me:${uid}`);
  res.json({ photoURL });
}));

router.post('/team-photo/:teamId', authMiddleware, accept(PHOTO_TYPES), handleErrors(async (req, res) => {
  const { uid } = req.user;
  const { teamId } = req.params;
  const team = isValidObjectId(teamId) ? await Team.findById(teamId).lean() : null;
  if (!team) throw new RequestError(404, 'Team not found');
  if (!canManageTeam(team, uid)) throw new RequestError(403, 'Only the team owner or an admin can change the photo');

  const logoId = await replacePhoto(req.file, 'zync-teams', `team_${teamId}`, team.logoId, (url) =>
    Team.updateOne({ _id: team._id }, { $set: { logoId: url } })
  );
  await recordActivity(teamId, uid, 'photo-changed');
  const people = new Set([...(team.members || []), team.ownerId]);
  await cache.invalidate(`team:${teamId}`, ...[...people].map((member) => `user:me:${member}`));
  res.json({ logoId });
}));

/** Files of a chat: only for the people in it. */
router.get('/files/:id', authMiddleware, handleErrors(async (req, res) => {
  if (!/^[a-f0-9]{24}$/.test(req.params.id)) throw new RequestError(400, 'Invalid file');
  const file = await chatFiles.find(req.params.id);
  if (!file) throw new RequestError(404, 'File not found');
  const { uid, chatId, contentType } = file.metadata;
  if (uid !== req.user.uid) {
    if (!chatId) throw new RequestError(404, 'File not found');
    await openChat(req.user.uid, chatId);
  }
  const shownInBrowser = contentType.startsWith('image/') || contentType === 'application/pdf';
  res.set({
    'Content-Type': contentType,
    'Content-Length': String(file.length),
    'Content-Disposition': `${shownInBrowser ? 'inline' : 'attachment'}; filename*=UTF-8''${encodeURIComponent(file.filename)}`,
    'X-Content-Type-Options': 'nosniff',
    'Cache-Control': 'private, max-age=86400',
  });
  chatFiles.read(req.params.id).on('error', () => res.destroy()).pipe(res);
}));

router.use((error, req, res, next) => {
  if (error.code === 'LIMIT_FILE_SIZE') return res.status(413).json({ message: 'This file is larger than 10 MB.' });
  if (error instanceof multer.MulterError) return res.status(400).json({ message: error.message });
  if (error instanceof RequestError) return res.status(error.status).json({ message: error.message });
  return next(error);
});

module.exports = router;
