const mongoose = require('mongoose');

const taskCommentSchema = new mongoose.Schema(
  {
    taskId: { type: mongoose.Schema.Types.ObjectId, ref: 'ProjectTask', required: true },
    authorId: { type: String, required: true },
    text: { type: String, required: true },
  },
  { timestamps: true, collection: 'taskcomments' }
);

taskCommentSchema.index({ taskId: 1, createdAt: 1 });

module.exports = mongoose.model('TaskComment', taskCommentSchema);
