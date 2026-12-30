const crypto = require('node:crypto');
const google = require('@googleapis/meet');

/** The Google account of Zync itself. It makes the meeting links and sends the emails. */
const googleClient = new google.auth.OAuth2(
  process.env.GOOGLE_CLIENT_ID,
  process.env.GOOGLE_CLIENT_SECRET,
  process.env.GOOGLE_REDIRECT_URI || 'http://localhost:3000'
);
if (process.env.GOOGLE_REFRESH_TOKEN) {
  googleClient.setCredentials({ refresh_token: process.env.GOOGLE_REFRESH_TOKEN.trim() });
}

/** Without a Google account the meeting is on Jitsi. Nobody can guess the name of the room. */
const createInstantMeet = async () => {
  if (!process.env.GOOGLE_REFRESH_TOKEN) return `https://meet.jit.si/zync-${crypto.randomUUID()}`;
  const { data } = await google.meet({ version: 'v2', auth: googleClient }).spaces.create({
    requestBody: { config: { accessType: 'OPEN', entryPointAccess: 'ALL' } },
  });
  if (!data.meetingUri) throw new Error('Google gave no link for the meeting');
  return data.meetingUri;
};

module.exports = { createInstantMeet, googleClient };
