const crypto = require('crypto');

const ALGORITHM = 'aes-256-cbc';
const ENCODING = 'hex';
const IV_LENGTH = 16;
// Never fall back to a hardcoded key: in production a missing key must fail
// loudly (it silently using a known key would make every encrypted value
// readable). In dev a fixed key is tolerable — the value is not production data.
const KEY =
  process.env.MASTER_ENCRYPTION_KEY ||
  (process.env.NODE_ENV === 'production'
    ? (() => {
        throw new Error('MASTER_ENCRYPTION_KEY is required in production');
      })()
    : 'dev-only-master-encryption-key-1'); // AES-256 needs exactly 32 characters

const encrypt = (text) => {
  if (!text) return null;
  const iv = crypto.randomBytes(IV_LENGTH);
  const cipher = crypto.createCipheriv(ALGORITHM, Buffer.from(KEY), iv);
  let encrypted = cipher.update(text);
  encrypted = Buffer.concat([encrypted, cipher.final()]);
  return iv.toString(ENCODING) + ':' + encrypted.toString(ENCODING);
};

const decrypt = (text) => {
  if (!text) return null;
  const textParts = text.split(':');
  const iv = Buffer.from(textParts.shift(), ENCODING);
  const encryptedText = Buffer.from(textParts.join(':'), ENCODING);
  const decipher = crypto.createDecipheriv(ALGORITHM, Buffer.from(KEY), iv);
  let decrypted = decipher.update(encryptedText);
  decrypted = Buffer.concat([decrypted, decipher.final()]);
  return decrypted.toString();
};

module.exports = { encrypt, decrypt };
