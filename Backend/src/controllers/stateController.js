import { getBackup, getState } from '../services/stateService.js';

export function state(_req, res) {
  res.json(getState());
}

export function backup(_req, res) {
  res.json(getBackup());
}
