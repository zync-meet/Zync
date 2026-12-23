/**
 * Deletes a person's account with everything that is only theirs.
 *
 * What other people still need is handed over instead: a project or team with
 * other members gets a new owner, and words written in shared places (task
 * comments, group chats) stay without a name.
 *
 * Every step can run twice, and the account itself goes last. So when a step
 * fails, the person can simply try again.
 */
const axios = require('axios');
const Activity = require('../models/Activity');
const Folder = require('../models/Folder');
const Meeting = require('../models/Meeting');
const Note = require('../models/Note');
const Notification = require('../models/Notification');
const Project = require('../models/Project');
const ProjectTask = require('../models/ProjectTask');
const Session = require('../models/Session');
const Step = require('../models/Step');
const Team = require('../models/Team');
const User = require('../models/User');
const chatFiles = require('./chatFiles');
const chatService = require('./chatService');
const googleCalendar = require('./googleCalendar');
const teamSync = require('./teamFirebaseSync');
const { deleteCloudinaryAsset } = require('./cloudinaryService');
const { deleteMeeting } = require('./meetingService');
const { getFirestoreAdmin } = require('./firebaseAdmin');
const { notify } = require('./notificationService');
const { describePeople } = require('./peopleService');
const { deleteProject } = require('./projectService');
const { recordActivity } = require('./teamActivity');
const cache = require('../utils/cache');
const { decryptToken } = require('../utils/githubToken');
const { invalidateProjectCache } = require('../utils/projectCache');

/** For copies outside the database: worth trying, but no reason to keep the account. */
const attempt = async (what, action) => {
  try {
    return await action();
  } catch (error) {
    console.warn(`[AccountDeletion] ${what} failed:`, error.message);
    return null;
  }
};

const existing = async (uids) => new Set(await User.distinct('uid', { uid: { $in: uids } }));

/** Who takes over: an admin first, then the member who has been there longest. */
const nextOwner = async (uid, members, admins = []) => {
  const candidates = [...admins.filter((admin) => members.includes(admin)), ...members].filter((member) => member && member !== uid);
  const real = await existing(candidates);
  return candidates.find((candidate) => real.has(candidate)) || null;
};

const plan = async (uid) => {
  const [projects, teams] = await Promise.all([Project.find({ ownerUid: uid }).sort('name').lean(), Team.find({ ownerId: uid }).sort('name').lean()]);
  return {
    projects: await Promise.all(projects.map(async (project) => ({ project, heir: await nextOwner(uid, project.team || []) }))),
    teams: await Promise.all(teams.map(async (team) => ({ team, heir: await nextOwner(uid, team.members || [], team.admins) }))),
  };
};

/** What will happen, to show before the person decides. */
const previewDeletion = async (uid) => {
  const { projects, teams } = await plan(uid);
  const heirs = [...new Set([...projects, ...teams].map((item) => item.heir).filter(Boolean))];
  const names = new Map((await describePeople(heirs)).map((person) => [person.uid, person.name]));
  const describe = (name, heir) => ({ name, newOwner: heir ? names.get(heir) : null });
  const [notes, sharedNotes, meetings] = await Promise.all([
    Note.countDocuments({ ownerId: uid }),
    Note.countDocuments({ ownerId: uid, 'sharedWith.0': { $exists: true } }),
    Meeting.countDocuments({ organizerId: uid, startTime: { $gte: new Date() } }),
  ]);
  return {
    projects: projects.map(({ project, heir }) => describe(project.name, heir)),
    teams: teams.map(({ team, heir }) => describe(team.name, heir)),
    notes,
    sharedNotes,
    meetings,
  };
};

const handOver = async (uid, name) => {
  const { projects, teams } = await plan(uid);
  for (const { project, heir } of projects) {
    if (!heir) {
      await deleteProject(project);
      continue;
    }
    const owner = await User.findOne({ uid: heir }).select('_id').lean();
    await Project.updateOne({ _id: project._id }, { $set: { ownerUid: heir, ownerId: owner._id }, $pull: { team: heir } });
    await invalidateProjectCache(project);
    notify({
      userIds: [heir],
      type: 'project',
      title: `You now own the project ${project.name}`,
      body: `${name} deleted their account.`,
      link: `/projects/${project._id}`,
      actorId: uid,
    });
  }
  for (const { team, heir } of teams) {
    if (!heir) {
      await Team.deleteOne({ _id: team._id });
      await Activity.deleteMany({ teamId: String(team._id) });
      if (team.logoId) await deleteCloudinaryAsset(team.logoId);
      await attempt('Removing the team copy', () => teamSync.deleteTeamSnapshot(String(team._id), team.members, uid));
      continue;
    }
    await Team.updateOne({ _id: team._id }, { $set: { ownerId: heir }, $pull: { admins: heir } });
    await recordActivity(team._id, uid, 'owner-changed', { targetId: heir });
    await attempt('Updating the team copy', () => teamSync.transferTeamOwnership(String(team._id), uid, heir));
    notify({
      userIds: [heir],
      type: 'team-joined',
      title: `You now own the team ${team.name}`,
      body: `${name} deleted their account.`,
      link: '/dashboard/people',
      actorId: uid,
    });
  }
};

const leaveSharedPlaces = async (uid) => {
  const teams = await Team.find({ $or: [{ members: uid }, { admins: uid }, { pendingMembers: uid }] }).select('_id members').lean();
  await Team.updateMany({}, { $pull: { members: uid, admins: uid, pendingMembers: uid } });
  for (const team of teams) {
    await attempt('Updating the team copy', () => teamSync.removeMemberFromTeam(String(team._id), uid));
  }

  const projects = await Project.find({ team: uid }).select('ownerUid team').lean();
  await Project.updateMany({ team: uid }, { $pull: { team: uid } });
  await Promise.all(projects.map((project) => invalidateProjectCache(project)));

  await ProjectTask.updateMany({ assignedTo: uid }, { $set: { assignedTo: null, assignedToName: null } });
  await ProjectTask.updateMany({ assignedUserIds: uid }, { $pull: { assignedUserIds: uid } });
  await Step.updateMany({ assignedTo: uid }, { $set: { assignedTo: null } });

  await User.updateMany(
    { $or: [{ connections: uid }, { closeFriends: uid }, { 'chatRequests.senderId': uid }] },
    { $pull: { connections: uid, closeFriends: uid, chatRequests: { senderId: uid } } }
  );
  await cache.invalidate(...new Set(teams.flatMap((team) => team.members).map((member) => `user:me:${member}`)));
};

const deleteOwnThings = async (uid) => {
  for (const { _id } of await Meeting.find({ organizerId: uid }).select('_id').lean()) await deleteMeeting(String(_id), uid);
  await Meeting.updateMany({ 'participants.uid': uid }, { $pull: { participants: { uid } } });

  const folderIds = (await Folder.distinct('_id', { ownerId: uid })).map(String);
  await Note.deleteMany({ ownerId: uid });
  // Notes that others wrote in this person's folders are not theirs to delete.
  await Note.updateMany({ folderId: { $in: folderIds } }, { $set: { folderId: null } });
  await Folder.deleteMany({ ownerId: uid });
  await Note.updateMany(
    { $or: [{ sharedWith: uid }, { pinnedBy: uid }, { [`permissions.${uid}`]: { $exists: true } }] },
    { $pull: { sharedWith: uid, pinnedBy: uid }, $unset: { [`permissions.${uid}`]: 1 } }
  );
  await Folder.updateMany({ collaborators: uid }, { $pull: { collaborators: uid }, $unset: { [`collaboratorRoles.${uid}`]: 1 } });

  await chatService.forgetPerson(uid);
  await chatFiles.removeUnsent(uid);
  await Promise.all([
    Notification.deleteMany({ $or: [{ userId: uid }, { actorId: uid }] }),
    Session.deleteMany({ userId: uid }),
    Activity.deleteMany({ actorId: uid }),
  ]);
};

const endGithubAccess = async (user) => {
  const accessToken = decryptToken(user.githubIntegration?.accessToken);
  const { GITHUB_CLIENT_ID: username, GITHUB_CLIENT_SECRET: password } = process.env;
  if (!accessToken || !username || !password) return;
  await axios.delete(`https://api.github.com/applications/${username}/grant`, {
    auth: { username, password },
    data: { access_token: accessToken },
    headers: { Accept: 'application/vnd.github+json' },
  });
};

/** @returns {Promise<{ loginRemoved: boolean }>} */
const deleteAccount = async (uid, { io } = {}) => {
  if (!/^[^.$\s]{1,128}$/.test(uid)) throw new Error('Unexpected uid');
  const user = await User.findOne({ uid }).lean();

  await handOver(uid, user?.displayName || user?.email || 'The owner');
  await leaveSharedPlaces(uid);
  await deleteOwnThings(uid);

  if (user) {
    await attempt('Ending Google access', () => googleCalendar.disconnect(uid));
    await attempt('Ending GitHub access', () => endGithubAccess(user));
    if (user.photoURL) await attempt('Deleting the photo', () => deleteCloudinaryAsset(user.photoURL));
  }
  await attempt('Deleting the Firestore copy', async () => getFirestoreAdmin()?.collection('users').doc(uid).delete());

  await User.deleteOne({ uid });
  await cache.invalidate(`user:me:${uid}`, `projects:${uid}`);

  const loginRemoved = await attempt('Deleting the login', async () => {
    await require('firebase-admin/auth').getAuth().deleteUser(uid);
    return true;
  });
  // The tabs that are still open must not keep listening.
  for (const name of ['/', '/notes', '/chat', '/presence', '/tasks']) io?.of(name).in(uid).disconnectSockets(true);
  return { loginRemoved: Boolean(loginRemoved) };
};

module.exports = { deleteAccount, previewDeletion };
