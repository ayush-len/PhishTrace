import { createClient } from "@phishtrace/shared";

const KEY = "pt_console_session";

export interface OfficerSession {
  token: string;
  expiresAt: string;
}

export function loadSession(): OfficerSession | null {
  try {
    const raw = sessionStorage.getItem(KEY);
    return raw ? (JSON.parse(raw) as OfficerSession) : null;
  } catch {
    return null;
  }
}

export function saveSession(s: OfficerSession | null) {
  try {
    if (s) sessionStorage.setItem(KEY, JSON.stringify(s));
    else sessionStorage.removeItem(KEY);
  } catch {
    /* storage unavailable */
  }
}

let onUnauthorized: () => void = () => {};
export const setUnauthorizedHandler = (fn: () => void) => (onUnauthorized = fn);

export const api = createClient({
  getToken: () => loadSession()?.token ?? null,
  onUnauthorized: () => onUnauthorized(),
});
