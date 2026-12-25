import { applyWebsitePrices, clearAll, importData, resetDemo } from '../services/adminService.js';
import { stateRepository } from '../repositories/index.js';
import { bearerToken } from '../middlewares/auth.js';
import { backup } from './stateController.js';

export async function reset(req, res) {
  let targetId = null;
  let resetCredentials = false;
  const token = bearerToken(req);
  if (token) {
    const session = await stateRepository.findSession(token);
    const user = session ? stateRepository.findUserById(session.staffId) : null;
    if (user?.active) targetId = user.id;
  }
  if (!targetId) resetCredentials = true;
  res.json(await resetDemo(targetId, { resetCredentials }));
}

export async function clear(_req, res) {
  res.json(await clearAll());
}

export async function websitePrices(_req, res) {
  res.json(await applyWebsitePrices());
}

export async function restore(req, res) {
  res.json(await importData(req.body));
}

export { backup };
