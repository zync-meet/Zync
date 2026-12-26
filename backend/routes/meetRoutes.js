const express = require('express');
const router = express.Router();
const { sendInternalError } = require('../utils/errorResponses');
const verifyToken = require('../middleware/authMiddleware');
const User = require('../models/User');
const Project = require('../models/Project');
const { createInstantMeet } = require('../services/googleMeet');
const meetings = require('../services/meetingService');
const { canAccessProject } = require('../sockets/socketAccess');
const { normalizeDoc, normalizeDocs } = require('../utils/normalize');
const { paginateArray, setPaginationHeaders } = require('../utils/pagination');
const { RequestError } = require('../utils/requestError');

const handle = (action) => async (req, res) => {
  try {
    await action(req, res);
  } catch (error) {
    if (error instanceof RequestError) return res.status(error.status).json({ message: error.message });
    return sendInternalError(res, error, 'Server error');
  }
};

router.get('/user/:uid', verifyToken, handle(async (req, res) => {
  const { uid } = req.params;
  if (req.user.uid !== uid) {
    return res.status(403).json({ message: 'Unauthorized access to meeting history' });
  }
  const list = normalizeDocs(await meetings.listMeetings(uid));
  const { items, pagination } = paginateArray(list, req.query, { defaultLimit: 70, maxLimit: 100 });
  setPaginationHeaders(res, pagination);
  res.json(items);
}));

router.patch('/:meetingId', verifyToken, handle(async (req, res) => {
  res.json(normalizeDoc(await meetings.updateMeeting(req.params.meetingId, req.user.uid, req.body)));
}));

router.delete('/:meetingId', verifyToken, handle(async (req, res) => {
  await meetings.deleteMeeting(req.params.meetingId, req.user.uid);
  res.json({ message: 'Meeting deleted successfully' });
}));

router.post('/schedule', verifyToken, handle(async (req, res) => {
  const { title, description, startTime, endTime, participantIds } = req.body || {};
  const organizerId = req.user.uid;
  if (req.body?.organizerId && req.body.organizerId !== organizerId) {
    return res.status(403).json({ message: 'Unauthorized organizer' });
  }
  const times = meetings.cleanTimes(startTime, endTime);
  const participants = await meetings.loadParticipants(organizerId, participantIds);
  const organizer = await User.findOne({ uid: organizerId }).select('displayName').lean();
  const meeting = await meetings.createMeeting({
    title: meetings.cleanTitle(title || 'Scheduled Meeting'),
    description: meetings.cleanDescription(description),
    ...times,
    organizerId,
    organizerName: organizer?.displayName || 'Unknown',
    meetLink: await createInstantMeet(),
    status: 'scheduled',
    participants,
  });
  res.status(201).json(normalizeDoc(meeting));
}));

/** Starts a meeting right now. */
router.post('/invite', verifyToken, handle(async (req, res) => {
  const { senderId, receiverIds, projectId } = req.body || {};
  const organizerId = req.user.uid;
  if (organizerId !== senderId) return res.status(403).json({ message: 'Unauthorized sender' });
  if (projectId && (typeof projectId !== 'string' || !(await canAccessProject(organizerId, projectId)))) {
    return res.status(403).json({ message: 'You do not have access to this project' });
  }
  const sender = await User.findOne({ uid: organizerId }).select('displayName').lean();
  if (!sender) return res.status(404).json({ message: 'Sender not found' });
  const participants = await meetings.loadParticipants(organizerId, receiverIds);

  const meetLink = await createInstantMeet();
  const project = projectId
    ? await Project.findByIdAndUpdate(String(projectId), { $set: { meetLink } }, { returnDocument: 'after', lean: true })
    : null;
  const now = new Date();
  const meeting = await meetings.createMeeting({
    title: project?.name ? `Sync: ${project.name}` : 'Instant Meeting',
    description: 'Instant meeting started from dashboard',
    startTime: now,
    endTime: new Date(+now + 60 * 60 * 1000),
    reminderSentAt: now, // it has already started
    organizerId,
    organizerName: sender.displayName,
    meetLink,
    status: 'live',
    projectId: projectId || null,
    participants,
  });
  res.status(200).json({ message: 'Meeting created', meetingUrl: meetLink, meetingId: String(meeting._id) });
}));

module.exports = router;
