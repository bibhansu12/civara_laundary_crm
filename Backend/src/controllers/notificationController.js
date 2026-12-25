import {
  clearNotifications, listNotifications, markAllNotificationsRead, markNotificationRead,
} from '../services/notificationService.js';

export function list(req, res) {
  res.json(listNotifications(req.staff));
}

export async function markOne(req, res) {
  res.json(await markNotificationRead(req.params.id, req.staff));
}

export async function markAll(req, res) {
  res.json(await markAllNotificationsRead(req.staff));
}

export async function clear(req, res) {
  res.json(await clearNotifications(req.staff));
}
