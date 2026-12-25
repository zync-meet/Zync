/** Scheduling, changing and cancelling meetings, and telling the people invited. */
const mongoose = require('mongoose');
const Meeting = require('../models/Meeting');
const User = require('../models/User');
const { escapeHtml, getMeetingEmailHtml } = require('../utils/emailTemplates');
const { RequestError } = require('../utils/requestError');
const googleCalendar = require('./googleCalendar');
const { sendZyncEmail } = require('./mailer');
const { notify } = require('./notificationService');
const { relatedUids } = require('./peopleService');

const HOUR_MS = 60 * 60 * 1000;
const MAX_LENGTH_MS = 24 * HOUR_MS;
const REMIND_BEFORE_MS = 10 * 60 * 1000;
const MAX_PARTICIPANTS = 100;
const MEET_LINK = '/dashboard/meet';

/** A time as this person reads it on their own clock, with the zone named. */
const formatWhen = (date, timeZone) => {
  const parts = (zone) => ({
    date: new Intl.DateTimeFormat('en-US', { dateStyle: 'full', timeZone: zone }).format(date),
    time: new Intl.DateTimeFormat('en-US', {
      hour: 'numeric',
      minute: '2-digit',
      timeZoneName: 'short',
      timeZone: zone,
    }).format(date),
  });
  try {
    return parts(timeZone || 'UTC');
  } catch {
    return parts('UTC'); // an unknown zone name
  }
};

const endOf = (meeting) => new Date(meeting.endTime || +new Date(meeting.startTime) + HOUR_MS);

const currentStatus = (meeting, now = new Date()) => {
  if (meeting.status === 'cancelled') return 'cancelled';
  if (now > endOf(meeting)) return 'ended';
  return now >= new Date(meeting.startTime) ? 'live' : 'scheduled';
};

const participantUids = (meeting) => (meeting.participants || []).map((person) => person.uid).filter(Boolean);

const parseDate = (value, message) => {
  const date = new Date(value);
  if (!value || Number.isNaN(date.getTime())) throw new RequestError(400, message);
  return date;
};

const cleanTimes = (startTime, endTime) => {
  const start = parseDate(startTime, 'A valid start time is required');
  const end = endTime ? parseDate(endTime, 'Invalid end time') : new Date(+start + HOUR_MS);
  if (end <= start) throw new RequestError(400, 'The meeting must end after it starts');
  if (end - start > MAX_LENGTH_MS) throw new RequestError(400, 'A meeting can last at most 24 hours');
  return { startTime: start, endTime: end };
};

const cleanTitle = (title) => {
  if (typeof title !== 'string' || !title.trim()) throw new RequestError(400, 'A title is required');
  return title.trim().slice(0, 200);
};

const cleanDescription = (text) => (typeof text === 'string' && text.trim() ? text.trim().slice(0, 5000) : null);

/** Invited people as stored on the meeting. Only people the organizer works with can be invited. */
const loadParticipants = async (organizerId, ids, alreadyInvited = []) => {
  if (ids === undefined || ids === null) return [];
  if (!Array.isArray(ids) || ids.some((id) => typeof id !== 'string')) throw new RequestError(400, 'Invalid participants');
  const uids = [...new Set(ids)].filter((id) => id !== organizerId);
  if (uids.length > MAX_PARTICIPANTS) throw new RequestError(400, `At most ${MAX_PARTICIPANTS} people can be invited`);
  if (uids.length === 0) return [];
  const known = await relatedUids(organizerId);
  if (uids.some((uid) => !known.has(uid) && !alreadyInvited.includes(uid))) {
    throw new RequestError(400, 'You can only invite people from your team, projects or connections');
  }
  const users = await User.find({ uid: { $in: uids } }).select('uid email displayName').lean();
  return users.map((user) => ({ uid: user.uid, email: user.email, name: user.displayName, status: 'invited' }));
};

/** Emails each person with the time in their own time zone. */
const emailPeople = async (meeting, uids, { subject, cancelled = false }) => {
  const [people, organizer] = await Promise.all([
    User.find({ uid: { $in: uids } }).select('uid email displayName timezone').lean(),
    User.findOne({ uid: meeting.organizerId }).select('displayName timezone').lean(),
  ]);
  const inviterName = organizer?.displayName || meeting.organizerName || 'A colleague';
  await Promise.all(
    people
      .filter((person) => person.email)
      .map(async (person) => {
        const when = formatWhen(new Date(meeting.startTime), person.timezone || organizer?.timezone);
        const attendeeName = person.displayName || 'there';
        const text = [
          `Hi ${attendeeName},`,
          cancelled
            ? `${inviterName} cancelled "${meeting.title}".`
            : `${inviterName} invited you to "${meeting.title}".`,
          `Date: ${when.date}`,
          `Time: ${when.time}`,
          ...(cancelled ? [] : [`Join: ${meeting.meetLink}`]),
        ].join('\n');
        const html = cancelled
          ? text.split('\n').map((line) => `<p>${escapeHtml(line)}</p>`).join('')
          : getMeetingEmailHtml({
              inviterName,
              attendeeName,
              meetingTopic: meeting.title,
              date: when.date,
              time: when.time,
              meetingLink: meeting.meetLink,
            });
        try {
          await sendZyncEmail(person.email, `${subject}: ${meeting.title} (${when.date}, ${when.time})`, html, text);
        } catch (err) {
          console.error('Meeting email failed:', err);
        }
      })
  );
};

/** Inbox text cannot be per-zone cheaply, so it is built per person. */
const notifyPeople = async (meeting, uids, type, title) => {
  const users = await User.find({ uid: { $in: uids } }).select('uid timezone').lean();
  await Promise.all(
    users.map((user) => {
      const when = formatWhen(new Date(meeting.startTime), user.timezone);
      return notify({
        userIds: [user.uid],
        type,
        title: `${meeting.organizerName} ${title}`,
        body: `${meeting.title}: ${when.date}, ${when.time}`,
        link: MEET_LINK,
        actorId: meeting.organizerId,
      });
    })
  );
};

const inBackground = (promise) => {
  Promise.resolve(promise).catch((err) => console.error('[Meetings] Background step failed:', err));
};

const announce = (meeting, uids, { type, title, subject, cancelled }) => {
  if (uids.length === 0) return;
  inBackground(notifyPeople(meeting, uids, type, title));
  inBackground(emailPeople(meeting, uids, { subject, cancelled }));
};

const INVITED = { type: 'meeting-invite', title: 'invited you to a meeting', subject: 'Invitation' };
const CHANGED = { type: 'meeting-updated', title: 'changed a meeting', subject: 'Updated' };
const CANCELLED = { type: 'meeting-cancelled', title: 'cancelled a meeting', subject: 'Cancelled', cancelled: true };

const createMeeting = async (fields) => {
  const meeting = (await Meeting.create(fields)).toObject();
  announce(meeting, participantUids(meeting), INVITED);
  inBackground(googleCalendar.syncMeeting(meeting));
  return meeting;
};

const loadOwnMeeting = async (meetingId, uid, action) => {
  const meeting = mongoose.isValidObjectId(meetingId) ? await Meeting.findById(meetingId).lean() : null;
  if (!meeting) throw new RequestError(404, 'Meeting not found');
  if (meeting.organizerId !== uid) throw new RequestError(403, `Only the organizer can ${action} this meeting`);
  return meeting;
};

const updateMeeting = async (meetingId, uid, body = {}) => {
  const before = await loadOwnMeeting(meetingId, uid, 'change');
  if (currentStatus(before) === 'ended') throw new RequestError(400, 'This meeting is already over');

  const changes = {};
  if (body.title !== undefined) changes.title = cleanTitle(body.title);
  if (body.description !== undefined) changes.description = cleanDescription(body.description);
  if (body.startTime !== undefined || body.endTime !== undefined) {
    const start = body.startTime ?? before.startTime;
    // Moving only the start keeps the length of the meeting.
    const end = body.endTime ?? new Date(+new Date(start) + (endOf(before) - new Date(before.startTime)));
    Object.assign(changes, cleanTimes(start, end));
    if (+changes.startTime !== +new Date(before.startTime)) changes.reminderSentAt = null;
  }
  if (body.participantIds !== undefined) {
    changes.participants = await loadParticipants(uid, body.participantIds, participantUids(before));
  }
  const after = await Meeting.findByIdAndUpdate(meetingId, { $set: changes }, { returnDocument: 'after', lean: true });
  if (!after) throw new RequestError(404, 'Meeting not found');

  const oldUids = participantUids(before);
  const newUids = participantUids(after);
  const removed = oldUids.filter((id) => !newUids.includes(id));
  const timeOrTitleChanged =
    after.title !== before.title ||
    +new Date(after.startTime) !== +new Date(before.startTime) ||
    +endOf(after) !== +endOf(before);
  announce(after, newUids.filter((id) => !oldUids.includes(id)), INVITED);
  announce(after, removed, CANCELLED);
  if (timeOrTitleChanged) announce(after, newUids.filter((id) => oldUids.includes(id)), CHANGED);
  inBackground(googleCalendar.syncMeeting(after, removed));
  return after;
};

const deleteMeeting = async (meetingId, uid) => {
  const meeting = await loadOwnMeeting(meetingId, uid, 'delete');
  await Meeting.deleteOne({ _id: meeting._id });
  // Clearing an old meeting from the list is not news to anyone.
  if (currentStatus(meeting) !== 'ended') {
    announce(meeting, participantUids(meeting), CANCELLED);
    inBackground(googleCalendar.removeMeeting(meeting));
  }
};

const mine = (uid) => ({ $or: [{ organizerId: uid }, { 'participants.uid': uid }] });

/** Meetings someone organizes or is invited to: what is on or ahead first, then recent ones. */
const listMeetings = async (uid) => {
  const now = new Date();
  const notOver = { $or: [{ endTime: { $gte: now } }, { endTime: null, startTime: { $gte: new Date(+now - HOUR_MS) } }] };
  const over = { $or: [{ endTime: { $lt: now } }, { endTime: null, startTime: { $lt: new Date(+now - HOUR_MS) } }] };
  const [ahead, past] = await Promise.all([
    Meeting.find({ $and: [mine(uid), notOver] }).sort({ startTime: 1 }).limit(50).lean(),
    Meeting.find({ $and: [mine(uid), over] }).sort({ startTime: -1 }).limit(20).lean(),
  ]);
  return [...ahead, ...past].map((meeting) => ({ ...meeting, status: currentStatus(meeting, now) }));
};

/** Reminds everyone in meetings that start within ten minutes. Safe to run on several servers. */
const sendDueReminders = async (now = new Date()) => {
  const due = await Meeting.find({
    startTime: { $gt: now, $lte: new Date(+now + REMIND_BEFORE_MS) },
    status: { $ne: 'cancelled' },
    reminderSentAt: null,
  }).lean();
  for (const meeting of due) {
    // Only the server that sets the mark sends, and only if the meeting was not moved meanwhile.
    const claimed = await Meeting.updateOne(
      { _id: meeting._id, reminderSentAt: null, startTime: meeting.startTime },
      { $set: { reminderSentAt: now } }
    );
    if (claimed.modifiedCount !== 1) continue;
    const minutes = Math.max(1, Math.round((new Date(meeting.startTime) - now) / 60000));
    await notify({
      userIds: [meeting.organizerId, ...participantUids(meeting)],
      type: 'meeting-reminder',
      title: `${meeting.title} starts in ${minutes} minute${minutes === 1 ? '' : 's'}`,
      body: 'Open Meet to join.',
      link: MEET_LINK,
    });
  }
};

const startReminders = () => {
  const timer = setInterval(() => {
    if (mongoose.connection.readyState !== 1) return;
    inBackground(sendDueReminders());
  }, 60 * 1000);
  timer.unref();
  return timer;
};

module.exports = {
  cleanDescription,
  cleanTimes,
  cleanTitle,
  createMeeting,
  currentStatus,
  deleteMeeting,
  formatWhen,
  listMeetings,
  loadParticipants,
  mine,
  sendDueReminders,
  startReminders,
  updateMeeting,
};
