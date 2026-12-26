import { clsx, type ClassValue } from "clsx";
import { twMerge } from "tailwind-merge";

export const API_BASE_URL = import.meta.env.DEV ? "" : (import.meta.env.VITE_API_URL || "");
export const SOCKET_BASE_URL =
  import.meta.env.VITE_SOCKET_URL ||
  (import.meta.env.DEV ? "http://localhost:5000" : (import.meta.env.VITE_API_URL || ""));

export function cn(...inputs: ClassValue[]) {
  // First runs the inputs through clsx to handle conditionals/objects, then passes the result to twMerge to resolve any Tailwind specific conflicts.
  return twMerge(clsx(inputs));
}

export function getFullUrl(path: string | undefined | null) {
  if (!path) { return ''; }
  // Immediately returns the original path if it is already a fully qualified external URL or a local blob URL.
  if (path.startsWith('http') || path.startsWith('blob:')) { return path; }
  return `${API_BASE_URL}${path.startsWith('/') ? '' : '/'}${path}`;
}

/**
 * Prefer backend user when it has a real uid; otherwise use Firebase user.
 * Avoids treating `{}` or stale cache as valid (which made the UI show "User").
 */
export function pickUserForDisplay(userData: any, firebaseUser: any | null | undefined) {
  if (userData && typeof userData === "object" && userData.uid) {
    // Prioritizes returning the backend user data as it likely contains custom profile fields not present in Firebase.
    return userData;
  }
  // Falls back to returning the Firebase user object, or explicitly null if both are missing.
  return firebaseUser ?? null;
}

export function getUserName(user: any) {
  if (!user) { return "User"; }
  return user.displayName ||
    (user.firstName ? `${user.firstName} ${user.lastName || ''}`.trim() : null) ||
    user.name ||
    user.email?.split('@')[0] ||
    "User"; // Final fallback to "User" if none of the above are present.
}

export function getUserInitials(user: any) {
  const name = getUserName(user).trim();
  const [first = '', ...rest] = (name === 'User' && user?.email ? user.email : name).split(/\s+/);
  return (rest.length ? first[0] + rest[rest.length - 1][0] : first.slice(0, 2)).toUpperCase() || '?';
}
