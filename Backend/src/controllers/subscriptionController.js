import {
  cancelSubscription, createSubscription, listSubscriptions, updateSubscriptionPrice,
} from '../services/subscriptionService.js';

export function list(_req, res) {
  res.json(listSubscriptions());
}

export async function create(req, res) {
  res.status(201).json(await createSubscription(req.body, req.staff.id));
}

export async function updatePrice(req, res) {
  res.json(await updateSubscriptionPrice(req.params.id, req.body.price));
}

export async function cancel(req, res) {
  res.json(await cancelSubscription(req.params.id, req.body.reason));
}
