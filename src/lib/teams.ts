/** The parts of a team that decide who may do what. */
interface TeamRoles {
  ownerId?: string;
  admins?: string[];
  members?: string[];
}

export type TeamRole = 'owner' | 'admin' | 'member';

export const roleIn = (team: TeamRoles | null | undefined, uid?: string): TeamRole | null => {
  if (!team || !uid) {return null;}
  if (team.ownerId === uid) {return 'owner';}
  if (!team.members?.includes(uid)) {return null;}
  return team.admins?.includes(uid) ? 'admin' : 'member';
};

/** Owners and admins look after the team. The server checks the same. */
export const canManage = (team: TeamRoles | null | undefined, uid?: string) => {
  const role = roleIn(team, uid);
  return role === 'owner' || role === 'admin';
};

/** An admin can remove ordinary members; only the owner can remove an admin. */
export const canRemove = (team: TeamRoles | null | undefined, uid: string | undefined, memberUid: string) => {
  const target = roleIn(team, memberUid);
  if (uid === memberUid || !target || target === 'owner') {return false;}
  return roleIn(team, uid) === 'owner' || (canManage(team, uid) && target === 'member');
};

export interface TeamEvent {
  id: string;
  action: string;
  actor: { uid: string; name: string } | null;
  target: { uid: string; name: string } | null;
  detail: string;
  createdAt: string;
}

const SENTENCES: Record<string, (who: string, whom: string, detail: string) => string> = {
  'team-created': (who) => `${who} created the team`,
  'member-accepted': (who, whom) => `${who} let ${whom} into the team`,
  'request-declined': (who, whom) => `${who} declined the request of ${whom}`,
  'member-removed': (who, whom) => `${who} removed ${whom}`,
  'member-left': (who) => `${who} left the team`,
  'admin-added': (who, whom) => `${who} made ${whom} an admin`,
  'admin-removed': (who, whom) => `${who} took the admin role from ${whom}`,
  'owner-changed': (who, whom) => `${who} made ${whom} the owner`,
  'team-renamed': (who, _whom, detail) => `${who} renamed the team to “${detail}”`,
  'photo-changed': (who) => `${who} changed the team photo`,
  'invite-sent': (who) => `${who} sent an invitation by email`,
};

export const describeEvent = ({ action, actor, target, detail }: TeamEvent, me?: string) => {
  const nameOf = (person: TeamEvent['actor'], own: string) =>
    !person ? 'someone' : person.uid === me ? own : person.name;
  const who = nameOf(actor, 'You');
  const sentence = SENTENCES[action];
  if (sentence) {return sentence(who, nameOf(target, 'you'), detail);}
  return `${who}: ${action.replace(/[_-]/g, ' ')}${detail ? ` “${detail}”` : ''}`;
};
