/**
 * Which user fields may leave the server.
 *
 * PUBLIC_USER_FIELDS is an allowlist: a new private field on the User model
 * stays private until someone adds it here on purpose.
 */

/** What teammates and project members may see about each other. */
const PUBLIC_USER_FIELDS = [
  'uid',
  'email',
  'displayName',
  'firstName',
  'lastName',
  'photoURL',
  'status',
  'lastSeen',
  'timezone',
  'country',
  'countryCode',
  'city',
  'role',
  'teamMemberships',
  'githubIntegration.connected',
  'githubIntegration.username',
  'createdAt',
].join(' ');

/** Secrets that are never sent, not even to the user they belong to. */
const SECRET_PATHS = [
  'githubIntegration.accessToken',
  'googleIntegration.accessToken',
  'googleIntegration.refreshToken',
  'fcmTokens',
  'deleteConfirmationCode',
  'deleteConfirmationExpires',
  'phoneVerificationCode',
  'phoneVerificationCodeExpires',
  'securityPin',
];

/** Mongo projection for a user reading their own record. */
const OWN_USER_FIELDS = SECRET_PATHS.filter((path) => path !== 'securityPin') // select:false in the schema
  .map((path) => `-${path}`)
  .join(' ');

/** Same rule as OWN_USER_FIELDS, for documents that are already loaded. */
const stripPrivateUserFields = (user) => {
  if (!user) return user;
  const copy = { ...user };
  for (const path of SECRET_PATHS) {
    const [field, key] = path.split('.');
    if (!key) {
      delete copy[field];
    } else if (copy[field] && typeof copy[field] === 'object') {
      const nested = { ...copy[field] };
      delete nested[key];
      copy[field] = nested;
    }
  }
  return copy;
};

module.exports = { PUBLIC_USER_FIELDS, OWN_USER_FIELDS, stripPrivateUserFields };
