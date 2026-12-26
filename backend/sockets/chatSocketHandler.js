const mongoose = require('mongoose');
const Message = require('../models/Message');
const chatService = require('../services/chatService');
const { verifySocketHandshake } = require('./socketAuth');
const { RequestError } = require('../utils/requestError');

const isDbReady = () => mongoose.connection.readyState === 1;
const CATCHUP_BATCH = 200;
const CATCHUP_MAX_BATCHES = 10;
const CHAT_CHECK_MS = 60 * 1000;

/** Marks what arrived while this person was away as delivered, and tells the senders. */
const catchUpDeliveries = async (uid) => {
  for (let batch = 0; batch < CATCHUP_MAX_BATCHES; batch += 1) {
    const waiting = await Message.find({ receiverId: uid, delivered: false })
      .select('_id senderId')
      .sort({ _id: 1 })
      .limit(CATCHUP_BATCH)
      .lean();
    if (waiting.length === 0) return;

    await Message.updateMany(
      { _id: { $in: waiting.map((message) => message._id) } },
      { $set: { delivered: true, deliveredAt: new Date() } }
    );
    for (const senderId of new Set(waiting.map((message) => message.senderId))) {
      const messageIds = waiting.filter((message) => message.senderId === senderId).map((message) => String(message._id));
      chatService.emit([senderId], 'message-delivered', { messageIds });
    }
    if (waiting.length < CATCHUP_BATCH) return;
  }
};

/** Live updates for chats. Everything that is stored goes through chatService. */
module.exports = (io) => {
  const chatNamespace = io.of('/chat');
  chatService.attach(chatNamespace);

  chatNamespace.on('connection', async (socket) => {
    const uid = await verifySocketHandshake(socket);
    if (!uid) {
      console.warn(`[ChatSocket] Unauthenticated connection rejected (${socket.id})`);
      socket.disconnect();
      return;
    }
    socket.join(uid);

    // Chats this person was allowed to open a moment ago, so that typing does
    // not ask the database for every key.
    const opened = new Map();
    const open = async (chatId) => {
      const known = opened.get(chatId);
      if (known && known.until > Date.now()) return known.chat;
      const chat = await chatService.openChat(uid, chatId);
      if (opened.size > 50) opened.clear();
      opened.set(chatId, { chat, until: Date.now() + CHAT_CHECK_MS });
      return chat;
    };

    socket.on('typing', async (payload) => {
      const { chatId, isTyping, name } = payload || {};
      if (!isDbReady()) return;
      try {
        const chat = await open(chatId);
        chatService.emit(chat.members.filter((member) => member !== uid), 'user-typing', {
          chatId,
          userId: uid,
          name: typeof name === 'string' ? name.slice(0, 80) : '',
          isTyping: Boolean(isTyping),
        });
      } catch {
        // Not their chat: nothing to tell anyone.
      }
    });

    // The web app sends messages over HTTP. This stays for other clients.
    socket.on('send-message', async (payload) => {
      try {
        if (!isDbReady()) throw new RequestError(503, 'Database not available');
        await chatService.send(uid, payload?.chatId, payload || {});
      } catch (error) {
        if (!(error instanceof RequestError)) console.error('[ChatSocket] send-message error:', error);
        socket.emit('chat-error', { error: error instanceof RequestError ? error.message : 'Failed to send message' });
      }
    });

    if (isDbReady()) {
      catchUpDeliveries(uid).catch((error) => console.error('[ChatSocket] delivery catch-up error:', error));
    }
  });
};
