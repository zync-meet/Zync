const express = require('express');
const { collaboratorFormLimiter } = require('../middleware/formRateLimiters');
const { listOf, sendToAny, supportAddresses } = require('../services/mailer');
const { escapeHtml } = require('../utils/emailTemplateLoader');
const { isValidEmail, isValidGithubUsername, safeGithubProfileUrl, stripControlChars } = require('../utils/formValidation');

const router = express.Router();

/** Somebody asks on the landing page to work on Zync. */
router.post('/', collaboratorFormLimiter, async (req, res) => {
  const { githubUsername, githubProfileUrl, email } = req.body || {};
  if (!githubUsername || !email) {
    return res.status(400).json({ error: 'GitHub username and email are required.' });
  }
  if (!isValidGithubUsername(githubUsername)) {
    return res.status(400).json({ error: 'Please provide a valid GitHub username.' });
  }
  if (!isValidEmail(email)) {
    return res.status(400).json({ error: 'Please provide a valid email address.' });
  }
  const username = stripControlChars(githubUsername.trim());
  const profile = safeGithubProfileUrl(githubProfileUrl) || `https://github.com/${encodeURIComponent(username)}`;
  const admins = listOf(process.env.ADMIN_EMAIL);

  const sent = await sendToAny(
    admins.length ? admins : supportAddresses(),
    `Somebody wants to work on Zync: ${username}`,
    `<h2>Somebody wants to work on Zync</h2>
     <p>GitHub: <a href="${escapeHtml(profile)}">${escapeHtml(username)}</a></p>
     <p>Email: <a href="mailto:${escapeHtml(email.trim())}">${escapeHtml(email.trim())}</a></p>`,
    `GitHub: ${username} (${profile})\nEmail: ${email.trim()}`
  );
  if (!sent) return res.status(503).json({ error: 'Applications cannot be sent right now. Please write to us on GitHub.' });
  res.json({ success: true, message: 'We got your application.' });
});

module.exports = router;
