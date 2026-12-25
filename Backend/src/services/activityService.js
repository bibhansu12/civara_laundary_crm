import { ACTIVITY_KINDS } from '../utils/activity.js';
import { ApiError } from '../utils/errors.js';
import { stateRepository } from '../repositories/index.js';

const MAX_ROWS = 500;

const instant = (value, label) => {
  if (!value) return null;
  const d = new Date(String(value));
  if (Number.isNaN(d.getTime())) throw ApiError.badRequest(`${label} is not a valid date.`);
  return d.toISOString();
};

/** Newest first. from and to are instants (to is not included), so the page decides where a day starts. */
export async function listActivity(query) {
  const kind = String(query.kind || '');
  if (kind && !ACTIVITY_KINDS.includes(kind)) throw ApiError.badRequest('Unknown kind of activity.');
  const limit = Math.min(MAX_ROWS, Math.max(1, Number.parseInt(query.limit, 10) || 50));
  return stateRepository.listActivity({
    kind, limit, from: instant(query.from, 'From'), to: instant(query.to, 'To'),
    actorId: String(query.actor || '').slice(0, 191), q: String(query.q || '').trim().slice(0, 100),
  });
}

export async function getActivity(id) {
  const found = await stateRepository.getActivity(id);
  if (!found) throw ApiError.notFound('Activity not found.');
  return found;
}
