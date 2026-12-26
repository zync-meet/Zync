const { getRedisClient, isAvailable } = require('./redisClient');

async function getJson(key) {
  if (!isAvailable()) return null;

  try {
    const raw = await getRedisClient().get(key);
    if (!raw) return null;
    return JSON.parse(raw);
  } catch (err) {
    console.warn('[Cache] getJson failed:', key, err.message);
    return null;
  }
}

async function setJson(key, value, ttlSeconds) {
  if (!isAvailable()) return false;

  try {
    await getRedisClient().set(key, JSON.stringify(value), { EX: ttlSeconds });
    return true;
  } catch (err) {
    console.warn('[Cache] setJson failed:', key, err.message);
    return false;
  }
}

async function invalidate(...keys) {
  if (!isAvailable() || keys.length === 0) return;

  try {
    await getRedisClient().del(keys);
  } catch (err) {
    console.warn(`[Cache] invalidate failed:`, err.message);
  }
}

async function delByPattern(pattern) {
  if (!isAvailable()) return 0;

  try {
    const client = getRedisClient();
    let deleted = 0;
    // redis v5's scanIterator yields ARRAYS of keys per SCAN page (possibly
    // empty). Passing an empty array to DEL errors, which used to abort the
    // loop on the first empty page and leave stale keys behind.
    for await (const keys of client.scanIterator({ MATCH: pattern, COUNT: 500 })) {
      const batch = Array.isArray(keys) ? keys : [keys];
      if (batch.length === 0) continue;
      await client.unlink(batch);
      deleted += batch.length;
    }
    return deleted;
  } catch (err) {
    console.warn(`[Cache] delByPattern failed for "${pattern}":`, err.message);
    return 0;
  }
}

module.exports = { getJson, setJson, invalidate, delByPattern };
