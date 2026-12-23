/** The installation number comes from the browser, so Zync must check whose it is. */
const mockGet = jest.fn();
jest.mock('axios', () => ({ get: (...args) => mockGet(...args), request: jest.fn(), post: jest.fn() }));
jest.mock('../utils/githubAppAuth', () => ({ getAppJwt: jest.fn(() => 'jwt'), getInstallationAccessToken: jest.fn(async () => 'app-token') }));
jest.mock('../utils/githubToken', () => ({ decryptToken: (value) => value || null }));
jest.mock('../utils/cache', () => ({ getJson: jest.fn(async () => null), setJson: jest.fn(), invalidate: jest.fn(async () => {}) }));
jest.mock('../models/User', () => ({ findOne: jest.fn(), updateOne: jest.fn() }));

const { canUseInstallation } = require('../utils/githubInstallation');

const github = ({ login = 'acme', admin = false }) =>
  mockGet.mockImplementation(async (url) => {
    if (url.includes('/app/installations/')) return { data: { account: { login } } };
    if (url.includes('/installation/repositories')) return { data: { repositories: [{ full_name: `${login}/secret` }] } };
    return { data: { permissions: { admin } } };
  });

test('a person may use the installation of their own account', async () => {
  github({ login: 'Ana-GH' });
  await expect(canUseInstallation({ username: 'ana-gh' }, '7')).resolves.toBe(true);
});

test("someone else's installation is refused, also with a token that can only read", async () => {
  github({ login: 'ana-gh' });
  await expect(canUseInstallation({ username: 'eve-gh' }, '7')).resolves.toBe(false);
  await expect(canUseInstallation({ username: 'eve-gh', accessToken: 't' }, '7')).resolves.toBe(false);
  await expect(canUseInstallation({ username: 'eve-gh' }, '../users')).resolves.toBe(false);
});

test("an organization's installation needs someone who administers its repositories", async () => {
  github({ admin: true });
  await expect(canUseInstallation({ username: 'ana-gh', accessToken: 't' }, '7')).resolves.toBe(true);
});
