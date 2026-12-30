/**
 * Files sent in chats. They are kept in the database (GridFS), so they stay
 * after a restart and every server can hand them out.
 */
const mongoose = require('mongoose');
const { RequestError } = require('../utils/requestError');

const URL = /^\/api\/upload\/files\/([a-f0-9]{24})$/;
const UNSENT_KEPT_MS = 24 * 60 * 60 * 1000;

const storageLimit = () => (Number(process.env.CHAT_STORAGE_LIMIT_MB) || 300) * 1024 * 1024;
const collection = () => mongoose.connection.db.collection('chatfiles.files');
const bucket = () => new mongoose.mongo.GridFSBucket(mongoose.connection.db, { bucketName: 'chatfiles' });
const idIn = (url) => {
  const id = URL.exec(url || '')?.[1];
  return id ? new mongoose.mongo.ObjectId(id) : null;
};

const save = async ({ buffer, name, contentType, uid }) => {
  const [total] = await collection().aggregate([{ $group: { _id: null, size: { $sum: '$length' } } }]).toArray();
  if ((total?.size || 0) + buffer.length > storageLimit()) {
    throw new RequestError(507, 'The file storage of this Zync server is full');
  }
  const stream = bucket().openUploadStream(name, { metadata: { uid, contentType, chatId: null } });
  await new Promise((resolve, reject) => {
    stream.once('error', reject);
    stream.once('finish', resolve);
    stream.end(buffer);
  });
  return { url: `/api/upload/files/${stream.id}`, name, size: buffer.length };
};

const find = (id) => collection().findOne({ _id: new mongoose.mongo.ObjectId(id) });
const read = (id) => bucket().openDownloadStream(new mongoose.mongo.ObjectId(id));

/** Ties an uploaded file to the chat it is sent in. Only the uploader can send it, and only once. */
const attach = async (url, uid, chatId) => {
  const _id = idIn(url);
  const file = _id && (await collection().findOneAndUpdate(
    { _id, 'metadata.uid': uid, 'metadata.chatId': { $in: [null, chatId] } },
    { $set: { 'metadata.chatId': chatId } }
  ));
  if (!file) throw new RequestError(400, 'Upload the file again');
  return { url, name: file.filename, size: file.length };
};

const removeWhere = async (filter) => {
  for (const { _id } of await collection().find(filter).project({ _id: 1 }).toArray()) {
    await bucket().delete(_id).catch((error) => console.warn('[ChatFiles] Could not delete a file:', error.message));
  }
};
const remove = async (url) => {
  const _id = idIn(url);
  if (_id) await removeWhere({ _id });
};
const removeOfChats = (chatIds) => removeWhere({ 'metadata.chatId': { $in: chatIds } });
/** Files that were uploaded but never sent. */
const removeUnsent = (uid = null) =>
  removeWhere({
    'metadata.chatId': null,
    ...(uid ? { 'metadata.uid': uid } : { uploadDate: { $lt: new Date(Date.now() - UNSENT_KEPT_MS) } }),
  });

const startCleanup = () => {
  const timer = setInterval(() => {
    if (mongoose.connection.readyState !== 1) return;
    removeUnsent().catch((error) => console.warn('[ChatFiles] Cleanup failed:', error.message));
  }, 60 * 60 * 1000);
  timer.unref();
};

module.exports = { attach, find, read, remove, removeOfChats, removeUnsent, save, startCleanup };
