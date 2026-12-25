const mongoose = require('mongoose');
const Activity = require('../models/Activity');
const { describePeople } = require('./peopleService');
const Team = require('../models/Team');
const { emit } = require('./notificationService');

/** Tells everyone in the team, and whoever it is about, that something changed. */
const tellTeam = async (teamId, actorId, targetId) => {
  const team = await Team.findOne({ _id: { $eq: String(teamId) } }).select('members pendingMembers').lean();
  const uids = new Set([...(team?.members || []), ...(team?.pendingMembers || []), actorId, targetId]);
  uids.forEach((uid) => uid && emit(uid, 'teams-changed', {}));
};

/**
 * Notes down something that happened in a team. A missing line in the activity
 * list must not stop the action itself, so problems are only logged.
 * @param {string} action e.g. "member-joined"
 * @param {{targetId?: string, detail?: string}} [about] the other person, or a new name
 */
const recordActivity = async (teamId, actorId, action, { targetId = null, detail = '' } = {}) => {
  if (mongoose.connection.readyState !== 1) return;
  try {
    await Activity.create({
      teamId: String(teamId),
      actorId,
      action,
      entityType: targetId ? 'member' : 'team',
      entityId: targetId || String(teamId),
      metadata: detail ? { detail: String(detail).slice(0, 200) } : {},
    });
    await tellTeam(teamId, actorId, targetId);
  } catch (error) {
    console.error('[TeamActivity] Could not record:', error);
  }
};

const listActivity = async (teamId, { limit = 50, before } = {}) => {
  const olderThan = before ? new Date(before) : null;
  const rows = await Activity.find({
    teamId: String(teamId),
    ...(olderThan && !Number.isNaN(+olderThan) ? { createdAt: { $lt: olderThan } } : {}),
  })
    .sort({ createdAt: -1 })
    .limit(Math.min(Math.max(Number(limit) || 50, 1), 100))
    .lean();
  const target = (row) => (row.entityType === 'member' ? row.entityId : null);
  const uids = [...new Set(rows.flatMap((row) => [row.actorId, target(row)]).filter(Boolean))];
  const people = new Map((await describePeople(uids)).map((person) => [person.uid, person]));
  return rows.map((row) => ({
    id: String(row._id),
    action: row.action,
    actor: people.get(row.actorId),
    target: people.get(target(row)) || null,
    detail: row.metadata?.detail || row.metadata?.title || '',
    createdAt: row.createdAt,
  }));
};

module.exports = { listActivity, recordActivity, tellTeam };
