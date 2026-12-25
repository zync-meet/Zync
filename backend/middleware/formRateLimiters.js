/**
 * Per-route rate limiters for public (unauthenticated) form endpoints that
 * trigger outbound email. The global /api limiter alone is too generous for
 * endpoints that can be used to spam inboxes.
 */
const { rateLimit } = require('express-rate-limit');

const isProduction = process.env.NODE_ENV === 'production';

const makeFormLimiter = (maxProd) =>
  rateLimit({
    windowMs: 60 * 60 * 1000,
    max: isProduction ? maxProd : 1000,
    standardHeaders: true,
    legacyHeaders: false,
    message: { message: 'Too many submissions, please try again later.' },
  });

module.exports = {
  supportFormLimiter: makeFormLimiter(5),
  collaboratorFormLimiter: makeFormLimiter(5),
};
