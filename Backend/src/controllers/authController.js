import { autoLogin, getBootstrap, getCurrentUser, login, logout, signup, updateAccount } from '../services/authService.js';
import { loginThrottle } from '../middlewares/loginThrottle.js';
import { ApiError } from '../utils/errors.js';

export function bootstrap(_req, res) {
  res.json(getBootstrap());
}

export async function signUp(req, res) {
  const result = await signup(req.body);
  res.status(201).json(result);
}

export async function signIn(req, res) {
  const key = `${req.ip || 'unknown'}|${String(req.body.email || '').toLowerCase()}`;
  loginThrottle.check(key);
  try {
    const result = await login(req.body);
    loginThrottle.succeed(key);
    res.json(result);
  } catch (err) {
    if (err instanceof ApiError && err.status === 401) loginThrottle.fail(key);
    throw err;
  }
}

export async function autoSignIn(_req, res) {
  res.json(await autoLogin());
}

export async function signOut(req, res) {
  res.json(await logout(req.sessionToken));
}

export function me(req, res) {
  res.json({ user: getCurrentUser(req.staff.id) });
}

export async function account(req, res) {
  res.json(await updateAccount(req.staff.id, req.body));
}
