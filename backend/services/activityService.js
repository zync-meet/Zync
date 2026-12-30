/** How long people used Zync each day, and what happened with their tasks. */
const Session = require('../models/Session');
const Team = require('../models/Team');
const { RequestError } = require('../utils/requestError');
const { describePeople } = require('./peopleService');

const DAY_MS = 24 * 60 * 60 * 1000;
const DAYS_SHOWN = 30;
const MAX_EVENTS = 60;
const MINUTE = 60;
/** Two windows or devices in the same minute count once. */
const SAME_MINUTE_MS = 50 * 1000;

/** The day on the person's own clock, which is at most a day away from the server's. */
const cleanDay = (day) => {
  const time = typeof day === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(day) ? Date.parse(day) : NaN;
  if (!(Math.abs(time - Date.now()) < 2 * DAY_MS)) throw new RequestError(400, 'A valid day is required');
  return day;
};

/** Adds one minute to today, and answers with the seconds of today. */
const addMinute = async (uid, rawDay) => {
  const date = cleanDay(rawDay);
  const now = new Date();
  const mine = { userId: uid, eventType: 'session' };
  if (!(await Session.exists({ ...mine, endTime: { $gte: new Date(now - SAME_MINUTE_MS) } }))) {
    await Session.updateOne(
      { ...mine, date: { $eq: date } },
      { $inc: { activeDuration: MINUTE }, $set: { endTime: now }, $setOnInsert: { startTime: now } },
      { upsert: true, setDefaultsOnInsert: false }
    );
  }
  const [total] = await Session.aggregate([{ $match: { ...mine, date } }, { $group: { _id: null, seconds: { $sum: '$activeDuration' } } }]);
  return { seconds: total?.seconds || 0 };
};

const logTask = ({ uid, type, title, project, actorName }) => {
  const now = new Date();
  return Session.create({
    userId: uid,
    startTime: now,
    endTime: now,
    date: now.toISOString().slice(0, 10),
    eventType: type,
    title,
    source: project.name || null,
    actorName,
  }).catch((error) => console.error('[Activity] Could not record:', error));
};

/** This person first, then everyone in the teams they own or look after. */
const visibleUids = async (uid) => {
  const teams = await Team.find({ members: uid, $or: [{ ownerId: uid }, { admins: uid }] }).select('members').lean();
  return [...new Set([uid, ...teams.flatMap((team) => team.members || [])])];
};

const readActivity = async (uid, rawDay) => {
  const today = cleanDay(rawDay);
  const from = new Date(Date.parse(today) - (DAYS_SHOWN - 1) * DAY_MS).toISOString().slice(0, 10);
  const uids = await visibleUids(uid);
  const [people, days, events] = await Promise.all([
    describePeople(uids),
    Session.aggregate([
      { $match: { userId: { $in: uids }, date: { $gte: from, $lte: today }, eventType: 'session' } },
      { $group: { _id: { uid: '$userId', date: '$date' }, seconds: { $sum: '$activeDuration' } } },
    ]),
    Session.find({ userId: { $in: uids }, eventType: { $ne: 'session' } }).sort({ startTime: -1 }).limit(MAX_EVENTS).lean(),
  ]);
  return {
    people: people.map((person) => ({
      ...person,
      days: Object.fromEntries(days.filter(({ _id }) => _id.uid === person.uid).map(({ _id, seconds }) => [_id.date, seconds])),
    })),
    events: events.map((event) => ({
      id: String(event._id),
      uid: event.userId,
      title: event.title || 'Activity',
      project: event.source,
      actorName: event.actorName,
      at: event.startTime,
    })),
  };
};

const clearActivity = (uid) => Session.deleteMany({ userId: uid });

module.exports = { addMinute, clearActivity, logTask, readActivity };
