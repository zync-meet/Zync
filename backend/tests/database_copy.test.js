/** Moving Zync to another database: nothing may be lost, changed or overwritten. */
const mongoose = require('mongoose');
const { useLiveDb } = require('./helpers/liveDb');
const { copyDatabase } = require('../services/databaseCopy');
const { buildIndexes } = require('../utils/indexes');
const { Folder, Note, ProjectTask, User } = require('../models');
const { ObjectId, Double, Int32, Long, GridFSBucket } = mongoose.mongo;

jest.setTimeout(30000);
useLiveDb();
const db = (name) => mongoose.connection.getClient().db(name);
const target = () => db('moved');
afterEach(() => target().dropDatabase());

const fill = async () => {
  await User.create({ uid: 'ana', email: 'ana@x.com', displayName: 'Ana Ñ' });
  await Note.create({ title: 'N', ownerId: 'ana', yjsState: Buffer.from([1, 2, 3]) });
  await mongoose.connection.db.collection('odd').insertMany([
    { _id: 'text id', a: new Double(1), b: new Int32(1), c: Long.fromString('9007199254740993'), d: null, e: [new Date(5), { f: /x/i }] },
    ...Array.from({ length: 250 }, (_, n) => ({ _id: new ObjectId(), n })),
  ]);
  const file = new GridFSBucket(mongoose.connection.db, { bucketName: 'chatfiles' }).openUploadStream('a.bin');
  await new Promise((resolve) => file.end(Buffer.alloc(600 * 1024, 7), resolve));
  return file.id;
};

it('copies everything exactly, files included, and builds the indexes', async () => {
  const fileId = await fill();
  const results = await copyDatabase({ source: mongoose.connection.db, target: target() });
  expect(results.every(({ same }) => same)).toBe(true);
  expect(results.find(({ name }) => name === 'odd').count).toBe(251);

  const odd = await target().collection('odd').findOne({ _id: 'text id' }, { promoteValues: false });
  expect([odd.a._bsontype, odd.b._bsontype, odd.c.toString()]).toEqual(['Double', 'Int32', '9007199254740993']);

  const connection = mongoose.connection.useDb('moved');
  const { problems } = await buildIndexes(connection);
  expect(problems).toEqual([]);
  const chunks = [];
  for await (const chunk of new GridFSBucket(connection.db, { bucketName: 'chatfiles' }).openDownloadStream(fileId)) chunks.push(chunk);
  expect(Buffer.concat(chunks).equals(Buffer.alloc(600 * 1024, 7))).toBe(true);
});

it('never touches a target with data, except to finish an interrupted copy', async () => {
  await fill();
  await target().collection('odd').insertOne({ _id: 'text id', half: true });
  const copy = (again) => copyDatabase({ source: mongoose.connection.db, target: target(), again });
  await expect(copy(false)).rejects.toThrow('already has data');
  expect(await target().collection('users').countDocuments()).toBe(0);
  expect((await copy(true)).every(({ same }) => same)).toBe(true);
});

it('notices a document that is not in the old database', async () => {
  await fill();
  await target().collection('users').insertOne({ uid: 'stranger' });
  const results = await copyDatabase({ source: mongoose.connection.db, target: target(), again: true });
  expect(results.find(({ name }) => name === 'users').same).toBe(false);
});

it('says so when the source is empty, for example because of a wrong name', async () => {
  await expect(copyDatabase({ source: db('nothing'), target: target() })).rejects.toThrow('is empty');
});

it('reports double entries and builds the other indexes, which do not get in the way of normal use', async () => {
  await User.init();
  await mongoose.connection.db.collection('users').dropIndexes();
  await mongoose.connection.db.collection('users').insertMany([{ uid: 'a', email: 'same@x.com' }, { uid: 'b', email: 'same@x.com' }]);
  const { built, problems } = await buildIndexes();
  expect(problems.map(({ collection, fields }) => [collection, fields])).toEqual([['users', 'email']]);
  expect(built).toBeGreaterThan(40);

  const task = () => ProjectTask.create({ title: 'T', stepId: new ObjectId() });
  await Promise.all([task(), task(), task()]);
  await Folder.create({ name: 'F', ownerId: 'ana' });
  await expect(Folder.create({ name: 'F', ownerId: 'ana' })).rejects.toMatchObject({ code: 11000 });
});
