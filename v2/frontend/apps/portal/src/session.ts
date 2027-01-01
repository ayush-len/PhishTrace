import { createClient } from "@phishtrace/shared";

const KEY = "pt_portal_session";

export interface StoredSession {
  token: string;
  expiresAt: string;
  userId: string;
  displayName: string;
}

export function loadSession(): StoredSession | null {
  try {
    const raw = sessionStorage.getItem(KEY);
    return raw ? (JSON.parse(raw) as StoredSession) : null;
  } catch {
    return null;
  }
}

export function saveSession(s: StoredSession | null) {
  try {
    if (s) sessionStorage.setItem(KEY, JSON.stringify(s));
    else sessionStorage.removeItem(KEY);
  } catch {
    /* storage unavailable: the session simply will not survive a reload */
  }
}

let onUnauthorized: () => void = () => {};
export const setUnauthorizedHandler = (fn: () => void) => (onUnauthorized = fn);

export const api = createClient({
  getToken: () => loadSession()?.token ?? null,
  onUnauthorized: () => onUnauthorized(),
});
