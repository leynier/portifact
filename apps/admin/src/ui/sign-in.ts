// Signing in again without leaving the page. Actions need an Access token issued within the hour
// (`recentLogin`); reading keeps the whole Access session. Access issues a new token only when
// the panel's own Access cookie is gone, so the panel ends it with the application's logout and
// opens itself again at /signed-in in a popup: Access signs the operator in there (at once when
// its own session still holds) and redirects back, and that page tells this one and closes. The
// page and the form it came from stay as they were, so the action can be retried at once.
import { AdminWhoAmI } from "@portifact/contracts/admin";
import { getJson } from "./api.ts";

/** Where the popup lands after Access signed the operator in. */
export const SIGNED_IN_PATH = "/signed-in";
/** Cloudflare Access's logout of this application only (its cookie on this host). */
export const ACCESS_LOGOUT = "/cdn-cgi/access/logout";
const CHANNEL = "portifact-admin.sign-in";
/** Set before signing in again in this tab, so the form reopens itself after the page loads. */
const RESUME_KEY = "portifact-admin.resume";
const POLL_MS = 1500;
const GIVE_UP_MS = 5 * 60_000;

export type SignInOutcome = "signed_in" | "still_old" | "cancelled" | "timeout" | "reloading";

/** Who is signed in now, or null while Access has no session for this tab. */
async function whoAmI(): Promise<AdminWhoAmI | null> {
  try {
    return await getJson("/api/me", AdminWhoAmI);
  } catch {
    return null;
  }
}

/** Ends this application's Access session; a failure leaves the next sign-in to Access. */
async function endAccessSession(): Promise<void> {
  try {
    await fetch(ACCESS_LOGOUT, { credentials: "same-origin", redirect: "manual" });
  } catch {
    // The popup still opens the panel; Access decides whether it asks again.
  }
}

/**
 * Signs in again in a popup and resolves when a token that may act arrived (`signed_in`), when
 * Access gave the same old sign-in back (`still_old`), when `signal` cancels it or after five
 * minutes. Call it straight from a click, so the browser lets the popup open. Without a popup it
 * signs in in this tab: `resume` is remembered and the page loads again (`reloading`). A closed
 * popup is not the end: an identity provider's opener policy makes the popup look closed while
 * the operator is still signing in there, so only the session itself tells.
 */
export async function signInAgain(resume: string, signal: AbortSignal): Promise<SignInOutcome> {
  const popup = window.open("", "portifact-admin-sign-in", "popup,width=520,height=720");
  if (!popup) {
    rememberResume(resume);
    await endAccessSession();
    window.location.reload();
    return "reloading";
  }
  const before = await whoAmI();
  await endAccessSession();
  popup.location.href = SIGNED_IN_PATH;
  return new Promise((resolve) => {
    const channel = "BroadcastChannel" in window ? new BroadcastChannel(CHANNEL) : null;
    const started = Date.now();
    let settled = false;
    const finish = (outcome: SignInOutcome) => {
      if (settled) return;
      settled = true;
      clearInterval(timer);
      channel?.close();
      signal.removeEventListener("abort", cancel);
      if (!popup.closed) popup.close();
      resolve(outcome);
    };
    const cancel = () => finish("cancelled");
    const check = async () => {
      const me = await whoAmI();
      // No session yet: the popup is still at Access or the identity provider.
      if (me === null || settled) return;
      if (before !== null && me.signedInAt <= before.signedInAt) {
        finish("still_old");
        return;
      }
      finish(me.canActUntil > Date.now() ? "signed_in" : "still_old");
    };
    signal.addEventListener("abort", cancel);
    if (channel) channel.onmessage = () => void check();
    const timer = setInterval(() => {
      if (Date.now() - started > GIVE_UP_MS) finish("timeout");
      else void check();
    }, POLL_MS);
  });
}

/** What /signed-in does in the popup: tells the page that opened it, then closes. */
export function announceSignedIn(): boolean {
  if ("BroadcastChannel" in window) {
    const channel = new BroadcastChannel(CHANNEL);
    channel.postMessage("signed-in");
    channel.close();
  }
  // Closes the popup where the browser allows it; the page says so where it does not.
  window.close();
  return window.closed;
}

function rememberResume(resume: string) {
  try {
    sessionStorage.setItem(RESUME_KEY, resume);
  } catch {
    // The attempt itself is kept; only reopening the form by itself is lost.
  }
}

/** Whether the form named `resume` should reopen after signing in in this tab; asked once. */
export function takeResume(resume: string): boolean {
  try {
    if (sessionStorage.getItem(RESUME_KEY) !== resume) return false;
    sessionStorage.removeItem(RESUME_KEY);
    return true;
  } catch {
    return false;
  }
}
