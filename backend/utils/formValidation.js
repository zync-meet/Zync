/**
 * Small input validators shared by public form routes.
 */
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;
const EMAIL_FORBIDDEN_RE = /[<>"',;:()[\]\\]/;
const GITHUB_USERNAME_RE = /^[A-Za-z0-9](?:[A-Za-z0-9-]{0,38})$/;

const isString = (v) => typeof v === 'string';

const isValidEmail = (v) =>
  isString(v) && v.length <= 254 && EMAIL_RE.test(v.trim()) && !EMAIL_FORBIDDEN_RE.test(v);

const isValidGithubUsername = (v) => isString(v) && GITHUB_USERNAME_RE.test(v.trim());

// Collapse CR/LF and other control chars so a value can never inject email
// headers (Subject, To, ...) or forge log lines.
const stripControlChars = (v) =>
  String(v == null ? '' : v).replace(/[\u0000-\u001f\u007f]+/g, ' ').trim();

// Only accept real GitHub profile URLs; anything else is dropped.
const safeGithubProfileUrl = (v) => {
  if (!isString(v)) return null;
  try {
    const u = new URL(v.trim());
    if (u.protocol !== 'https:' || u.hostname !== 'github.com') return null;
    return u.toString();
  } catch {
    return null;
  }
};

module.exports = {
  isValidEmail,
  isValidGithubUsername,
  stripControlChars,
  safeGithubProfileUrl,
};
