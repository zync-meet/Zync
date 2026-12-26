/**
 * authed-socket.ts
 *
 * Creates Socket.IO connections authenticated with a Firebase ID token.
 *
 * The backend verifies the token in the handshake (`auth: { token }`) and
 * derives the user identity from it — the `userId` query parameter is no
 * longer trusted by the server. Every socket namespace must be created
 * through this helper so that:
 *
 *   1. The token is sent in the (non-URL) auth field, not the query string.
 *   2. The token is refreshed automatically before each reconnection
 *      attempt, since ID tokens expire after ~1 hour.
 *   3. No connection is attempted while logged out (the server would
 *      reject it anyway).
 */
import { io, type Socket } from 'socket.io-client';
import { auth } from '@/lib/firebase';

export interface AuthedSocketOptions {
  query?: Record<string, string>;
  transports?: ('websocket' | 'polling')[];
  reconnection?: boolean;
  reconnectionAttempts?: number;
  reconnectionDelay?: number;
}

/**
 * Create an authenticated Socket.IO connection.
 *
 * The socket is returned immediately (handlers can be attached right away);
 * the ID token is fetched as part of the handshake. If there is no logged-in
 * user, the socket stays disconnected.
 */
export function createAuthedSocket(url: string, options: AuthedSocketOptions = {}): Socket {
  const socket = io(url, {
    query: options.query,
    transports: options.transports ?? ['websocket', 'polling'],
    reconnection: options.reconnection ?? true,
    reconnectionAttempts: options.reconnectionAttempts ?? Infinity,
    reconnectionDelay: options.reconnectionDelay ?? 1000,
    // Defer the first connect until we know a user is signed in.
    autoConnect: false,
    // Called by socket.io for every (re)connect, so an expired token is never resent.
    auth: (cb) => {
      const user = auth.currentUser;
      if (!user) {
        cb({});
        return;
      }
      user
        .getIdToken()
        .then((token) => cb({ token }))
        .catch(() => cb({})); // the server rejects the handshake
    },
  });

  // Stays disconnected while logged out. connect() is synchronous on purpose:
  // a caller that disconnects right away (React cleanup) really cancels it.
  if (auth.currentUser) {
    socket.connect();
  }

  return socket;
}
