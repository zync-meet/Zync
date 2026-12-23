const crypto = require('crypto');
const mongoose = require('mongoose');
const Activity = require('../models/Activity');
const Team = require('../models/Team');
const User = require('../models/User');
const teamSync = require('./teamFirebaseSync');
const { deleteCloudinaryAsset } = require('./cloudinaryService');
const { sendZyncEmail } = require('./mailer');
const { notify } = require('./notificationService');
const { checkPin } = require('./securityPin');
const { listActivity, recordActivity } = require('./teamActivity');
const cache = require('../utils/cache');
const { escapeHtml } = require('../utils/emailTemplates');
const { normalizeDoc, normalizeDocs } = require('../utils/normalize');
const { RequestError } = require('../utils/requestError');
const { canManageTeam, isTeamMember } = require('../utils/teamAccess');

/*
 * Who may do what:
 *   member  see the team, share the invite code, leave
 *   admin   also accept and decline requests, invite by email, remove ordinary
 *           members, change the name and photo, see the activity
 *   owner   also choose admins, hand the team over, delete it
 */

const TEAM_LINK = '/dashboard/people';
const AFTER = { returnDocument: 'after', lean: true };

/** The Firestore copy only helps the app update live; the action stands without it. */
const sync = async (label, action) => {
  try {
    await action();
  } catch (error) {
    console.error(`[TeamSync] ${label} failed:`, error?.message || error);
  }
};
const refreshPeople = (...uids) => cache.invalidate(...new Set(uids.flat().map((uid) => `user:me:${uid}`)));

const find = async (teamId) => {
  const team = mongoose.isValidObjectId(teamId) ? await Team.findById(teamId).lean() : null;
  if (!team) throw new RequestError(404, 'Team not found');
  return team;
};
const findAs = async (teamId, uid, allowed, message) => {
  const team = await find(teamId);
  if (!allowed(team, uid)) throw new RequestError(403, message);
  return team;
};
const asMember = (teamId, uid) => findAs(teamId, uid, isTeamMember, 'You are not a member of this team');
const asAdmin = (teamId, uid) => findAs(teamId, uid, canManageTeam, 'Only the team owner or an admin can do this');
const asOwner = (teamId, uid) =>
  findAs(teamId, uid, (team) => team.ownerId === uid, 'Only the team owner can do this');

/** Applies a change only while the team still looks as it did when it was checked. */
const change = async (filter, update) => {
  const team = await Team.findOneAndUpdate(filter, update, AFTER);
  if (!team) throw new RequestError(409, 'The team changed meanwhile. Reload and try again.');
  return team;
};

const cleanName = (value) => {
  const name = typeof value === 'string' ? value.trim() : '';
  if (!name) throw new RequestError(400, 'Team name is required');
  if (name.length > 80) throw new RequestError(400, 'Team name must be 80 characters or fewer');
  return name;
};
const requireUid = (value) => {
  if (typeof value !== 'string' || !value) throw new RequestError(400, 'Choose a person');
  return value;
};
const nameOf = (user) => user?.displayName || user?.email?.split('@')[0] || 'A colleague';

const newInviteCode = async () => {
  for (;;) {
    const code = String(crypto.randomInt(100000, 1000000));
    if (!(await Team.exists({ inviteCode: code }))) return code;
  }
};

/** @returns {Promise<boolean>} whether the email was sent */
const emailInvite = async (email, team, inviterName) => {
  if (typeof email !== 'string' || !/^[^\s@,]+@[^\s@,]+\.[^\s@,]+$/.test(email.trim())) return false;
  try {
    const result = await sendZyncEmail(
      email.trim(),
      `You're invited to join ${team.name} on ZYNC!`,
      `
        <h2>Team Invitation</h2>
        <p>${escapeHtml(inviterName)} has invited you to join the <strong>${escapeHtml(team.name)}</strong> team.</p>
        <p><strong>Invite Code: ${team.inviteCode}</strong></p>
        <p>Login to ZYNC and enter this code to join the team.</p>
      `,
      `${inviterName} has invited you to join ${team.name}. Invite Code: ${team.inviteCode}`
    );
    return Boolean(result);
  } catch (error) {
    console.error('Failed to send team invite:', error.message);
    return false;
  }
};

const listOwned = async (uid) => normalizeDocs(await Team.find({ ownerId: uid }).lean());
const listMine = async (uid) => normalizeDocs(await Team.find({ members: uid }).lean());

const create = async (uid, { name, type, initialInvites }) => {
  const title = cleanName(name);
  const user = await User.findOne({ uid }).lean();
  if (!user) throw new RequestError(404, 'User not found');
  const saved = await Team.create({
    name: title,
    type: typeof type === 'string' && type ? type.slice(0, 40) : 'Other',
    inviteCode: await newInviteCode(),
    ownerId: uid,
    members: [uid],
  });
  const team = normalizeDoc(saved.toObject());
  await User.updateOne({ uid }, { $addToSet: { teamMemberships: team.id } });
  await refreshPeople(uid);
  await sync('create', () => teamSync.upsertTeamSnapshot(team));
  await recordActivity(team.id, uid, 'team-created');

  const emails = Array.isArray(initialInvites)
    ? [...new Set(initialInvites.filter((email) => typeof email === 'string' && email.trim()))].slice(0, 50)
    : [];
  const sent = await Promise.all(emails.map((email) => emailInvite(email, team, nameOf(user))));
  return { ...team, failedInvites: emails.filter((_, index) => !sent[index]) };
};

/** Asks to join. The owner and the admins decide. */
const requestToJoin = async (uid, inviteCode) => {
  if (!inviteCode) throw new RequestError(400, 'Invite code is required');
  const team = await Team.findOne({ inviteCode: String(inviteCode) }).lean();
  if (!team) throw new RequestError(404, 'Team not found with this code');
  if (isTeamMember(team, uid)) throw new RequestError(400, 'User already in this team');
  if (team.pendingMembers?.includes(uid)) throw new RequestError(400, 'Join request already pending');
  const user = await User.findOne({ uid }).lean();
  if (!user) throw new RequestError(404, 'User not found');
  await Team.updateOne({ _id: team._id }, { $addToSet: { pendingMembers: uid } });
  notify({
    userIds: [team.ownerId, ...(team.admins || [])],
    type: 'team-request',
    title: `${user.displayName || user.email} wants to join ${team.name}`,
    link: TEAM_LINK,
    actorId: uid,
  });
  return { id: String(team._id), name: team.name, status: 'pending' };
};

const acceptMember = async (teamId, uid, value) => {
  const member = requireUid(value);
  await asAdmin(teamId, uid);
  const team = await Team.findOneAndUpdate(
    { _id: teamId, pendingMembers: member },
    { $pull: { pendingMembers: member }, $addToSet: { members: member } },
    AFTER
  );
  if (!team) throw new RequestError(400, 'User is not in pending requests');
  await User.updateOne({ uid: member }, { $addToSet: { teamMemberships: String(teamId) } });
  await refreshPeople(member);
  await sync('accept', () => teamSync.upsertTeamSnapshot(team));
  await recordActivity(teamId, uid, 'member-accepted', { targetId: member });
  notify({ userIds: [member], type: 'team-joined', title: `You are now in ${team.name}`, link: TEAM_LINK, actorId: uid });
  return normalizeDoc(team);
};

const declineMember = async (teamId, uid, value) => {
  const member = requireUid(value);
  await asAdmin(teamId, uid);
  const team = await Team.findOneAndUpdate(
    { _id: teamId, pendingMembers: member },
    { $pull: { pendingMembers: member } },
    AFTER
  );
  if (!team) throw new RequestError(400, 'User is not in pending requests');
  await sync('decline', () => teamSync.upsertTeamSnapshot(team));
  await recordActivity(teamId, uid, 'request-declined', { targetId: member });
  notify({
    userIds: [member],
    type: 'team-request',
    title: `Your request to join ${team.name} was declined`,
    link: TEAM_LINK,
    actorId: uid,
  });
  return normalizeDoc(team);
};

const dropMember = async (team, member) => {
  await User.updateOne({ uid: member }, { $pull: { teamMemberships: String(team._id) } });
  await refreshPeople(member, team.members);
  await sync('remove', () => teamSync.removeMemberFromTeam(String(team._id), member));
  await sync('remove', () => teamSync.upsertTeamSnapshot(team));
};

const removeMember = async (teamId, uid, member) => {
  const team = await asAdmin(teamId, uid);
  if (member === team.ownerId) {
    throw new RequestError(400, 'Cannot remove the owner. Delete the team instead.');
  }
  if (!team.members.includes(member)) throw new RequestError(400, 'This person is not in the team');
  if (member === uid) throw new RequestError(400, 'To go yourself, leave the team');
  const byOwner = team.ownerId === uid;
  if (!byOwner && team.admins?.includes(member)) {
    throw new RequestError(403, 'Only the team owner can remove an admin');
  }
  const after = await change(
    { _id: teamId, ownerId: team.ownerId, ...(byOwner ? {} : { admins: { $eq: uid, $ne: member } }) },
    { $pull: { members: member, admins: member } }
  );
  await dropMember(after, member);
  await recordActivity(teamId, uid, 'member-removed', { targetId: member });
  notify({ userIds: [member], type: 'team-joined', title: `You were removed from ${team.name}`, link: TEAM_LINK, actorId: uid });
};

const leave = async (teamId, uid) => {
  const team = await find(teamId);
  if (team.ownerId === uid) {
    throw new RequestError(400, 'The owner cannot leave the team. Transfer ownership or delete the team instead.');
  }
  if (!team.members.includes(uid)) throw new RequestError(400, 'You are not a member of this team');
  const after = await change({ _id: teamId, ownerId: { $ne: uid } }, { $pull: { members: uid, admins: uid } });
  await dropMember(after, uid);
  await recordActivity(teamId, uid, 'member-left');
};

const invite = async (uid, { email, teamId }) => {
  if (!email) throw new RequestError(400, 'Email is required');
  const team = await asAdmin(teamId, uid);
  const user = await User.findOne({ uid }).lean();
  if (!(await emailInvite(email, team, nameOf(user)))) {
    throw new RequestError(502, 'Could not send the email. Share the invite code with them instead.');
  }
  await recordActivity(teamId, uid, 'invite-sent');
};

const details = async (teamId, uid) => {
  const team = await asMember(teamId, uid);
  const mayManage = canManageTeam(team, uid);
  const pending = mayManage ? team.pendingMembers || [] : [];
  const users = await User.find({ uid: { $in: [...team.members, ...pending] } }).lean();
  const byUid = new Map(users.map((user) => [user.uid, user]));
  const describe = (member) => {
    const user = byUid.get(member);
    return {
      uid: member,
      displayName: user?.displayName || user?.email?.split('@')[0] || 'Unknown User',
      email: user?.email || '',
      photoURL: user?.photoURL || null,
    };
  };
  return {
    ...normalizeDoc(team),
    pendingMembers: pending,
    memberDetails: team.members.map((member) => ({ ...describe(member), isOwner: member === team.ownerId })),
    pendingMemberDetails: pending.map(describe),
  };
};

const rename = async (teamId, uid, value) => {
  const name = cleanName(value);
  await asAdmin(teamId, uid);
  const team = await change({ _id: teamId }, { $set: { name } });
  await sync('rename', () => teamSync.upsertTeamSnapshot(team));
  await recordActivity(teamId, uid, 'team-renamed', { detail: name });
  return normalizeDoc(team);
};

const setAdmin = async (teamId, uid, value, isAdmin) => {
  const member = requireUid(value);
  const team = await asOwner(teamId, uid);
  if (member === uid) throw new RequestError(400, 'You are the owner');
  if (!team.members.includes(member)) throw new RequestError(400, 'User must be a member first');
  if (Boolean(team.admins?.includes(member)) === isAdmin) return normalizeDoc(team);
  const after = await change(
    { _id: teamId, ownerId: uid, members: member },
    isAdmin ? { $addToSet: { admins: member } } : { $pull: { admins: member } }
  );
  await refreshPeople(after.members);
  await sync('admins', () => teamSync.upsertTeamSnapshot(after));
  await recordActivity(teamId, uid, isAdmin ? 'admin-added' : 'admin-removed', { targetId: member });
  notify({
    userIds: [member],
    type: 'team-joined',
    title: isAdmin ? `You are now an admin of ${team.name}` : `You are no longer an admin of ${team.name}`,
    link: TEAM_LINK,
    actorId: uid,
  });
  return normalizeDoc(after);
};

/** The person who hands the team over stays in it as an admin. */
const transfer = async (teamId, uid, { newOwnerId, pin }) => {
  const member = requireUid(newOwnerId);
  const team = await asOwner(teamId, uid);
  if (member === uid) throw new RequestError(400, 'You are already the owner');
  if (!team.members.includes(member)) throw new RequestError(400, 'Target user is not a member of this team');
  await checkPin(uid, pin);
  const admins = [...new Set([...(team.admins || []), uid])].filter((admin) => admin !== member);
  const after = await change({ _id: teamId, ownerId: uid, members: member }, { $set: { ownerId: member, admins } });
  await sync('transfer', () => teamSync.transferTeamOwnership(String(teamId), uid, member));
  await sync('transfer', () => teamSync.upsertTeamSnapshot(after));
  await refreshPeople(after.members);
  await recordActivity(teamId, uid, 'owner-changed', { targetId: member });
  notify({ userIds: [member], type: 'team-joined', title: `You now own the team ${team.name}`, link: TEAM_LINK, actorId: uid });
};

const remove = async (teamId, uid, pin) => {
  const team = await asOwner(teamId, uid);
  await checkPin(uid, pin);
  const { deletedCount } = await Team.deleteOne({ _id: teamId, ownerId: uid });
  if (!deletedCount) throw new RequestError(409, 'The team changed meanwhile. Reload and try again.');
  await User.updateMany({ teamMemberships: String(teamId) }, { $pull: { teamMemberships: String(teamId) } });
  await Activity.deleteMany({ teamId: String(teamId) });
  if (team.logoId) await deleteCloudinaryAsset(team.logoId);
  await sync('delete', () => teamSync.deleteTeamSnapshot(String(teamId), team.members, uid));
  await refreshPeople(team.members, uid);
};

const activity = async (teamId, uid, page) => {
  await asAdmin(teamId, uid);
  return listActivity(teamId, page);
};

module.exports = {
  acceptMember,
  activity,
  create,
  declineMember,
  details,
  invite,
  leave,
  listMine,
  listOwned,
  remove,
  removeMember,
  rename,
  requestToJoin,
  setAdmin,
  transfer,
};
