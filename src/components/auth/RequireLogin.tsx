import { useEffect, useRef, useState, type ReactNode } from 'react';
import { Navigate, useLocation } from 'react-router-dom';
import { onAuthStateChanged } from 'firebase/auth';
import { auth } from '@/lib/firebase';
import { rememberPage } from '@/lib/postLoginRedirect';

/** Shows a page only to people who are logged in, and brings the others back to it after they logged in. */
export const RequireLogin = ({ children }: { children: ReactNode }) => {
  const [uid, setUid] = useState<string | null | undefined>(auth.currentUser?.uid);
  const wasLoggedIn = useRef(Boolean(uid));
  const { pathname, search } = useLocation();

  useEffect(() => onAuthStateChanged(auth, (user) => {
    if (user) { wasLoggedIn.current = true; }
    setUid(user?.uid ?? null);
  }), []);

  if (uid === undefined) { return <div className="min-h-screen w-full bg-background" />; }
  if (uid === null) {
    // Not after logging out: the next person on this computer starts at the beginning.
    if (!wasLoggedIn.current) { rememberPage(pathname + search); }
    return <Navigate to="/login" replace />;
  }
  return <>{children}</>;
};
