const mongoose = require('mongoose');

const userSchema = new mongoose.Schema(
  {
    uid: { type: String, required: true, unique: true },
    email: { type: String, required: true, unique: true },
    // Not set for people who have not logged in since this was added.
    emailVerified: { type: Boolean },
    displayName: { type: String, default: 'User' },
    firstName: { type: String, default: null },
    lastName: { type: String, default: null },
    photoURL: { type: String, default: null },
    phoneNumber: { type: String, default: null },

    connections: { type: [String], default: [] },
    closeFriends: { type: [String], default: [] },

    chatRequests: { type: mongoose.Schema.Types.Mixed, default: [] },

    githubIntegration: { type: mongoose.Schema.Types.Mixed, default: null },
    googleIntegration: { type: mongoose.Schema.Types.Mixed, default: null },

    fcmTokens: {
      type: [
        {
          token: { type: String, required: true },
          platform: { type: String, default: 'web' },
          updatedAt: { type: Date, default: Date.now },
        },
      ],
      default: [],
    },

    isPhoneVerified: { type: Boolean, default: false },
    phoneVerificationCode: { type: String, default: null },
    phoneVerificationCodeExpires: { type: Date, default: null },

    deleteConfirmationCode: { type: String, default: null },
    deleteConfirmationExpires: { type: Date, default: null },

    status: { type: String, default: 'offline' },
    lastSeen: { type: Date, default: Date.now },

    timezone: { type: String, default: null },
    country: { type: String, default: null },
    countryCode: { type: String, default: null },
    city: { type: String, default: null },

    role: { type: String, default: 'user' },

    teamMemberships: { type: [String], default: [] },
    securityPin: { type: String, select: false },
    pinFailedAttempts: { type: Number, default: 0, select: false },
    pinLockedUntil: { type: Date, default: null, select: false },
    welcomeNotificationSent: { type: Boolean, default: false },
  },
  {
    timestamps: true,
    collection: 'users',
  }
);

userSchema.index({ displayName: 'text', firstName: 'text', lastName: 'text' });
userSchema.index({ 'githubIntegration.installationId': 1 }, { sparse: true }); // webhook user lookup
userSchema.index({ 'githubIntegration.username': 1 }, { sparse: true });

module.exports = mongoose.model('User', userSchema);
