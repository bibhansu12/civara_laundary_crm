import { createMessage, listMessages, markThreadRead } from '../services/messageService.js';

export function list(_req, res) {
  res.json(listMessages());
}

export async function create(req, res) {
  res.status(201).json(await createMessage(req.body));
}

export async function readThread(req, res) {
  res.json(await markThreadRead(req.body.customerId));
}
