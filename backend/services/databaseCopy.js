const crypto = require('crypto');

const BATCH = 100;
// Keeps every value exactly as it is stored: 1 and 1.0 are different things.
const EXACT = { promoteValues: false, promoteLongs: false, promoteBuffers: false, bsonRegExp: true };

const dataCollections = async (db) =>
  (await db.listCollections({}, { nameOnly: false }).toArray())
    .filter(({ name, type }) => type !== 'view' && !name.startsWith('system.'))
    .map(({ name }) => name)
    .sort();

/** The number of documents, and one number for all their content, whatever their order. */
const fingerprint = async (collection) => {
  let count = 0;
  const sum = Buffer.alloc(32);
  for await (const document of collection.find({}, { raw: true })) {
    const hash = crypto.createHash('sha256').update(document).digest();
    for (let i = 0; i < 32; i += 1) sum[i] ^= hash[i];
    count += 1;
  }
  return { count, sum: sum.toString('hex') };
};

/**
 * Copies a whole database and compares every document afterwards. Only reads
 * from the source. Refuses a target that already has data, unless `again` is
 * set to finish a copy that was interrupted.
 */
const copyDatabase = async ({ source, target, again = false, log = () => {} }) => {
  const names = await dataCollections(source);
  if (!names.length) throw new Error(`The source database "${source.databaseName}" is empty. Is its name right?`);

  if (!again) {
    for (const name of await dataCollections(target)) {
      if (await target.collection(name).findOne({}, { projection: { _id: 1 } })) {
        throw new Error(`The target already has data in "${name}". Nothing was copied.`);
      }
    }
  }

  const results = [];
  for (const name of names) {
    const to = target.collection(name);
    let batch = [];
    const flush = async () => {
      if (batch.length) {
        await to.bulkWrite(batch.map((document) => ({ replaceOne: { filter: { _id: document._id }, replacement: document, upsert: true } })), { ordered: false });
      }
      batch = [];
    };
    for await (const document of source.collection(name).find({}, EXACT)) {
      batch.push(document);
      if (batch.length === BATCH) await flush();
    }
    await flush();

    const [before, after] = [await fingerprint(source.collection(name)), await fingerprint(to)];
    const same = before.count === after.count && before.sum === after.sum;
    log(`${same ? 'same     ' : 'DIFFERENT'}  ${name}: ${before.count} there, ${after.count} here`);
    results.push({ name, count: after.count, same });
  }
  return results;
};

module.exports = { copyDatabase };
