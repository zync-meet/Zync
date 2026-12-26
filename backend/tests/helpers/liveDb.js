/** A real database for one test file, empty before every test. */
const mongoose = require('mongoose');
const { MongoMemoryServer } = require('mongodb-memory-server');

const useLiveDb = ({ indexes = [] } = {}) => {
  let server;
  beforeAll(async () => {
    server = await MongoMemoryServer.create();
    await mongoose.connect(server.getUri());
    for (const model of indexes) await model.createIndexes();
  });
  afterAll(async () => {
    await mongoose.disconnect();
    await server.stop();
  });
  beforeEach(async () => {
    for (const { collectionName } of await mongoose.connection.db.collections()) {
      await mongoose.connection.db.collection(collectionName).deleteMany({});
    }
  });
};

const until = async (check) => {
  for (let i = 0; i < 150; i += 1) {
    const result = await check();
    if (result) return result;
    await new Promise((resolve) => setTimeout(resolve, 20));
  }
  throw new Error('It did not happen in time');
};

module.exports = { until, useLiveDb };
