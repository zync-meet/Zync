/**
 * Two-way Google Calendar for one person at a time: shows their Google events in
 * Zync, and puts their Zync meetings and due tasks in their Google Calendar.
 *
 * Each person connects their own account. Events Zync creates get an id derived
 * from the meeting or task, so writing the same one twice can never duplicate it.
 */
const crypto = require('crypto');
const google = require('@googleapis/calendar');
const Meeting = require('../models/Meeting');
const Project = require('../models/Project');
const ProjectTask = require('../models/ProjectTask');
const Step = require('../models/Step');
const User = require('../models/User');
const cache = require('../utils/cache');
const { encrypt, decrypt } = require('../utils/encryption');

const CALENDAR_SCOPE = 'https://www.googleapis.com/auth/calendar.events';
const SCOPES = ['openid', 'email', CALENDAR_SCOPE];
const STATE_TTL_MS = 10 * 60 * 1000;
const FULL_SYNC_LIMIT = 200;

/** The page Google sends people back to. It must also be listed in the Google Cloud project. */
const redirectUri = () =>
  process.env.GOOGLE_CALENDAR_REDIRECT_URI ||
  (process.env.FRONTEND_URL ? `${process.env.FRONTEND_URL.replace(/\/+$/, '')}/dashboard/settings` : null);

const isAvailable = () =>
  Boolean(process.env.GOOGLE_CLIENT_ID && process.env.GOOGLE_CLIENT_SECRET && redirectUri());

const oauthClient = () =>
  new google.auth.OAuth2(process.env.GOOGLE_CLIENT_ID, process.env.GOOGLE_CLIENT_SECRET, redirectUri());

// --- Connecting -------------------------------------------------------------

const sign = (payload) =>
  crypto.createHmac('sha256', process.env.GOOGLE_CLIENT_SECRET).update(`zync-calendar:${payload}`).digest('base64url');

const createState = (uid) => {
  const payload = Buffer.from(JSON.stringify({ uid, expires: Date.now() + STATE_TTL_MS })).toString('base64url');
  return `${payload}.${sign(payload)}`;
};

/**
 * True if this person started this connection. Without the uid check, someone
 * could send their own link to a victim and get the victim's calendar.
 */
const isValidState = (state, uid) => {
  const [payload, signature] = String(state || '').split('.');
  if (!payload || !signature) return false;
  const expected = Buffer.from(sign(payload));
  const given = Buffer.from(signature);
  if (expected.length !== given.length || !crypto.timingSafeEqual(expected, given)) return false;
  const { uid: startedBy, expires } = JSON.parse(Buffer.from(payload, 'base64url').toString());
  return startedBy === uid && expires > Date.now();
};

const authUrl = (uid) =>
  oauthClient().generateAuthUrl({
    access_type: 'offline', // gives a refresh token, so the sync keeps working
    prompt: 'consent',
    scope: SCOPES,
    state: createState(uid),
  });

const emailFrom = (idToken) => {
  try {
    return JSON.parse(Buffer.from(idToken.split('.')[1], 'base64url').toString()).email || null;
  } catch {
    return null;
  }
};

/** Returns an error message for the person, or null when the calendar is connected. */
const connect = async (uid, { code, state }) => {
  if (typeof code !== 'string' || !isValidState(state, uid)) {
    return 'This Google link is no longer valid. Please try again.';
  }
  const { tokens } = await oauthClient().getToken(code);
  if (!String(tokens.scope || '').split(' ').includes(CALENDAR_SCOPE)) {
    return 'Please tick the Google Calendar permission when Google asks for it.';
  }
  if (!tokens.refresh_token) return 'Google did not give lasting access. Please try again.';
  await User.updateOne(
    { uid },
    {
      $set: {
        googleIntegration: {
          connected: true,
          email: emailFrom(tokens.id_token || ''),
          refreshToken: encrypt(tokens.refresh_token),
          connectedAt: new Date().toISOString(),
        },
      },
    }
  );
  await cache.invalidate(`user:me:${uid}`);
  return null;
};

const integrationOf = async (uid) => {
  const user = await User.findOne({ uid }).select('googleIntegration').lean();
  // Connections from before the real sync have no refresh token and never worked.
  return user?.googleIntegration?.connected && user.googleIntegration.refreshToken ? user.googleIntegration : null;
};

const status = async (uid) => {
  const user = await User.findOne({ uid }).select('googleIntegration').lean();
  const integration = await integrationOf(uid);
  return {
    available: isAvailable(),
    connected: Boolean(integration),
    email: integration?.email || null,
    needsReconnect: Boolean(user?.googleIntegration?.needsReconnect),
  };
};

const disconnect = async (uid) => {
  const integration = await integrationOf(uid);
  await User.updateOne({ uid }, { $set: { googleIntegration: { connected: false } } });
  await cache.invalidate(`user:me:${uid}`);
  if (integration && isAvailable()) {
    await oauthClient()
      .revokeToken(decrypt(integration.refreshToken))
      .catch((err) => console.warn('[GoogleCalendar] Could not revoke access:', err.message));
  }
};

/** A calendar client for this person, or null when they have not connected Google. */
const clientFor = async (uid) => {
  if (!isAvailable() || !uid) return null;
  const integration = await integrationOf(uid);
  if (!integration) return null;
  const auth = oauthClient();
  auth.setCredentials({ refresh_token: decrypt(integration.refreshToken) });
  return google.calendar({ version: 'v3', auth });
};

const httpStatus = (err) => Number(err?.response?.status || err?.status || err?.code) || 0;

/** Access was removed at Google: stop trying and let the person reconnect. */
const handleRevoked = async (uid, err) => {
  if (err?.response?.data?.error !== 'invalid_grant') return false;
  await User.updateOne({ uid }, { $set: { googleIntegration: { connected: false, needsReconnect: true } } });
  await cache.invalidate(`user:me:${uid}`);
  return true;
};

// --- Writing Zync items to Google ------------------------------------------

const eventBase = (summary, description) => ({
  summary,
  description,
  status: 'confirmed',
  extendedProperties: { private: { zync: '1' } },
});

const appLink = (path) => (process.env.FRONTEND_URL ? `${process.env.FRONTEND_URL.replace(/\/+$/, '')}${path}` : '');

const meetingEvent = (meeting) => ({
  id: `m${meeting._id}`,
  ...eventBase(meeting.title, [meeting.description, `Join: ${meeting.meetLink}`].filter(Boolean).join('\n\n')),
  location: meeting.meetLink,
  start: { dateTime: new Date(meeting.startTime).toISOString() },
  end: { dateTime: new Date(meeting.endTime || +new Date(meeting.startTime) + 3600000).toISOString() },
});

const dayAfter = (day) => {
  const date = new Date(`${day}T00:00:00Z`);
  date.setUTCDate(date.getUTCDate() + 1);
  return date.toISOString().slice(0, 10);
};

const taskEvent = (task, projectName) => ({
  id: `t${task._id}`,
  ...eventBase(
    `${task.number ? `TASK-${task.number} ` : ''}${task.title}`,
    [projectName && `Project: ${projectName}`, task.description, appLink(`/dashboard/tasks?task=${task._id}`)]
      .filter(Boolean)
      .join('\n\n')
  ),
  start: { date: task.dueDate },
  end: { date: dayAfter(task.dueDate) }, // Google's end day is exclusive
  transparency: 'transparent',
});

const putEvent = async (calendar, event) => {
  try {
    await calendar.events.insert({ calendarId: 'primary', requestBody: event });
  } catch (err) {
    if (httpStatus(err) !== 409) throw err;
    await calendar.events.update({ calendarId: 'primary', eventId: event.id, requestBody: event });
  }
};

const dropEvent = async (calendar, eventId) => {
  try {
    await calendar.events.delete({ calendarId: 'primary', eventId });
  } catch (err) {
    if (![404, 410].includes(httpStatus(err))) throw err;
  }
};

/** Runs `action` with this person's calendar. A Google problem never breaks Zync. */
const withCalendar = async (uid, action) => {
  try {
    const calendar = await clientFor(uid);
    if (calendar) await action(calendar);
  } catch (err) {
    if (!(await handleRevoked(uid, err))) console.warn('[GoogleCalendar] Sync failed:', err.message);
  }
};

const meetingPeople = (meeting) => [
  ...new Set([meeting.organizerId, ...(meeting.participants || []).map((person) => person.uid)].filter(Boolean)),
];

const syncMeeting = (meeting, removedUids = []) =>
  Promise.all([
    ...meetingPeople(meeting).map((uid) => withCalendar(uid, (calendar) => putEvent(calendar, meetingEvent(meeting)))),
    ...removedUids.map((uid) => withCalendar(uid, (calendar) => dropEvent(calendar, `m${meeting._id}`))),
  ]);

const removeMeeting = (meeting) =>
  Promise.all(meetingPeople(meeting).map((uid) => withCalendar(uid, (calendar) => dropEvent(calendar, `m${meeting._id}`))));

const belongsInCalendar = (task) => Boolean(task.dueDate && task.assignedTo && task.status !== 'Done');

/** Brings the assignee's calendar in line with the stored task. */
const syncTask = async (taskId, previousAssignee = null) => {
  if (!isAvailable()) return;
  try {
    const task = await ProjectTask.findById(taskId).lean();
    const assignee = task?.assignedTo || null;
    if (previousAssignee && previousAssignee !== assignee) {
      await withCalendar(previousAssignee, (calendar) => dropEvent(calendar, `t${taskId}`));
    }
    if (!assignee) return;
    if (!belongsInCalendar(task)) {
      await withCalendar(assignee, (calendar) => dropEvent(calendar, `t${taskId}`));
      return;
    }
    const step = await Step.findById(task.stepId).select('projectId').lean();
    const project = step && (await Project.findById(step.projectId).select('name').lean());
    await withCalendar(assignee, (calendar) => putEvent(calendar, taskEvent(task, project?.name)));
  } catch (err) {
    console.warn('[GoogleCalendar] Task sync failed:', err.message);
  }
};

const removeTasks = (tasks) =>
  Promise.all(
    tasks
      .filter((task) => task.assignedTo && task.dueDate)
      .map((task) => withCalendar(task.assignedTo, (calendar) => dropEvent(calendar, `t${task._id}`)))
  );

/** Puts everything that is still ahead in the calendar. Used right after connecting. */
const syncAll = async (uid) => {
  const [meetings, tasks] = await Promise.all([
    Meeting.find({
      $or: [{ organizerId: uid }, { 'participants.uid': uid }],
      startTime: { $gte: new Date() },
      status: { $ne: 'cancelled' },
    })
      .sort({ startTime: 1 })
      .limit(FULL_SYNC_LIMIT)
      .lean(),
    ProjectTask.find({ assignedTo: uid, dueDate: { $ne: null }, status: { $ne: 'Done' } })
      .sort({ dueDate: 1 })
      .limit(FULL_SYNC_LIMIT)
      .lean(),
  ]);
  const steps = await Step.find({ _id: { $in: tasks.map((task) => task.stepId) } }).select('projectId').lean();
  const projects = await Project.find({ _id: { $in: steps.map((step) => step.projectId) } }).select('name').lean();
  const projectName = (task) => {
    const step = steps.find((item) => String(item._id) === String(task.stepId));
    return projects.find((item) => String(item._id) === String(step?.projectId))?.name;
  };
  await withCalendar(uid, async (calendar) => {
    // One at a time: Google limits how fast one account may be written to.
    for (const meeting of meetings) await putEvent(calendar, meetingEvent(meeting));
    for (const task of tasks) await putEvent(calendar, taskEvent(task, projectName(task)));
  });
};

// --- Reading Google events --------------------------------------------------

/** The person's own Google events, without the ones Zync put there. */
const listEvents = async (uid, from, to) => {
  const calendar = await clientFor(uid);
  if (!calendar) return { events: [], failed: false };
  try {
    const { data } = await calendar.events.list({
      calendarId: 'primary',
      timeMin: from.toISOString(),
      timeMax: to.toISOString(),
      singleEvents: true,
      orderBy: 'startTime',
      maxResults: 500,
    });
    const events = (data.items || [])
      .filter((event) => event.status !== 'cancelled' && event.extendedProperties?.private?.zync !== '1')
      .map((event) => ({
        id: event.id,
        title: event.summary || 'Busy',
        allDay: Boolean(event.start?.date),
        start: event.start?.dateTime || event.start?.date,
        end: event.end?.dateTime || event.end?.date,
        link: event.htmlLink || null,
      }));
    return { events, failed: false };
  } catch (err) {
    if (!(await handleRevoked(uid, err))) console.warn('[GoogleCalendar] Could not read events:', err.message);
    return { events: [], failed: true };
  }
};

module.exports = {
  authUrl,
  connect,
  createState,
  disconnect,
  isAvailable,
  isValidState,
  listEvents,
  removeMeeting,
  removeTasks,
  status,
  syncAll,
  syncMeeting,
  syncTask,
};
