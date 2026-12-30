const mongoose = require('mongoose');

const KEEP_SECONDS = 90 * 24 * 60 * 60;

const notificationSchema = new mongoose.Schema(
  {
    userId: { type: String, required: true },
    type: { type: String, required: true },
    title: { type: String, required: true },
    body: { type: String, default: '' },
    /** In-app path to open, e.g. /dashboard/tasks?task=<id>. */
    link: { type: String, default: null },
    actorId: { type: String, default: null },
    /** Unread notifications with the same key are merged into one (chat messages). */
    groupKey: { type: String, default: null },
    count: { type: Number, default: 1 },
    readAt: { type: Date, default: null },
    // Set by the service, not `timestamps`: a merged notification moves to the top again.
    createdAt: { type: Date, default: Date.now },
  },
  { collection: 'notifications' }
);

notificationSchema.index({ userId: 1, createdAt: -1 });
notificationSchema.index({ userId: 1, readAt: 1 });
notificationSchema.index({ createdAt: 1 }, { expireAfterSeconds: KEEP_SECONDS });

module.exports = mongoose.model('Notification', notificationSchema);
