/**
 * The notification inbox: stores a notification, shows it live in open tabs and
 * sends it as a push. Callers never wait on, or fail because of, a notification.
 */
const mongoose = require('mongoose');
const Notification = require('../models/Notification');
const { sendPushNotification } = require('./pushNotificationService');

let namespace = null;

const userRoom = (uid) => `user:${uid}`;
const isDbReady = () => mongoose.connection.readyState === 1;

const toClient = (doc) => {
  const { _id, __v, ...rest } = doc;
  return { ...rest, id: String(_id) };
};

const attach = (io) => {
  namespace = io.of('/notifications');
  namespace.on('connection', (socket) => {
    const uid = socket.data.verifiedUid;
    if (!uid) {
      socket.disconnect();
      return;
    }
    socket.join(userRoom(uid));
  });
};

const emit = (uid, event, data) => namespace?.to(userRoom(uid)).emit(event, data);

const save = (userId, fields, groupKey) => {
  if (!groupKey) return Notification.create({ userId, ...fields }).then((doc) => doc.toObject());
  return Notification.findOneAndUpdate(
    { userId, groupKey, readAt: null },
    { $set: { ...fields, createdAt: new Date() }, $inc: { count: 1 } },
    { upsert: true, returnDocument: 'after', setDefaultsOnInsert: false, lean: true }
  );
};

/**
 * @param {object} n
 * @param {string[]} n.userIds  Recipients. The actor is always skipped.
 * @param {boolean|((uid: string) => boolean)} [n.push]  Whether to also send a push.
 */
const notify = async ({ userIds, type, title, body = '', link = null, actorId = null, groupKey = null, push = true }) => {
  if (!isDbReady()) return;
  const recipients = [...new Set((userIds || []).filter((uid) => uid && uid !== actorId))];
  const fields = {
    type,
    title: String(title).slice(0, 200),
    body: String(body || '').slice(0, 300),
    link,
    actorId,
  };
  await Promise.all(
    recipients.map(async (uid) => {
      try {
        emit(uid, 'notification', toClient(await save(uid, fields, groupKey)));
        const wantsPush = typeof push === 'function' ? push(uid) : push;
        if (wantsPush) {
          await sendPushNotification(uid, { title: fields.title, body: fields.body, data: { type, link: link || '' } });
        }
      } catch (err) {
        console.error('[Notifications] Could not notify:', err.message);
      }
    })
  );
};

/** Clears e.g. "new messages from X" once the chat itself was read. */
const markGroupRead = async (userId, groupKey) => {
  if (!isDbReady()) return;
  try {
    const result = await Notification.updateMany(
      { userId, groupKey, readAt: null },
      { $set: { readAt: new Date() } }
    );
    if (result.modifiedCount > 0) emit(userId, 'notifications-changed', {});
  } catch (err) {
    console.error('[Notifications] Could not mark as read:', err.message);
  }
};

module.exports = { attach, notify, markGroupRead, emit, toClient };
