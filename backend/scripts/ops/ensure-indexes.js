/**
 * Builds the database indexes that are missing and shows what cannot be built.
 * The server does the same each time it starts.
 *
 *   node backend/scripts/ops/ensure-indexes.js
 */
require('dotenv').config({ path: require('path').join(__dirname, '..', '..', '.env') });
const mongoose = require('mongoose');
const { connectOptions } = require('../../config/mongo');
const { buildIndexes } = require('../../utils/indexes');

(async () => {
  const uri = String(process.env.MONGO_URI || '').trim();
  if (!uri) throw new Error('MONGO_URI is not set');
  await mongoose.connect(uri, connectOptions(uri));
  const { built, problems } = await buildIndexes();
  console.log(`${built} indexes are in place.`);
  for (const { collection, fields, message } of problems) console.error(`NOT BUILT  ${collection} (${fields}): ${message}`);
  await mongoose.disconnect();
  process.exit(problems.length ? 2 : 0);
})().catch((error) => {
  console.error(error.message);
  process.exit(1);
});
