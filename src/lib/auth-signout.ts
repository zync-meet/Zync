import { signOut, type Auth } from "firebase/auth";
import { queryClient } from "@/lib/query-client";
import { prepareSignOut } from "@/lib/outbox";
import { forgetPush } from "@/hooks/use-push-notifications";
import { clearQueryCache } from "@/lib/query-persister";

/** Clears TanStack Query memory + persisted localStorage cache, then signs out. */
export async function signOutAndClearState(auth: Auth): Promise<void> {
  try {
    await prepareSignOut(auth?.currentUser?.uid);
  } catch (e) {
    console.warn("Failed to clear what is kept on this device:", e);
  }
  try {
    await forgetPush(auth?.currentUser?.uid);
  } catch (e) {
    console.warn("The server could not be told to stop notifications for this device:", e);
  }
  try {
    queryClient.clear();
  } catch (e) {
    console.warn("Failed to clear query client:", e);
  }

  try {
    clearQueryCache();
  } catch (e) {
    console.warn("Failed to clear query cache:", e);
  }

  try {
    localStorage.removeItem('ZYNC-active-section');
    sessionStorage.clear();
  } catch (e) {
    console.warn("Failed to clear storage on signout:", e);
  }

  try {
    if (auth) {
      await signOut(auth);
    }
  } catch (e) {
    console.warn("Firebase signOut failed:", e);
  }
}
