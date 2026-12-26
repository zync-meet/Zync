const express = require('express');
const verifyToken = require('../middleware/authMiddleware');
const { addMinute, clearActivity, readActivity } = require('../services/activityService');
const { handleErrors } = require('../utils/requestError');

const router = express.Router();
router.use(verifyToken);

/** Sent once a minute while somebody uses the app. */
router.post('/active', handleErrors(async (req, res) => {
  res.json(await addMinute(req.user.uid, req.body?.day));
}));

/** The last 30 days of this person and of the teams they look after. */
router.get('/', handleErrors(async (req, res) => {
  res.json(await readActivity(req.user.uid, req.query.today));
}));

/** Deletes everything recorded about this person. */
router.delete('/', handleErrors(async (req, res) => {
  await clearActivity(req.user.uid);
  res.json({ message: 'Your activity was deleted' });
}));

module.exports = router;
