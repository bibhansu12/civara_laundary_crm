import { placeState, riderState } from '../models/stateModel.js';
import { stateRepository } from '../repositories/index.js';

/** Full CRM snapshot (same shape as the frontend's db object, without admin password hashes or the riders' own notifications). */
export function getState() {
  const state = stateRepository.getPublicState();
  return { ...state, notifications: state.notifications.filter((n) => !n.staffId) };
}

/** What a rider's phone receives: their own runs and the contacts needed for them, nothing else. */
export function getRiderState(riderId) {
  return riderState(stateRepository.getPublicState(), riderId);
}

/** What a warehouse or washing login receives: the clothes of that place and the riders, no other shop data. */
export function getPlaceState(place, staffId) {
  return placeState(stateRepository.getPublicState(), place, staffId);
}

/** Backup snapshot of the signed-in user's workspace: data only, never login secrets. */
export function getBackup() {
  return stateRepository.getBackup();
}
