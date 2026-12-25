import { ApiError } from '../utils/errors.js';
import { COLLECTION_KEYS } from '../models/stateModel.js';
import { isPlainObject } from './common.js';

/** Body for POST /api/admin/import is the backup JSON itself. */
export function validateImport(body) {
  if (!isPlainObject(body) || body.version !== 2 || !Array.isArray(body.orders)) {
    throw ApiError.badRequest('This file is not a Civara backup.');
  }
  for (const key of COLLECTION_KEYS) {
    // Older backups were made before these lists existed.
    if (body[key] === undefined && ['plans', 'subscriptions', 'pickupRequests', 'warehouseTrips', 'riderEarnings'].includes(key)) continue;
    if (!Array.isArray(body[key])) throw ApiError.badRequest('This file is not a Civara backup.');
    if (body[key].length > 200_000) throw ApiError.badRequest('This backup is too large to import.');
  }
  if (!isPlainObject(body.settings)) throw ApiError.badRequest('This file is not a Civara backup.');
  return body;
}
