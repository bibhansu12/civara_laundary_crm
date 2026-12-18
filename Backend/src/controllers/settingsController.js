import { getSettings, updateSettings } from '../services/settingsService.js';

export function get(_req, res) {
  res.json(getSettings());
}

export async function update(req, res) {
  res.json(await updateSettings(req.body));
}
