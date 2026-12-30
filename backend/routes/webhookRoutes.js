// The address older GitHub settings still use. It does the same as
// /api/github-app/webhook, so commits, pull requests and Issues work with both.
const express = require('express');
const verifyGithub = require('../middleware/verifyGithub');
const { receiveWebhook } = require('./githubAppWebhook');

const router = express.Router();
router.post('/github', verifyGithub, receiveWebhook);

module.exports = router;
