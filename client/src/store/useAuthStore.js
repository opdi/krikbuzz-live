import { create } from 'zustand';

/**
 * Centralized JWT & user session store.
 * Trade-off: Storing the demo JWT in localStorage survives page reloads across
 * the SPA, though in a hardened production deployment an HttpOnly cookie would
 * better mitigate XSS token theft.
 */
const STORAGE_KEY = 'krikbuzz_auth_session';

function loadInitialSession() {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return { token: null, user: null };
    const parsed = JSON.parse(raw);
    if (typeof parsed?.token === 'string' && parsed?.user?.id) {
      return { token: parsed.token, user: parsed.user };
    }
  } catch {
    // Ignore corrupted storage
  }
  return { token: null, user: null };
}

const initial = loadInitialSession();

export const useAuthStore = create((set) => ({
  token: initial.token,
  user: initial.user,

  setAuth(token, user) {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify({ token, user }));
    } catch {
      // Ignore storage quota errors
    }
    set({ token, user });
  },

  logout() {
    try {
      localStorage.removeItem(STORAGE_KEY);
    } catch {
      // Ignore storage errors
    }
    set({ token: null, user: null });
  },
}));
