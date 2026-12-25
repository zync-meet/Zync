const MESSAGES: Record<string, string> = {
  'invalid-credential': 'The email address or the password is not right.',
  'wrong-password': 'The email address or the password is not right.',
  'user-not-found': 'The email address or the password is not right.',
  'invalid-login-credentials': 'The email address or the password is not right.',
  'invalid-email': 'This does not look like an email address.',
  'email-already-in-use': 'There is already an account with this email address. Log in, or reset the password.',
  'weak-password': 'Choose a longer password.',
  'password-does-not-meet-requirements': 'Choose a stronger password.',
  'too-many-requests': 'Too many tries. Wait a few minutes, or reset your password.',
  'user-disabled': 'This account was switched off. Please contact support.',
  'network-request-failed': 'No connection. Check your internet and try again.',
  'popup-blocked': 'Your browser blocked the login window. Allow pop-ups for Zync and try again.',
  'operation-not-allowed': 'This way to log in is not switched on.',
  'unauthorized-domain': 'Logging in does not work from this address.',
  'credential-already-in-use': 'This account already belongs to another Zync account.',
  'invalid-custom-token': 'This login link is no longer valid. Please log in again.',
  'custom-token-mismatch': 'This login link is no longer valid. Please log in again.',
  'requires-recent-login': 'Please log in again first.',
};

const CANCELLED = ['popup-closed-by-user', 'cancelled-popup-request', 'user-cancelled'];

/** What went wrong with a login, in plain words. Null when the person just closed the login window. */
export const authMessage = (error: unknown): string | null => {
  const code = String((error as { code?: string })?.code || '').replace(/^auth\//, '');
  if (CANCELLED.includes(code)) { return null; }
  return MESSAGES[code] || 'That did not work. Please try again.';
};
