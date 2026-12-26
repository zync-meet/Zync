const mongoose = require('mongoose');

const messageSchema = new mongoose.Schema(
  {
    chatId: { type: String, required: true, index: true },
    text: { type: String, default: null },
    senderId: { type: String, required: true },
    senderName: { type: String, default: 'User' },
    senderPhotoURL: { type: String, default: null },
    receiverId: { type: String, default: null },

    type: {
      type: String,
      enum: ['text', 'image', 'file', 'project-invite', 'request'],
      default: 'text',
    },
    fileUrl: { type: String, default: null },
    fileName: { type: String, default: null },
    fileSize: { type: Number, default: null },

    projectId: { type: String, default: null },
    projectName: { type: String, default: null },
    projectOwnerId: { type: String, default: null },

    // Made by the browser, so a message that is sent twice after a lost
    // connection is stored once.
    clientId: { type: String },
    replyTo: {
      type: { _id: false, id: String, senderId: String, senderName: String, text: String },
      default: undefined,
    },
    reactions: { type: [{ _id: false, emoji: String, users: [String] }], default: [] },
    inviteUsedAt: Date,
    editedAt: { type: Date, default: null },
    deletedAt: { type: Date, default: null },

    seen: { type: Boolean, default: false },
    seenAt: { type: Date, default: null },
    delivered: { type: Boolean, default: false },
    deliveredAt: { type: Date, default: null },
  },
  {
    timestamps: { createdAt: 'createdAt', updatedAt: false },
    collection: 'messages',
  }
);

messageSchema.index({ chatId: 1, createdAt: 1 });
messageSchema.index({ receiverId: 1, delivered: 1 });
messageSchema.index({ receiverId: 1, createdAt: -1 });
messageSchema.index({ receiverId: 1, seen: 1 }); // unread counts

messageSchema.index({ chatId: 1, createdAt: -1 });
messageSchema.index({ senderId: 1, createdAt: -1 });
messageSchema.index({ senderId: 1, clientId: 1 }, { unique: true, partialFilterExpression: { clientId: { $type: 'string' } } });

module.exports = mongoose.model('Message', messageSchema);
