const express = require('express');
const { dbStatus, waitForDb } = require('../utils/database');
const redis = require('../utils/redisClient');

const router = express.Router();
const MEMORY_LIMIT_MB = 512; // Render's free plan
const toMB = (bytes) => Math.round(bytes / 1024 / 1024);

/**
 * Is the program running? For the hosting service, which restarts the server
 * when this fails. A restart does not help against a lost database.
 */
router.get('/livez', (_req, res) => res.json({ status: 'alive' }));

/** Does Zync work? For uptime monitors: 503 when people cannot use it. */
router.get('/health', async (_req, res) => {
  const connected = await waitForDb();
  const { heapUsed, heapTotal, rss } = process.memoryUsage();
  const percent = Math.round((toMB(heapUsed) / MEMORY_LIMIT_MB) * 100);

  let status = 'healthy';
  if (percent > 80) status = 'degraded';
  if (percent > 95) status = 'critical';
  if (!connected) status = 'unavailable';

  res.status(['critical', 'unavailable'].includes(status) ? 503 : 200).json({
    status,
    timestamp: new Date().toISOString(),
    uptime: process.uptime(),
    database: dbStatus(),
    // Zync also works without Redis, only slower.
    redis: { connected: redis.isAvailable() },
    memory: {
      heapUsed: `${toMB(heapUsed)}MB`,
      heapTotal: `${toMB(heapTotal)}MB`,
      rss: `${toMB(rss)}MB`,
      limit: `${MEMORY_LIMIT_MB}MB`,
      percent: `${percent}%`,
    },
    system: { platform: process.platform, nodeVersion: process.version, arch: process.arch },
  });
});

module.exports = router;
