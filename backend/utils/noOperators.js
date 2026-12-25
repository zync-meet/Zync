/**
 * MongoDB reads an object like { "$ne": null } in place of a value as a
 * question. Nobody needs to send one, so such a request is refused before any
 * route sees it. (Addresses are safe: Express reads them as plain text.)
 */
const hasOperator = (value) => {
  const open = [value];
  while (open.length > 0) {
    const item = open.pop();
    if (item === null || typeof item !== 'object') continue;
    for (const key of Object.keys(item)) {
      if (key.startsWith('$')) return true;
      open.push(item[key]);
    }
  }
  return false;
};

const refuseOperators = (req, res, next) =>
  hasOperator(req.body) ? res.status(400).json({ message: 'Invalid request' }) : next();

module.exports = { refuseOperators };
