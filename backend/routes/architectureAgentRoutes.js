/**
 * Architecture Agent chat — non-JSON conversational assistant backed by the
 * Kilo Code Gateway (same provider as architecture analysis).
 */
const express = require('express');
const authMiddleware = require('../middleware/authMiddleware');
const { chatAboutArchitecture } = require('../services/architectureService');
const { loadProjectAsMember } = require('../services/taskService');
const { chatThrottle, getUserQuota } = require('../services/usageService');
const { handleErrors: handle, RequestError } = require('../utils/requestError');

const router = express.Router();
const MAX_MESSAGE = 4000;
const MAX_HISTORY = 10;

router.post('/chat', authMiddleware, handle(async (req, res) => {
  const { projectId, message, history } = req.body || {};
  if (typeof message !== 'string' || !message.trim()) throw new RequestError(400, 'Write a message first');
  if (message.length > MAX_MESSAGE) throw new RequestError(400, `A message can have at most ${MAX_MESSAGE} characters`);
  const project = await loadProjectAsMember(projectId, req.user.uid);
  const earlier = (Array.isArray(history) ? history : [])
    .filter((item) => ['user', 'assistant'].includes(item?.role) && typeof item.content === 'string' && item.content.trim())
    .slice(-MAX_HISTORY)
    .map(({ role, content }) => ({ role, content: content.slice(0, MAX_MESSAGE) }));

  const waitMs = await chatThrottle(req.user.uid);
  if (waitMs > 0) await new Promise((resolve) => setTimeout(resolve, waitMs));
  res.json(await chatAboutArchitecture({ project, message: message.trim(), history: earlier }));
}));

router.get('/quota', authMiddleware, handle(async (req, res) => {
  res.json(await getUserQuota(req.user.uid));
}));

module.exports = router;
