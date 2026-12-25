import {
  assignRiders, cancelOrder, cancelOrders, createOrder, deleteOrder, editOrder, listOrders, setOrderStatus, setOrdersStatus, updateOrder,
} from '../services/orderService.js';

export function list(_req, res) {
  res.json(listOrders());
}

export async function create(req, res) {
  res.status(201).json(await createOrder(req.body, req.staff.id));
}

/** PUT: full edit (recalculates totals + history entry). */
export async function edit(req, res) {
  res.json(await editOrder(req.params.id, req.body, req.staff.id));
}

/** PATCH: partial field update (no history entry). */
export async function patch(req, res) {
  res.json(await updateOrder(req.params.id, req.body));
}

export async function remove(req, res) {
  res.json(await deleteOrder(req.params.id));
}

export async function status(req, res) {
  res.json(await setOrderStatus(req.params.id, req.body.status, req.body.note, req.staff.id));
}

export async function bulkStatus(req, res) {
  res.json(await setOrdersStatus(req.body.ids, req.body.status, req.body.note, req.staff.id));
}

export async function bulkAssign(req, res) {
  res.json(await assignRiders(req.body, req.staff.id));
}

export async function cancel(req, res) {
  res.json(await cancelOrder(req.params.id, req.body.reason, req.staff.id));
}

export async function bulkCancel(req, res) {
  res.json(await cancelOrders(req.body.ids, req.body.reason, req.staff.id));
}
