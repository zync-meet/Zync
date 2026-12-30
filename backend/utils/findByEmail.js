const { escapeRegExp } = require('./regexUtils');

/**
 * Finds a person by the full email address, in any letter case. Not when the
 * address is not confirmed: anybody can sign up with the address of somebody
 * else, and would get what is shared with that person.
 */
const byEmail = (email) => ({
  email: { $regex: `^${escapeRegExp(String(email).trim())}$`, $options: 'i' },
  emailVerified: { $ne: false },
});

module.exports = { byEmail };
