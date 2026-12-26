const { getSafeEnvInt } = require('../utils/safeEnv');

const ARCHITECTURE_CACHE_MAX_ENTRIES = getSafeEnvInt(
  // The name of the environment variable to look up.
  'ARCHITECTURE_CACHE_MAX_ENTRIES',
  // The absolute minimum allowed value to prevent the cache from becoming uselessly small.
  10,
  // The absolute maximum allowed value to protect the server from out-of-memory crashes.
  5000,
  // The default fallback value used if the environment variable is missing or invalid.
  100
);

const ARCHITECTURE_CACHE_TTL_MS = getSafeEnvInt(
  // The name of the environment variable to look up.
  'ARCHITECTURE_CACHE_TTL_MS',
  // The absolute minimum allowed TTL (1 second).
  1000,
  // The absolute maximum allowed TTL (24 hours).
  24 * 60 * 60 * 1000,
  // The default fallback TTL (5 minutes) used if the environment variable is missing or invalid.
  300000
);

const DELIVERY_CATCHUP_BATCH_SIZE = getSafeEnvInt(
  // The name of the environment variable to look up.
  'DELIVERY_CATCHUP_BATCH_SIZE',
  // The absolute minimum batch size.
  1,
  // The absolute maximum batch size to prevent payload sizes from crashing the socket connection.
  100,
  // The default fallback batch size.
  25
);

const DELIVERY_CATCHUP_MAX_BATCHES = getSafeEnvInt(
  // The name of the environment variable to look up.
  'DELIVERY_CATCHUP_MAX_BATCHES',
  // The absolute minimum number of batches.
  1,
  // The absolute maximum number of batches.
  20,
  // The default fallback number of maximum batches.
  4
);

module.exports = {
  ARCHITECTURE_CACHE_MAX_ENTRIES,
  ARCHITECTURE_CACHE_TTL_MS,
  DELIVERY_CATCHUP_BATCH_SIZE,
  DELIVERY_CATCHUP_MAX_BATCHES,
};
