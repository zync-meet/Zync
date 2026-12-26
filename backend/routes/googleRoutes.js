const express = require('express');
const verifyToken = require('../middleware/authMiddleware');
const calendar = require('../services/googleCalendar');
const { sendInternalError } = require('../utils/errorResponses');

const router = express.Router();

router.get('/calendar/status', verifyToken, async (req, res) => {
  try {
    res.json(await calendar.status(req.user.uid));
  } catch (error) {
    sendInternalError(res, error, 'Could not read the Google Calendar status');
  }
});

/** Step 1: the Google page where the person gives permission. */
router.post('/calendar/auth-url', verifyToken, (req, res) => {
  if (!calendar.isAvailable()) {
    return res.status(503).json({ message: 'Google Calendar is not set up on this server yet' });
  }
  return res.json({ url: calendar.authUrl(req.user.uid) });
});

/** Step 2: Google sent the person back to the app with a code. */
router.post('/calendar/connect', verifyToken, async (req, res) => {
  if (!calendar.isAvailable()) {
    return res.status(503).json({ message: 'Google Calendar is not set up on this server yet' });
  }
  try {
    const { uid } = req.user;
    const problem = await calendar.connect(uid, req.body || {});
    if (problem) return res.status(400).json({ message: problem });
    calendar.syncAll(uid).catch((err) => console.warn('[GoogleCalendar] First sync failed:', err.message));
    return res.json(await calendar.status(uid));
  } catch (error) {
    if (error?.response?.data?.error === 'invalid_grant') {
      return res.status(400).json({ message: 'This Google link was already used. Please try again.' });
    }
    return sendInternalError(res, error, 'Could not connect Google Calendar');
  }
});

router.delete('/disconnect', verifyToken, async (req, res) => {
  try {
    await calendar.disconnect(req.user.uid);
    res.json({ message: 'Google disconnected' });
  } catch (error) {
    sendInternalError(res, error, 'Could not disconnect Google');
  }
});

module.exports = router;
