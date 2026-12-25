import { PLACE_ROLES } from '../utils/util.js';
import { getBackup, getPlaceState, getRiderState, getState } from '../services/stateService.js';

export function state(req, res) {
  const { id, role } = req.staff;
  if (PLACE_ROLES.includes(role)) res.json(getPlaceState(role, id));
  else res.json(role === 'rider' ? getRiderState(id) : getState());
}

export function backup(_req, res) {
  res.json(getBackup());
}
