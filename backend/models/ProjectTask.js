const mongoose = require('mongoose');

const projectTaskSchema = new mongoose.Schema(
  {
    displayId: { type: String },
    title: { type: String, required: true },
    description: { type: String, default: null },
    status: { type: String, default: 'Ready' },

    /** Shown as TASK-<number>. Counts up per project, see services/taskService.js. */
    number: { type: Number },
    priority: { type: String, default: null },
    /** 'YYYY-MM-DD': a calendar day, so it does not shift between time zones. */
    dueDate: { type: String, default: null },
    labels: { type: [String], default: [] },
    /** Position within its board column. Tasks without one sort by creation time. */
    order: { type: Number },
    subtasks: {
      type: [{ title: { type: String, required: true }, done: { type: Boolean, default: false } }],
      default: [],
    },
    commentCount: { type: Number, default: 0 },

    assignedTo: { type: String, default: null },
    assignedUserIds: { type: [String], default: [] },
    assignedToName: { type: String, default: null },
    createdBy: { type: String, default: null },
    assignedBy: { type: String, default: null },

    commitCode: { type: String },
    commitMessage: { type: String, default: null },
    commitUrl: { type: String, default: null },
    commitAuthor: { type: String, default: null },
    commitTimestamp: { type: Date, default: null },

    repoIds: { type: [String], default: [] },

    githubBranchName: { type: String, default: null },
    completionCommitMessage: { type: String, default: null },
    githubPrUrl: { type: String, default: null },
    githubPrNumber: { type: Number, default: null },
    merged: { type: Boolean, default: false },
    // 'open', 'merged' or 'closed'. Empty on tasks linked before this was saved.
    githubPrState: { type: String, default: null },
    commits: {
      type: [
        {
          _id: false,
          sha: String,
          message: String,
          url: String,
          author: String,
          date: Date,
          // 'number' (TASK-12), 'branch' or 'ai'
          matchedBy: String,
        },
      ],
      default: [],
    },
    // "<project id>:<Issue number>". No default: the unique index would count empty values as equal.
    githubIssueKey: { type: String },
    githubIssueNumber: { type: Number },
    githubIssueUrl: { type: String },
    githubIssueUpdatedAt: { type: Date },
    // updated_at of the last change Zync itself made to the Issue
    githubIssuePushedAt: { type: Date },
    // Fields changed in Zync that GitHub does not have yet
    githubIssuePending: { type: [String], default: undefined },
    githubIssueError: { type: String },

    stepId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Step',
      required: true,
    },
  },
  {
    timestamps: true,
    collection: 'projecttasks',
  }
);

projectTaskSchema.index({ stepId: 1 });
projectTaskSchema.index({ title: 'text' });
projectTaskSchema.index({ assignedTo: 1 });
projectTaskSchema.index({ assignedUserIds: 1 });
projectTaskSchema.index({ status: 1 });
projectTaskSchema.index({ stepId: 1, dueDate: 1 });
projectTaskSchema.index({ githubBranchName: 1 }, { sparse: true }); // webhook branch lookups
projectTaskSchema.index({ displayId: 1 }, { unique: true, sparse: true });
projectTaskSchema.index({ githubIssueKey: 1 }, { unique: true, sparse: true });
projectTaskSchema.index({ commitCode: 1 }, { unique: true, sparse: true });

module.exports = mongoose.model('ProjectTask', projectTaskSchema);
