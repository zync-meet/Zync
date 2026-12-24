/**
 * Moves Zync to another MongoDB, for example from Oracle to Atlas. It copies
 * everything, compares every document and builds the indexes. The old database
 * is only read. Stop the Zync server first, or its last changes stay behind.
 * Guide: docs/guides/DATABASE.md
 *
 * In backend/.env: SOURCE_URI (old) and TARGET_URI (new). Then:
 *   node backend/scripts/ops/copy-database.js
 *   node backend/scripts/ops/copy-database.js --again    after an interruption
 */
require('dotenv').config({ path: require('path').join(__dirname, '..', '..', '.env') });
const mongoose = require('mongoose');
const { DATABASE } = require('../../config/mongo');
const { copyDatabase } = require('../../services/databaseCopy');
const { buildIndexes } = require('../../utils/indexes');

const connect = async (label, uri, dbName) => {
  try {
    return await mongoose.createConnection(uri, { dbName, serverSelectionTimeoutMS: 20000, autoIndex: false, autoCreate: false }).asPromise();
  } catch (error) {
    throw new Error(`The ${label} database cannot be reached: ${error.message}`);
  }
};

(async () => {
  const { SOURCE_URI, TARGET_URI, SOURCE_DB, TARGET_DB } = process.env;
  if (!SOURCE_URI || !TARGET_URI) throw new Error('Set SOURCE_URI and TARGET_URI in backend/.env');
  const [source, target] = [await connect('old', SOURCE_URI, SOURCE_DB || DATABASE), await connect('new', TARGET_URI, TARGET_DB || DATABASE)];
  if (source.host === target.host && source.port === target.port && source.name === target.name) throw new Error('SOURCE_URI and TARGET_URI are the same database');

  const results = await copyDatabase({ source: source.db, target: target.db, again: process.argv.includes('--again'), log: console.log });
  const { built, problems } = await buildIndexes(target);
  console.log(`${built} indexes are in place.`);
  for (const { collection, fields, message } of problems) console.error(`NOT BUILT  ${collection} (${fields}): ${message}`);

  const good = results.every(({ same }) => same);
  const total = results.reduce((sum, { count }) => sum + count, 0);
  console.log(good ? `\nDone: all ${total} documents are the same in both databases.` : '\nNOT the same. Do not switch yet: stop the server and run this again with --again.');
  if (good && problems.length) console.log('Some indexes are missing because the old data has double entries. Zync works, but fix them soon.');
  process.exit(good ? 0 : 2);
})().catch((error) => {
  console.error(error.message);
  process.exit(1);
});
