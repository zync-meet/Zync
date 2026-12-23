const mongoose = require('mongoose');

/** What one person has read, and hidden, in one chat. */
const chatStateSchema = new mongoose.Schema(
  {
    chatId: { type: String, required: true },
    userId: { type: String, required: true },
    readAt: { type: Date, default: null },
    clearedAt: { type: Date, default: null },
  },
  { collection: 'chatstates' }
);

chatStateSchema.index({ userId: 1, chatId: 1 }, { unique: true });
chatStateSchema.index({ chatId: 1 });

module.exports = mongoose.model('ChatState', chatStateSchema);
