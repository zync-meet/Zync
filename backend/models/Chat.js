const mongoose = require('mongoose');

/**
 * A chat with more than two people. Two people talk without a record here: the
 * id of their chat is made of their two uids.
 *
 * The people in a project's chat are the people in the project, so `members`
 * is only used by groups.
 */
const chatSchema = new mongoose.Schema(
  {
    type: { type: String, enum: ['group', 'project'], default: 'group' },
    name: { type: String, default: null },
    ownerId: { type: String, default: null },
    members: { type: [String], default: [] },
  },
  { timestamps: true, collection: 'chats' }
);

chatSchema.index({ members: 1 });

module.exports = mongoose.model('Chat', chatSchema);
