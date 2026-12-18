import { stateRepository } from '../repositories/index.js';

/** Full CRM snapshot (same shape as the frontend's db object, without admin password hashes). */
export function getState() {
  return stateRepository.getPublicState();
}

/** Backup snapshot of the signed-in user's workspace: data only, never login secrets. */
export function getBackup() {
  return stateRepository.getBackup();
}
