const mockSend = jest.fn();
const mockGmail = jest.fn();
jest.mock('nodemailer', () => ({
  createTransport: jest.fn((options) =>
    options.streamTransport ? jest.requireActual('nodemailer').createTransport(options) : { sendMail: mockSend }
  ),
}));
jest.mock('googleapis', () => ({
  google: {
    auth: { OAuth2: class { setCredentials() {} } },
    gmail: () => ({ users: { messages: { send: mockGmail } } }),
  },
}));

const { sendToAny, sendZyncEmail, supportAddresses } = require('../services/mailer');

const before = { ...process.env };
beforeEach(() => {
  jest.clearAllMocks();
  for (const name of ['SMTP_HOST', 'EMAIL_HOST', 'GOOGLE_REFRESH_TOKEN', 'SUPPORT_RECIPIENTS']) delete process.env[name];
});
afterAll(() => { process.env = before; });

test('without a mail account nothing is sent, and it says so', async () => {
  expect(await sendZyncEmail('ana@x.com', 'Hi', '<p>Hi</p>')).toBeNull();
  expect(await sendToAny(['ana@x.com'], 'Hi', '<p>Hi</p>')).toBe(false);
});

test('SMTP is used when it is set up', async () => {
  Object.assign(process.env, { SMTP_HOST: 'mail.x.com', SMTP_USER: 'zync@x.com' });
  mockSend.mockResolvedValue({ messageId: '1' });
  expect(await sendZyncEmail('ana@x.com', 'Hi', '<p>Hi</p>', 'Hi')).toEqual({ messageId: '1' });
  expect(mockSend.mock.calls[0][0]).toMatchObject({ to: 'ana@x.com', text: 'Hi', from: { address: 'zync@x.com' } });
  expect(mockGmail).not.toHaveBeenCalled();
});

test('Gmail gets a complete message, with letters of every language', async () => {
  process.env.GOOGLE_REFRESH_TOKEN = 'x';
  mockGmail.mockResolvedValue({ data: { id: '1' } });
  await sendZyncEmail('ana@x.com', 'Grüße\r\nBcc: evil@x.com', '<p>नमस्ते</p>', 'नमस्ते');
  const message = Buffer.from(mockGmail.mock.calls[0][0].requestBody.raw, 'base64url').toString();
  expect(message).toMatch(/^To: ana@x.com$/m);
  expect(message).not.toMatch(/^Bcc:/m);
  expect(message).toContain('multipart/alternative');
  expect(message).toContain(Buffer.from('<p>नमस्ते</p>').toString('base64').slice(0, 12));
});

test('a login that no longer works is no crash; another failure is passed on', async () => {
  process.env.GOOGLE_REFRESH_TOKEN = 'x';
  mockGmail.mockRejectedValueOnce(new Error('invalid_grant'));
  expect(await sendZyncEmail('ana@x.com', 'Hi', 'Hi')).toBeNull();
  mockGmail.mockRejectedValueOnce(new Error('busy'));
  await expect(sendZyncEmail('ana@x.com', 'Hi', 'Hi')).rejects.toThrow('busy');
  mockGmail.mockRejectedValueOnce(new Error('busy')).mockResolvedValueOnce({ data: { id: '2' } });
  expect(await sendToAny(['a@x.com', 'b@x.com'], 'Hi', 'Hi')).toBe(true);
});

test('messages to support always have a receiver', () => {
  expect(supportAddresses()).toHaveLength(1);
  process.env.SUPPORT_RECIPIENTS = ' a@x.com, b@x.com ,';
  expect(supportAddresses()).toEqual(['a@x.com', 'b@x.com']);
});
