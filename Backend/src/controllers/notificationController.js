import {
  clearNotifications, listNotifications, markAllNotificationsRead, markNotificationRead,
} from '../services/notificationService.js';

export function list(_req, res) {
  res.json(listNotifications());
}

export async function markOne(req, res) {
  res.json(await markNotificationRead(req.params.id));
}

export async function markAll(_req, res) {
  res.json(await markAllNotificationsRead());
}

export async function clear(_req, res) {
  res.json(await clearNotifications());
}
