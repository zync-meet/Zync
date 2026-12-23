const CryptoJS = require('crypto-js');

const key = () => {
  if (process.env.ENCRYPTION_KEY) return process.env.ENCRYPTION_KEY;
  if (process.env.NODE_ENV === 'production') throw new Error('ENCRYPTION_KEY is required in production');
  return 'dev-only-encryption-key-123';
};

/** The person's own GitHub token as it is stored on their account, or null when it cannot be read. */
const decryptToken = (ciphertext) => {
  if (!ciphertext) return null;
  try {
    return CryptoJS.AES.decrypt(ciphertext, key()).toString(CryptoJS.enc.Utf8) || null;
  } catch (error) {
    console.error('Token decryption failed:', error.message);
    return null;
  }
};

module.exports = { decryptToken };
