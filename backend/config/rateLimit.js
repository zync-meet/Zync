/**
 * API rate limits.
 *
 * Counting only by IP meant one open Notes tab, or a few people in the same
 * office, used up everyone's allowance. Each user now has their own budget and
 * the IP limit is just a high ceiling against abuse.
 */
const { rateLimit, ipKeyGenerator } = require('express-rate-limit');

const WINDOW_MS = 15 * 60 * 1000;

/**
 * Read the uid from the token WITHOUT verifying it; auth happens later. A forged
 * uid gains nothing: the key includes the IP, and the per-IP ceiling still applies.
 */
const uidFromToken = (req) => {
  const token = /^Bearer (.+)$/.exec(req.headers.authorization || '')?.[1];
  if (!token) return null;
  try {
    const payload = JSON.parse(Buffer.from(token.split('.')[1], 'base64url').toString('utf8'));
    const uid = payload.user_id || payload.sub;
    return typeof uid === 'string' && uid ? uid.slice(0, 128) : null;
  } catch {
    return null;
  }
};

const createRateLimiters = ({
  isProduction,
  perUser = isProduction ? 1500 : 10000,
  perIp = isProduction ? 6000 : 40000,
} = {}) => {
  const common = {
    windowMs: WINDOW_MS,
    skip: (req) => req.path.startsWith('/webhooks') || req.path.startsWith('/github-app'),
    legacyHeaders: false,
    message: {
      message: 'Too many requests, please try again in a few minutes',
      status: 429,
    },
  };
  const ip = (req) => ipKeyGenerator(req.ip || '');
  return [
    rateLimit({ ...common, limit: perIp, standardHeaders: false, keyGenerator: ip }),
    rateLimit({
      ...common,
      limit: perUser,
      standardHeaders: true,
      keyGenerator: (req) => `${uidFromToken(req) || 'anonymous'}|${ip(req)}`,
    }),
  ];
};

module.exports = { createRateLimiters, uidFromToken };
