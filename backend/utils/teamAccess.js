/** True if the user owns the team or is an accepted member (pending does not count). */
const isTeamMember = (team, uid) =>
  !!team &&
  !!uid &&
  (team.ownerId === uid || (Array.isArray(team.members) && team.members.includes(uid)));

module.exports = { isTeamMember };
