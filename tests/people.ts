import { newPerson, type Person } from './helpers';

/** Ana and Ben are in one team, so Ana can invite Ben. */
export const twoPeople = async () => {
  const [ana, ben] = await Promise.all([newPerson('Ana Lee'), newPerson('Ben Ray')]);
  const team = await ana.api('POST', '/teams/create', { name: 'Garden team', type: 'Other' });
  await ben.api('POST', '/teams/join', { inviteCode: team.inviteCode });
  await ana.api('POST', `/teams/${team.id}/accept-member`, { userId: ben.uid });
  return { ana, ben };
};

/** Ana invites Ben to a project, and Ben joins it. */
export const join = async (ana: Person, ben: Person, project: { id: string }) => {
  const chatId = [ana.uid, ben.uid].sort().join('_');
  const sent = await ana.api('POST', `/chat/${chatId}/messages`, { clientId: crypto.randomUUID(), type: 'project-invite', projectId: project.id });
  await ben.api('POST', `/chat/messages/${sent.id}/join`);
};
