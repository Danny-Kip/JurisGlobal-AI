// The login token lives in sessionStorage, which the browser clears when the tab closes.
// Later hardening task: move it to httpOnly, Secure cookies.
import type { Stage } from "./types";

const TOKEN = "jg_token";
const PENDING = "jg_pending";

const store = (): Storage | null =>
  typeof window === "undefined" ? null : window.sessionStorage;

export const getToken = (): string | null => store()?.getItem(TOKEN) ?? null;

export const setToken = (t: string) => {
  store()?.setItem(TOKEN, t);
  store()?.removeItem(PENDING);
};

export const clearSession = () => {
  store()?.removeItem(TOKEN);
  store()?.removeItem(PENDING);
};

export interface Pending {
  token: string;
  stage: Exclude<Stage, "full">;
}

export const setPending = (p: Pending) =>
  store()?.setItem(PENDING, JSON.stringify(p));

export const getPending = (): Pending | null => {
  try {
    const v = store()?.getItem(PENDING);
    return v ? (JSON.parse(v) as Pending) : null;
  } catch {
    return null;
  }
};