import { stockMove } from '../services/inventoryService.js';

export async function stock(req, res) {
  res.json(await stockMove(req.params.id, req.body, req.staff.id));
}
