const tls = require('tls');
const { execFileSync } = require('child_process');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { createRedisClient } = require('../utils/redisClient');

/** A server whose certificate nobody signed, as in an attack between Zync and Redis. */
describe('Redis over TLS', () => {
  let dir;
  let server;
  const kept = { ...process.env };
  beforeAll(async () => {
    dir = fs.mkdtempSync(path.join(os.tmpdir(), 'zync-tls-'));
    const [key, cert] = [path.join(dir, 'key.pem'), path.join(dir, 'cert.pem')];
    execFileSync('openssl', ['req', '-x509', '-newkey', 'rsa:2048', '-nodes', '-keyout', key, '-out', cert, '-days', '1', '-subj', '/CN=localhost'], { stdio: 'ignore' });
    server = tls.createServer({ key: fs.readFileSync(key), cert: fs.readFileSync(cert) }, (socket) => {
      socket.on('error', () => {});
      // "OK" to every command is all the client needs to be ready.
      socket.on('data', (data) => socket.write('+OK\r\n'.repeat(String(data).split('*').length - 1)));
    });
    server.on('tlsClientError', () => {});
    await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
    process.env.REDIS_URL = `rediss://127.0.0.1:${server.address().port}`;
    delete process.env.REDIS_TLS;
  });
  afterAll(() => {
    process.env = kept;
    server.close();
    fs.rmSync(dir, { recursive: true });
  });

  const connect = async () => {
    const client = createRedisClient({ reconnectStrategy: false });
    client.on('error', () => {});
    try {
      await client.connect();
      client.destroy();
      return 'connected';
    } catch (error) {
      return error.code || error.message;
    }
  };

  it('refuses it, unless that is switched off on purpose', async () => {
    delete process.env.REDIS_TLS_REJECT_UNAUTHORIZED;
    expect(await connect()).toMatch(/SELF_SIGNED/);
    process.env.REDIS_TLS_REJECT_UNAUTHORIZED = 'false';
    expect(await connect()).toBe('connected');
  });
});
