const mongoose = require('mongoose');
const models = require('../models');

// The driver only adds these when the first file arrives, so not after a copy.
const FILE_INDEXES = [
  ['chatfiles.files', { filename: 1, uploadDate: 1 }, {}],
  ['chatfiles.chunks', { files_id: 1, n: 1 }, { unique: true }],
];

/**
 * Builds the indexes that are missing. They keep lists fast and stop double
 * entries, such as two accounts with one email address. Returns what could not
 * be built, for example because the data already has double entries.
 */
const buildIndexes = async (connection = mongoose.connection) => {
  const wanted = [
    ...Object.values(models).flatMap((model) => model.schema.indexes().map(([fields, options]) => [model.collection.name, fields, options])),
    ...FILE_INDEXES,
  ];
  const problems = [];
  for (const [collection, fields, options] of wanted) {
    try {
      await connection.db.collection(collection).createIndex(fields, options);
    } catch (error) {
      problems.push({ collection, fields: Object.keys(fields).join(', '), message: error.message });
    }
  }
  return { built: wanted.length - problems.length, problems };
};

module.exports = { buildIndexes };
