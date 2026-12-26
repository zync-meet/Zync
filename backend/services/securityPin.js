const bcrypt = require('bcryptjs');
const User = require('../models/User');
const { RequestError } = require('../utils/requestError');

const PIN = /^\d{4,6}$/;
const MAX_ATTEMPTS = 5;
const LOCK_MS = 15 * 60 * 1000;

const load = async (uid) => {
  const user = await User.findOne({ uid }).select('+securityPin +pinFailedAttempts +pinLockedUntil').lean();
  if (!user) throw new RequestError(404, 'User not found');
  return user;
};

/** Checks a guess. Five wrong ones in a row lock the PIN for 15 minutes. */
const check = async (user, pin, wrongMessage) => {
  const now = Date.now();
  const lockedUntil = user.pinLockedUntil?.getTime() || 0;
  if (lockedUntil > now) {
    const minutes = Math.ceil((lockedUntil - now) / 60000);
    throw new RequestError(429, `Too many incorrect attempts. Try again in ${minutes} minute(s).`);
  }
  if (await bcrypt.compare(pin, user.securityPin)) {
    if (user.pinFailedAttempts || lockedUntil) {
      await User.updateOne({ uid: user.uid }, { $set: { pinFailedAttempts: 0, pinLockedUntil: null } });
    }
    return;
  }
  const after = await User.findOneAndUpdate(
    { uid: user.uid },
    { $inc: { pinFailedAttempts: 1 } },
    { returnDocument: 'after', lean: true }
  ).select('+pinFailedAttempts');
  if (after?.pinFailedAttempts >= MAX_ATTEMPTS) {
    await User.updateOne(
      { uid: user.uid },
      { $set: { pinFailedAttempts: 0, pinLockedUntil: new Date(now + LOCK_MS) } }
    );
  }
  throw new RequestError(401, wrongMessage);
};

/** Throws unless this is the person's PIN. */
const checkPin = async (uid, pin) => {
  if (typeof pin !== 'string' || !pin) throw new RequestError(400, 'Security PIN is required');
  const user = await load(uid);
  if (!user.securityPin) throw new RequestError(400, 'Set a Security PIN in Settings first');
  await check(user, pin, 'Invalid Security PIN');
};

const setPin = async (uid, newPin, currentPin, withoutCurrent = false) => {
  if (typeof newPin !== 'string' || !PIN.test(newPin)) throw new RequestError(400, 'PIN must be 4-6 digits');
  const user = await load(uid);
  if (user.securityPin && !(withoutCurrent && !currentPin)) {
    if (typeof currentPin !== 'string' || !currentPin) throw new RequestError(400, 'Current PIN required');
    await check(user, currentPin, 'Invalid current PIN');
  }
  const securityPin = await bcrypt.hash(newPin, 10);
  await User.updateOne({ uid }, { $set: { securityPin, pinFailedAttempts: 0, pinLockedUntil: null } });
};

module.exports = { checkPin, setPin };
