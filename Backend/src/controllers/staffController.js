import { createStaff, deleteStaff, listStaff, updateStaff } from '../services/staffService.js';

export function list(_req, res) {
  res.json(listStaff());
}

export async function create(req, res) {
  res.status(201).json(await createStaff(req.body));
}

export async function update(req, res) {
  res.json(await updateStaff(req.params.id, req.body, req.staff.id));
}

export async function remove(req, res) {
  res.json(await deleteStaff(req.params.id, req.staff.id));
}
