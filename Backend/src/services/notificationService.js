import { nowIso, uid } from '../utils/util.js';
import { ApiError } from '../utils/errors.js';
import { stateRepository } from '../repositories/index.js';
import { findById } from '../repositories/collectionRepository.js';

/** Push an in-app notification (identical to StoreContext.notify). */
export function notify(d, { title, body, tone = 'blue', link = '' }) {
  d.notifications.unshift({ id: uid('ntf'), title, body, tone, link, at: nowIso(), read: false });
  d.notifications = d.notifications.slice(0, 60);
}

export function markNotificationRead(id) {
  return stateRepository.mutate((d) => {
    const n = findById(d, 'notifications', id);
    if (!n) throw ApiError.notFound('Notification not found.');
    n.read = true;
    return n;
  });
}

export function markAllNotificationsRead() {
  return stateRepository.mutate((d) => {
    let updated = 0;
    d.notifications.forEach((n) => {
      if (!n.read) {
        n.read = true;
        updated += 1;
      }
    });
    return { updated };
  });
}

export function clearNotifications() {
  return stateRepository.mutate((d) => {
    const cleared = d.notifications.length;
    d.notifications = [];
    return { cleared };
  });
}

export function listNotifications() {
  return structuredClone(stateRepository.rawState().notifications);
}

