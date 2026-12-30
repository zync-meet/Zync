/** How every program of the backend connects to MongoDB. */
const DATABASE = 'ZYNC_USER';
const isLocal = (uri) => /127\.0\.0\.1|localhost/.test(uri);

/** On this computer, the database named in the address is used, without TLS. */
const connectOptions = (uri) => ({
  ...(isLocal(uri) ? {} : { dbName: DATABASE, tls: true }),
  // Oracle's version of MongoDB refuses writes that can be repeated.
  ...(uri.includes('oraclecloud') ? { retryWrites: false } : {}),
  serverSelectionTimeoutMS: 30000,
  socketTimeoutMS: 60000,
  connectTimeoutMS: 30000,
  autoCreate: false,
  // Built by utils/indexes.js, which reports what goes wrong.
  autoIndex: false,
});

module.exports = { connectOptions, DATABASE, isLocal };
