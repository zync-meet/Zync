const REFERENCE =
  /(?:\b(close[sd]?|fix(?:e[sd])?|resolve[sd]?|complete[sd]?|finish(?:es|ed)?)[:\s]+)?(?<![\w/-])(TASK-|#)(\d{1,9})\b/gi;

/**
 * The tasks a commit or pull request names. "TASK-12" is a Zync task; "#12" is
 * always an Issue on GitHub. "Fixes TASK-12" also asks to finish the task.
 */
const findTaskRefs = (text) => {
  const refs = new Map();
  for (const [, closing, prefix, digits] of String(text || '').matchAll(REFERENCE)) {
    const ref = { kind: prefix === '#' ? 'issue' : 'task', number: Number(digits), closes: Boolean(closing) };
    const key = `${ref.kind}:${ref.number}`;
    refs.set(key, { ...ref, closes: ref.closes || Boolean(refs.get(key)?.closes) });
  }
  return [...refs.values()];
};

module.exports = { findTaskRefs };
