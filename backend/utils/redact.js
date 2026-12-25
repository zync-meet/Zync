/**
 * Takes personal data and secrets out of everything that is logged or sent as
 * an error report: email addresses, passwords, tokens and what people wrote.
 */
const util = require('util');

const MAX_TEXT = 4000;
const HIDDEN = '[hidden]';

const RULES = [
  [/-----BEGIN [\s\S]*?(?:-----END [^-]*-----|$)/g, HIDDEN],
  // user:password@ in the address of a database or a server
  [/\b([a-z][a-z0-9+.-]{1,20}:\/\/)[^\s/@]*@/gi, `$1${HIDDEN}@`],
  [/[\w.+%-]{1,64}@[\w-]{1,63}(?:\.[\w-]{1,63})*\.[a-z]{2,24}\b/gi, '[email]'],
  [/\b(bearer|basic)\s+[\w.~+/=-]{8,}/gi, `$1 ${HIDDEN}`],
  [/\beyJ[\w-]+\.[\w-]+(?:\.[\w-]*)?/g, HIDDEN],
  [/\b(?:gh[a-z]_|github_pat_|AIza|GOCSPX-|ya29\.|gsk_|sk-|xox[a-z]-)[\w.-]{8,}/g, HIDDEN],
  [/([?&#](?:code|state|key|sig|signature|[\w-]*(?:token|secret|password))=)[^&\s"']+/gi, `$1${HIDDEN}`],
  // Mongoose and MongoDB repeat the refused text in their messages.
  [/\(`[\s\S]*?`\)/g, `(${HIDDEN})`],
  [/(for value ")[\s\S]*?(" \(type)/g, `$1${HIDDEN}$2`],
  [/(dup key: \{)[\s\S]*?\}/g, `$1 ${HIDDEN} }`],
  [/"[^"]*"\.{0,3} is not valid JSON/g, `${HIDDEN} is not valid JSON`],
];

const PRIVATE_KEY =
  /pass|secret|token|auth|cookie|credential|mail|api_?key|private_?key|^(?:text|content|body|html|title|description|config|name|displayName|firstName|lastName|phone|phoneNumber|photoURL|ip)$/i;

function redactText(text) {
  let result = String(text);
  if (result.length > MAX_TEXT) result = `${result.slice(0, MAX_TEXT)}…`;
  for (const [pattern, replacement] of RULES) result = result.replace(pattern, replacement);
  return result;
}

/** The useful part of an error. Not its request, which holds access tokens. */
function describeError(error, depth = 0) {
  const status = error.response?.status ?? error.status;
  const facts = [error.code && `code ${error.code}`, status && `status ${status}`].filter(Boolean).join(', ');
  const answer = error.response?.data?.message || error.response?.data?.error_description;
  const frames = String(error.stack || '')
    .split('\n')
    .filter((line) => /^\s+at /.test(line))
    .slice(0, 12);
  const head = redactText(
    `${error.name || 'Error'}: ${error.message}${facts ? ` (${facts})` : ''}${typeof answer === 'string' ? ` | answer: ${answer}` : ''}`
  );
  const cause =
    error.cause instanceof Error && depth < 2 ? `\n  caused by ${describeError(error.cause, depth + 1)}` : '';
  return [head, ...frames].join('\n') + cause;
}

function clean(value, depth = 0, seen = new Set()) {
  if (typeof value === 'string') return redactText(value);
  if (value === null || typeof value !== 'object') return typeof value === 'function' ? '[function]' : value;
  if (value instanceof Error) return describeError(value);
  if (value instanceof Date) return value;
  if (Buffer.isBuffer(value)) return `[${value.length} bytes]`;
  if (depth > 3 || seen.has(value)) return '[…]';
  seen.add(value);
  if (Array.isArray(value)) return value.slice(0, 20).map((item) => clean(item, depth + 1, seen));
  const plain = typeof value.toJSON === 'function' ? value.toJSON() : value;
  if (plain === null || typeof plain !== 'object') return clean(plain, depth + 1, seen);
  return Object.fromEntries(
    Object.entries(plain)
      .slice(0, 40)
      .map(([key, item]) => [key, PRIVATE_KEY.test(key) && item ? HIDDEN : clean(item, depth + 1, seen)])
  );
}

/** What `console.log(...args)` would print, without the private parts. */
function format(args) {
  return args
    .map((arg) => {
      if (arg instanceof Error) return describeError(arg);
      // One entry stays one line, so text from outside cannot pretend to be an entry.
      if (typeof arg === 'string') return redactText(arg).trim().replace(/\s*[\r\n]+\s*/g, ' ');
      return util.inspect(clean(arg), { depth: 5, breakLength: Infinity });
    })
    .join(' ')
    // eslint-disable-next-line no-control-regex
    .replace(/[\u0000-\u0008\u000b-\u001f\u007f]/g, '');
}

module.exports = { redactText, clean, format };
