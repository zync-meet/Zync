const express = require('express');
const mongoose = require('mongoose');
const verifyToken = require('../middleware/authMiddleware');
const chatService = require('../services/chatService');
const { handleErrors } = require('../utils/requestError');

const router = express.Router();

router.use(verifyToken, (req, res, next) => {
  if (mongoose.connection.readyState !== 1) return res.status(503).json({ message: 'Database not available' });
  next();
});

const answer = (action) =>
  handleErrors(async (req, res) => {
    res.json((await action(req.user.uid, req)) ?? { ok: true });
  });

router.get('/', answer((uid) => chatService.listChats(uid)));
router.get('/unread-count', answer(async (uid) => ({ count: await chatService.unreadCount(uid) })));
router.get('/search', answer((uid, { query }) => chatService.search(uid, query.q, query.chatId)));
router.get('/history/:chatId', answer((uid, { params, query }) => chatService.history(uid, params.chatId, query)));

router.post('/groups', answer((uid, { body }) => chatService.createGroup(uid, body)));

router.patch('/messages/:id', answer((uid, { params, body }) => chatService.edit(uid, params.id, body?.text)));
router.delete('/messages/:id', answer((uid, { params }) => chatService.remove(uid, params.id)));
router.post('/messages/:id/reactions', answer((uid, { params, body }) => chatService.react(uid, params.id, body?.emoji)));
router.post('/messages/:id/join', answer((uid, { params }) => chatService.joinProject(uid, params.id)));

router.get('/:chatId/files', answer((uid, { params }) => chatService.sharedFiles(uid, params.chatId)));
router.post('/:chatId/messages', answer((uid, { params, body }) => chatService.send(uid, params.chatId, body)));
router.post('/:chatId/read', answer((uid, { params }) => chatService.markRead(uid, params.chatId)));
router.post('/:chatId/clear', answer((uid, { params }) => chatService.clear(uid, params.chatId)));
router.patch('/:chatId', answer((uid, { params, body }) => chatService.renameGroup(uid, params.chatId, body?.name)));
router.post('/:chatId/members', answer((uid, { params, body }) => chatService.addMembers(uid, params.chatId, body?.uids)));
router.delete('/:chatId/members/:member', answer((uid, { params }) => chatService.removeMember(uid, params.chatId, params.member)));

module.exports = router;
