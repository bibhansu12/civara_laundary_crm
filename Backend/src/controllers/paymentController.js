import { deletePayment, listPayments, receiveFromRider, receiveRiderCash, recordPayment } from '../services/paymentService.js';

export function list(_req, res) {
  res.json(listPayments());
}

export async function create(req, res) {
  res.status(201).json(await recordPayment(req.body, req.staff.id));
}

export async function handover(req, res) {
  res.json(await receiveRiderCash(req.body, req.staff.id));
}

export async function fromRider(req, res) {
  res.json(await receiveFromRider(req.body, req.staff.id));
}

export async function remove(req, res) {
  res.json(await deletePayment(req.params.id));
}
