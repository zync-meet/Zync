import { describe, expect, it } from 'vitest';
import { authMessage } from './auth-messages';

describe('authMessage', () => {
  it('does not tell whether an account exists', () => {
    expect(authMessage({ code: 'auth/user-not-found' })).toBe(authMessage({ code: 'auth/wrong-password' }));
  });
  it('says nothing when the person closed the window', () => {
    expect(authMessage({ code: 'auth/popup-closed-by-user' })).toBeNull();
  });
  it('never shows the raw text of an unknown error', () => {
    expect(authMessage(new Error('Firebase: Error (auth/internal-error).'))).toBe('That did not work. Please try again.');
  });
});
