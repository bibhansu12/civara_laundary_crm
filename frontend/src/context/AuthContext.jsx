import { createContext, useCallback, useEffect, useMemo, useState } from 'react';
import { apiGet, apiPatch, apiPost, clearToken, getToken, setToken } from '../services/api';
import { useStore } from './StoreContext';
import { ROLE_LABEL } from '../utils/constants';

export const AuthContext = createContext(null);

const withLabel = (staff) => (staff ? { ...staff, roleLabel: ROLE_LABEL[staff.role] } : null);

export function AuthProvider({ children }) {
  const { db, reload, resetState, flush, setActor } = useStore();
  const [user, setUser] = useState(null);
  const [ready, setReady] = useState(false);
  const [bootstrap, setBootstrap] = useState({ shop: null, demo: null });

  const refreshBootstrap = useCallback(async () => {
    try {
      const data = await apiGet('/auth/bootstrap', { auth: false });
      setBootstrap({ shop: data?.shop ?? null, demo: data?.demo ?? null });
      return data;
    } catch {
      return null;
    }
  }, []);

  useEffect(() => {
    refreshBootstrap();
  }, [refreshBootstrap]);

  const clearSession = useCallback(() => {
    clearToken();
    setActor(null);
    resetState();
    setUser(null);
    refreshBootstrap();
  }, [refreshBootstrap, resetState, setActor]);

  // Restore the session from the stored bearer token.
  useEffect(() => {
    let cancelled = false;
    (async () => {
      const token = getToken();
      if (!token) {
        setReady(true);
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
      } finally {
        if (!cancelled) setReady(true);
      }
    })();
    return () => { cancelled = true; };
  }, [reload, resetState, setActor]);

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
    clearSession();
  }, [clearSession, flush]);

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
    const perms = db.settings?.permissions?.[user.role] ?? [];
    return perms.includes('*') || perms.includes(key);
  }, [user, db.settings?.permissions]);

  const shop = (user ? db.settings?.shop : null) ?? bootstrap.shop ?? null;

  const value = useMemo(() => ({
    user: withLabel(user),
    shop,
    demo: bootstrap.demo,
    isAuthenticated: Boolean(user),
    ready,
    login,
    signup,
    logout,
    updateAccount,
    can,
    refreshBootstrap,
  }), [user, shop, bootstrap.demo, ready, login, signup, logout, updateAccount, can, refreshBootstrap]);

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export default AuthContext;
