/**
 * Build any indexes declared in the Mongoose schemas.
 *
 * Production runs with `autoIndex: false` (see index.js) so that a deploy never
 * triggers surprise index builds. That also means schema-declared indexes are
 * never created automatically. Run this once per deploy / schema change:
 *
 *   node scripts/ops/ensure-indexes.js
 *
 * Safe: uses createIndexes() (adds missing indexes only). It never calls
 * syncIndexes(), which would DROP indexes that aren't declared in code.
 *
 * NOTE: the unique sparse indexes on ProjectTask.displayId / commitCode will
 * fail to build if duplicates already exist - the failure is reported per
 * model and does not stop the other models.
 */
require('dotenv').config({ path: require('path').join(__dirname, '..', '..', '.env') });
const mongoose = require('mongoose');
require('../../models');

(async () => {
  const uri = process.env.MONGO_URI && String(process.env.MONGO_URI).trim();
  if (!uri) {
    console.error('MONGO_URI is not set');
    process.exit(1);
  }
  const isLocal = uri.includes('127.0.0.1') || uri.includes('localhost');
  await mongoose.connect(uri, {
    ...(isLocal ? {} : { dbName: 'ZYNC_USER', tls: true }),
    serverSelectionTimeoutMS: 30000,
  });
  let failed = 0;
  for (const [name, model] of Object.entries(mongoose.models)) {
    try {
      await model.createIndexes();
      console.log(`OK    ${name}`);
    } catch (err) {
      failed++;
      console.error(`FAIL  ${name}: ${err.message}`);
    }
  }
  await mongoose.disconnect();
  process.exit(failed ? 2 : 0);
})();
