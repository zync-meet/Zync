const express = require('express');
const router = express.Router();
const { sendInternalError } = require('../utils/errorResponses');
const authMiddleware = require('../middleware/authMiddleware'); // Authenticates the request before allowing access to the job-status endpoint.
const verifyGithub = require('../middleware/verifyGithub');
const { processGithubWebhookJob } = require('../services/githubWebhookWorker');
const {
  registerWebhookProcessor,
  enqueueWebhookJob,
  getWebhookJobStatus,
} = require('../services/webhookQueue');

const isDebugWebhookEnabled =
  process.env.DEBUG_WEBHOOKS === 'true' || String(process.env.LOG_LEVEL || '').toLowerCase() === 'debug';

const debugWebhookLog = (...args) => {
  if (!isDebugWebhookEnabled) return;
  console.log(...args); // If debug logging is enabled, this line prints all provided arguments to the console.
};

registerWebhookProcessor(processGithubWebhookJob);

const receiveWebhook = async (req, res) => {
  try {
    const event = req.headers['x-github-event'];
    const deliveryId = req.headers['x-github-delivery'];
    const normalizedDeliveryId = String(deliveryId || '').trim();

    if (!normalizedDeliveryId) {
      return res.status(400).json({
        message: 'Missing x-github-delivery header',
      });
    }

    const enqueueResult = enqueueWebhookJob({
      deliveryId: normalizedDeliveryId,
      event,
      payload: req.body,
      getIo: () => req.app.get('io'),
      getTaskIO: () => req.app.get('taskIO'),
    });

    debugWebhookLog(
      `[GitHub App Webhook] delivery=${normalizedDeliveryId} event=${event || 'unknown'} duplicate=${enqueueResult.duplicate}`
    );

    return res.status(202).json({
      message: enqueueResult.duplicate ? 'Duplicate delivery already queued/processed' : 'Webhook accepted',
      duplicate: enqueueResult.duplicate,
      deliveryId: normalizedDeliveryId,
      job: enqueueResult.job,
    });
  } catch (error) {
    console.error('[GitHub App Webhook] Error:', error);
    return sendInternalError(res, error, 'Webhook enqueue failed');
  }
};

router.post('/webhook', verifyGithub, receiveWebhook);

router.get('/webhook/jobs/:deliveryId', authMiddleware, (req, res) => {
  const { deliveryId } = req.params;
  const job = getWebhookJobStatus(deliveryId);
  if (!job) {
    return res.status(404).json({ message: 'Job not found', deliveryId });
  }
  return res.json({ job });
});

module.exports = router;
module.exports.receiveWebhook = receiveWebhook;