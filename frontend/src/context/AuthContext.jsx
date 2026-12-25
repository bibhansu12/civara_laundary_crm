import { createContext, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { apiGet, apiPatch, apiPost, clearToken, getToken, setToken } from '../services/api';
import { useStore } from './StoreContext';
import { PLACE_ROLES, ROLE_LABEL } from '../utils/constants';

export const AuthContext = createContext(null);

// Set by Sign out: this browser then shows the sign-in page, also while login is switched off
// on the server. It stays after a sign-in, so an expired staff session does not open as the owner.
const SIGNED_OUT_KEY = 'civara-signed-out';
const readSignedOut = () => {
  try { return localStorage.getItem(SIGNED_OUT_KEY) === '1'; } catch { return false; }
};
const writeSignedOut = (on) => {
  try {
    if (on) localStorage.setItem(SIGNED_OUT_KEY, '1');
    else localStorage.removeItem(SIGNED_OUT_KEY);
  } catch {
    // Without storage the choice only lasts until the page is reloaded.
  }
};

const withLabel = (staff) => (staff ? { ...staff, roleLabel: ROLE_LABEL[staff.role] } : null);

export function AuthProvider({ children }) {
  const { db, reload, resetState, flush, setActor } = useStore();
  const [user, setUser] = useState(null);
  const [ready, setReady] = useState(false);
  const [signedOut, setSignedOut] = useState(readSignedOut);
  const signedOutRef = useRef(signedOut);
  const changeSignedOut = useCallback((on) => {
    signedOutRef.current = on;
    writeSignedOut(on);
    setSignedOut(on);
  }, []);
  // loginRequired: null until the server has answered, then false while AUTH_DISABLED is on.
  const [bootstrap, setBootstrap] = useState({ shop: null, demo: null, authDisabled: false, loginRequired: null });

  const refreshBootstrap = useCallback(async () => {
    try {
      const data = await apiGet('/auth/bootstrap', { auth: false });
      setBootstrap({
        shop: data?.shop ?? null,
        demo: data?.demo ?? null,
        authDisabled: Boolean(data?.authDisabled),
        loginRequired: !data?.authDisabled,
      });
      return data;
    } catch {
      return null;
    }
  }, []);

  useEffect(() => {
    refreshBootstrap();
  }, [refreshBootstrap]);

  // When the server runs with AUTH_DISABLED=true, open the app without the login screen.
  const autoLogin = useCallback(async () => {
    const boot = await refreshBootstrap();
    // While login is switched off every page, /rider included, opens as the owner.
    if (!boot?.authDisabled || signedOutRef.current) return;
    try {
      const data = await apiPost('/auth/auto-login', {}, { auth: false });
      setToken(data.token);
      setActor(data.user.id);
      await reload();
      setUser(data.user);
    } catch {
      // Fall back to the normal login screen.
      clearToken();
    }
  }, [refreshBootstrap, reload, setActor]);

  const clearSession = useCallback(() => {
    clearToken();
    setActor(null);
    resetState();
    setUser(null);
    setReady(false);
    autoLogin().finally(() => setReady(true));
  }, [autoLogin, resetState, setActor]);

  /** Leave the sign-in page while login is switched off: opens as the owner, as before Sign out. */
  const openWithoutLogin = useCallback(async () => {
    changeSignedOut(false);
    setReady(false);
    await autoLogin();
    setReady(true);
  }, [autoLogin, changeSignedOut]);

  // Restore the session from the stored bearer token.
  useEffect(() => {
    let cancelled = false;
    (async () => {
      const token = getToken();
      if (!token) {
        await autoLogin();
        if (!cancelled) setReady(true);
        return;
      }
      try {
        const data = await apiGet('/auth/me', { silent401: true });
        if (cancelled) return;
        setActor(data.user.id);
        await reload();
        if (cancelled) return;
        setUser(data.user);
      } catch {
        if (cancelled) return;
        clearToken();
        resetState();
        setUser(null);
        await autoLogin();
      } finally {
        if (!cancelled) setReady(true);
      }
    })();
    return () => { cancelled = true; };
  }, [autoLogin, reload, resetState, setActor]);

  // Never fall back to the login screen just because the API was briefly down (for example
  // restarting): until the server confirms login is required, keep retrying the auto-login.
  const loginRequired = bootstrap.loginRequired === null ? null : bootstrap.loginRequired || signedOut;
  useEffect(() => {
    if (!ready || user || loginRequired === true) return undefined;
    const timer = setInterval(() => { autoLogin(); }, 3000);
    return () => clearInterval(timer);
  }, [ready, user, loginRequired, autoLogin]);

  // Any authenticated request that gets a 401 signs the user out.
  useEffect(() => {
    const onUnauthorized = () => clearSession();
    window.addEventListener('civara:unauthorized', onUnauthorized);
    return () => window.removeEventListener('civara:unauthorized', onUnauthorized);
  }, [clearSession]);

  // Keep the signed-in user's role/profile in sync with staff edits so a role
  // change immediately switches the interface.
  useEffect(() => {
    if (!user) return;
    const me = db.staff.find((s) => s.id === user.id);
    if (!me) return;
    const nextName = me.name ?? user.name;
    const nextEmail = me.email ?? '';
    const nextRole = me.role ?? user.role;
    const nextActive = me.active ?? user.active;
    const nextPhone = me.phone ?? '';
    if (nextName !== user.name || nextEmail !== (user.email ?? '') || nextRole !== user.role
      || nextActive !== user.active || nextPhone !== (user.phone ?? '')) {
      setUser((prev) => (prev ? {
        ...prev, name: nextName, email: nextEmail, role: nextRole, active: nextActive, phone: nextPhone,
      } : prev));
    }
  }, [db.staff, user]);

  // Re-check the account when the tab regains focus (covers role/access changes made elsewhere).
  useEffect(() => {
    const onFocus = () => {
      if (!getToken()) return;
      apiGet('/auth/me', { silent401: true })
        .then((data) => { if (data?.user) setUser(data.user); })
        .catch((err) => { if (err?.status === 401) clearSession(); });
    };
    window.addEventListener('focus', onFocus);
    return () => window.removeEventListener('focus', onFocus);
  }, [clearSession]);

  const login = useCallback(async (email, password) => {
    const data = await apiPost('/auth/login', { email: String(email ?? '').trim().toLowerCase(), password }, { auth: false });
    setToken(data.token);
    setActor(data.user.id);
    await reload();
    setUser(data.user);
    return data.user;
  }, [reload, setActor]);

  const signup = useCallback(async (name, email, password) => {
    const data = await apiPost('/auth/signup', { name: String(name ?? '').trim(), email: String(email ?? '').trim().toLowerCase(), password }, { auth: false });
    setToken(data.token);
    setActor(data.user.id);
    await reload();
    setUser(data.user);
    return data.user;
  }, [reload, setActor]);

  const logout = useCallback(async () => {
    try {
      await flush();
      if (getToken()) await apiPost('/auth/logout', {});
    } catch {
      // Even if the server is unreachable, clear the local session.
    }
    changeSignedOut(true);
    clearSession();
  }, [changeSignedOut, clearSession, flush]);

  const updateAccount = useCallback(async (payload) => {
    const data = await apiPatch('/auth/account', payload);
    setUser(data.user);
    setActor(data.user.id);
    await reload();
    return data.user;
  }, [reload, setActor]);

  const can = useCallback((key) => {
    if (!user) return false;
    if (user.role === 'owner') return true;
    if (user.role === 'rider') return key === 'rider';
    if (PLACE_ROLES.includes(user.role)) return false;
    const perms = db.settings?.permissions?.[user.role] ?? [];
    return perms.includes('*') || perms.includes(key === 'rider' ? 'delivery' : key);
  }, [user, db.settings?.permissions]);

  const shop = (user ? db.settings?.shop : null) ?? bootstrap.shop ?? null;

  const value = useMemo(() => ({
    user: withLabel(user),
    shop,
    demo: bootstrap.demo,
    authDisabled: bootstrap.authDisabled,
    loginRequired,
    isAuthenticated: Boolean(user),
    ready,
    login,
    signup,
    logout,
    openWithoutLogin,
    updateAccount,
    can,
    refreshBootstrap,
  }), [user, shop, bootstrap.demo, bootstrap.authDisabled, loginRequired, ready, login, signup, logout, openWithoutLogin, updateAccount, can, refreshBootstrap]);

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export default AuthContext;
