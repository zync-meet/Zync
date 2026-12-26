const mongoose = require('mongoose');

const projectSchema = new mongoose.Schema(
  {
    name: { type: String, required: true },
    description: { type: String, default: '' },

    ownerId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      required: true,
    },
    ownerUid: { type: String, required: true },

    team: { type: [String], default: [] },

    githubRepo: { type: String, default: null },
    githubRepoName: { type: String, default: null },
    githubRepoOwner: { type: String, default: null },
    /** The last task number handed out in this project. */
    taskCounter: { type: Number, default: 0 },
    // Set when GitHub stops returning the repo (deleted, or access lost).
    githubDisconnectedAt: { type: Date, default: null },
    githubIssueSync: { type: Boolean, default: false },
    // False when GitHub does not tell Zync about Issues, so only "Sync now" brings news
    githubIssueLive: { type: Boolean, default: true },
    githubIssuesSyncedAt: { type: Date, default: null },
    // Issues whose task was deleted in Zync: they must not come back
    githubIssuesIgnored: { type: [Number], default: [] },
    githubRepoIds: { type: [String], default: [] },

    architecture: { type: mongoose.Schema.Types.Mixed, default: null },
    architectureCacheKey: { type: String, default: null },
    architectureAnalyzedAt: { type: Date, default: null },

    meetLink: { type: String, default: null },

    isTrackingActive: { type: Boolean, default: false },

    lastWebhookEventAt: { type: Date, default: null },
    lastWebhookCommitCount: { type: Number, default: 0 },
    lastWebhookCommitShas: { type: [String], default: [] },
    lastWebhookChangedFiles: { type: [String], default: [] },
    lastWebhookPusher: { type: String, default: null },
    lastWebhookDeliveryId: { type: String, default: null },
    lastWebhookAiSummary: { type: String, default: null },
    lastWebhookAiTaskMentions: { type: Number, default: 0 },
    lastWebhookAiAnalyzedCommits: { type: Number, default: 0 },
  },
  {
    timestamps: true,
    collection: 'projects',
  }
);

projectSchema.index({ ownerId: 1 });
projectSchema.index({ ownerUid: 1 });
projectSchema.index({ team: 1 });
projectSchema.index({ githubRepoOwner: 1, githubRepoName: 1 }); // webhook hot path
projectSchema.index({ githubRepoIds: 1 }); // webhook hot path

module.exports = mongoose.model('Project', projectSchema);
