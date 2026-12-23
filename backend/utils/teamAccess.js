/** True if the user owns the team or is an accepted member (pending does not count). */
const isTeamMember = (team, uid) =>
  !!team &&
  !!uid &&
  (team.ownerId === uid || (Array.isArray(team.members) && team.members.includes(uid)));

/** True for the owner and for admins who are still in the team. */
const canManageTeam = (team, uid) =>
  isTeamMember(team, uid) && (team.ownerId === uid || Boolean(team.admins?.includes(uid)));

module.exports = { canManageTeam, isTeamMember };
