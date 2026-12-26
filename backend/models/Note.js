const mongoose = require('mongoose');

const noteSchema = new mongoose.Schema(
  {
    title:   { type: String, default: 'Untitled' },
    // A canvas is a drawing; it is shared, moved and synced exactly like a text note.
    kind:    { type: String, enum: ['text', 'canvas'], default: 'text' },
    content: { type: mongoose.Schema.Types.Mixed, default: null },

    ownerId:    { type: String, required: true },
    folderId:   { type: String, default: null },
    projectId:  { type: String, default: null },
    sharedWith: { type: [String], default: [] },
    // Per-user roles for note-level sharing: { [uid]: 'viewer' | 'editor' | 'owner' }.
    // 'owner' is implicit for ownerId and not stored here.
    permissions: { type: mongoose.Schema.Types.Mixed, default: {} },
    // Who pinned this note for themselves.
    pinnedBy: { type: [String], default: [] },

    yjsState: { type: Buffer, default: null, select: false },
    // Set once the note has a live document; `content` is then only a copy of it.
    yjsVersion: { type: Number },
  },
  {
    timestamps: true,
    collection: 'notes',
  }
);

noteSchema.index({ ownerId: 1 });
noteSchema.index({ folderId: 1 });
noteSchema.index({ sharedWith: 1 });
noteSchema.index({ ownerId: 1, updatedAt: -1 }); // notes list sort

module.exports = mongoose.model('Note', noteSchema);
