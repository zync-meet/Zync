const express = require('express');
const mongoose = require('mongoose');
const verifyToken = require('../middleware/authMiddleware');
const Notification = require('../models/Notification');
const { emit, toClient } = require('../services/notificationService');
const { sendInternalError } = require('../utils/errorResponses');

const router = express.Router();
const PAGE_SIZE = 30;

router.get('/', verifyToken, async (req, res) => {
  try {
    const userId = req.user.uid;
    const filter = { userId };
    const before = new Date(String(req.query.before || ''));
    if (!Number.isNaN(before.getTime())) filter.createdAt = { $lt: before };
    const [items, unread] = await Promise.all([
      Notification.find(filter).sort({ createdAt: -1 }).limit(PAGE_SIZE).lean(),
      Notification.countDocuments({ userId, readAt: null }),
    ]);
    res.json({ items: items.map(toClient), unread, hasMore: items.length === PAGE_SIZE });
  } catch (error) {
    sendInternalError(res, error, 'Could not load notifications');
  }
});

/** Body: { ids: [...] } or { all: true }. */
router.post('/read', verifyToken, async (req, res) => {
  try {
    const userId = req.user.uid;
    const filter = { userId, readAt: null };
    if (req.body?.all !== true) {
      const ids = Array.isArray(req.body?.ids) ? req.body.ids : [];
      const valid = ids.filter((id) => typeof id === 'string' && mongoose.isValidObjectId(id));
      if (valid.length === 0) return res.status(400).json({ message: 'ids or all is required' });
      filter._id = { $in: valid.slice(0, 200) };
    }
    await Notification.updateMany(filter, { $set: { readAt: new Date() } });
    emit(userId, 'notifications-changed', {});
    res.json({ unread: await Notification.countDocuments({ userId, readAt: null }) });
  } catch (error) {
    sendInternalError(res, error, 'Could not update notifications');
  }
});

module.exports = router;
