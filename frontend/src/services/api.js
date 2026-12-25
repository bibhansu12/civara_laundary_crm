const BASE_URL = (import.meta.env.VITE_API_BASE_URL || '/api').replace(/\/$/, '');
const TOKEN_KEY = 'civara-auth-token';

const PUBLIC_AUTH_PATHS = ['/auth/login', '/auth/signup', '/auth/bootstrap', '/auth/auto-login', '/admin/reset-demo'];

export function getToken() {
  try {
    return window.localStorage.getItem(TOKEN_KEY);
  } catch {
    return null;
  }
}

export function setToken(token) {
  try {
    if (token) window.localStorage.setItem(TOKEN_KEY, token);
    else window.localStorage.removeItem(TOKEN_KEY);
  } catch {
    // Storage blocked: session lives in memory only for this tab.
  }
}

export function clearToken() {
  setToken(null);
}

async function request(path, { method = 'GET', body, silent401 = false } = {}) {
  const token = getToken();
  const headers = { 'Content-Type': 'application/json' };
  if (token) headers.Authorization = `Bearer ${token}`;

  let response;
  try {
    response = await fetch(`${BASE_URL}${path}`, {
      method,
      headers,
      body: body === undefined ? undefined : JSON.stringify(body),
    });
  } catch {
    const error = new Error('Cannot reach the server. Check that the backend is running.');
    error.status = 0;
    throw error;
  }

  if (!response.ok) {
    let message = `Request failed with status ${response.status}`;
    try {
      const data = await response.json();
      if (data?.message) message = data.message;
    } catch {
      // Response body was not JSON; keep the default message.
    }
    const error = new Error(message);
    error.status = response.status;
    const isPublic = PUBLIC_AUTH_PATHS.some((p) => path === p || path.startsWith(`${p}?`));
    if (response.status === 401 && token && !silent401 && !isPublic) {
      window.dispatchEvent(new CustomEvent('civara:unauthorized'));
    }
    throw error;
  }

  if (response.status === 204) return null;
  const text = await response.text();
  return text ? JSON.parse(text) : null;
}

export function apiGet(path, options) {
  return request(path, { ...options, method: 'GET' });
}

export function apiPost(path, body, options) {
  return request(path, { ...options, method: 'POST', body: body ?? {} });
}

export function apiPut(path, body, options) {
  return request(path, { ...options, method: 'PUT', body: body ?? {} });
}

export function apiPatch(path, body, options) {
  return request(path, { ...options, method: 'PATCH', body: body ?? {} });
}

export function apiDelete(path, options) {
  return request(path, { ...options, method: 'DELETE' });
}
