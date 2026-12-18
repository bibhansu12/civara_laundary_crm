import { normalizeSettings } from '../models/settingsModel.js';
import { stateRepository } from '../repositories/index.js';

/** Apply a validated settings patch and normalise the result (numbers, permissions, templates). */
export function updateSettings({ section, patch }) {
  return stateRepository.mutate((d) => {
    if (section === 'slots') {
      d.settings.slots = patch;
    } else if (section === 'permissions') {
      const next = { ...d.settings.permissions };
      Object.keys(patch).forEach((role) => {
        next[role] = patch[role];
      });
      d.settings.permissions = next;
    } else if (section === 'templates') {
      d.settings.templates = { ...d.settings.templates, ...patch };
    } else if (section) {
      d.settings[section] = { ...d.settings[section], ...patch };
    } else {
      Object.assign(d.settings, patch);
    }
    d.settings = normalizeSettings(d.settings);
    return d.settings;
  });
}

export function getSettings() {
  return structuredClone(stateRepository.rawState().settings);
}

