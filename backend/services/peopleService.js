const Project = require('../models/Project');
const Team = require('../models/Team');
const User = require('../models/User');

/** Everyone `uid` works with: connections, team mates and people in the same projects. */
const relatedUids = async (person) => {
  const uid = String(person);
  const [user, teams, projects] = await Promise.all([
    User.findOne({ uid }).select('connections').lean(),
    Team.find({ $or: [{ members: uid }, { ownerId: uid }] }).select('members').lean(),
    Project.find({ $or: [{ team: uid }, { ownerUid: uid }] }).select('team ownerUid').lean(),
  ]);
  return new Set(
    [
      ...(user?.connections || []),
      ...teams.flatMap((team) => team.members || []),
      ...projects.flatMap((project) => [project.ownerUid, ...(project.team || [])]),
    ].filter(Boolean)
  );
};

/** Names and pictures for a list of uids, in the same order. */
const describePeople = async (uids) => {
  const users = await User.find({ uid: { $in: uids } }).select('uid displayName email photoURL').lean();
  const byUid = new Map(users.map((user) => [user.uid, user]));
  return uids.map((uid) => ({
    uid,
    name: byUid.get(uid)?.displayName || byUid.get(uid)?.email || 'Former member',
    photoURL: byUid.get(uid)?.photoURL || null,
  }));
};

module.exports = { relatedUids, describePeople };
