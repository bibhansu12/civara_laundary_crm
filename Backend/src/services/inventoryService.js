import { ApiError } from '../utils/errors.js';
import { nowIso, round2, uid } from '../utils/util.js';
import { stateRepository } from '../repositories/index.js';
import { findById } from '../repositories/collectionRepository.js';
import { notify } from './notificationService.js';

/**
 * Adjust stock by `qty` (+ in / - out), log the move and raise a low-stock
 * notification only when the item crosses its reorder level downwards.
 */
export function stockMove(itemId, { qty, reason }, actorId) {
  return stateRepository.mutate((d) => {
    const item = findById(d, 'inventory', itemId);
    if (!item) throw ApiError.notFound('Inventory item not found.');
    const before = Number(item.qty || 0);
    item.qty = Math.max(0, round2(before + qty));
    const move = { id: uid('stk'), itemId, qty, kind: qty >= 0 ? 'in' : 'out', reason, at: nowIso(), by: actorId };
    d.stockMoves.unshift(move);
    const reorderLevel = Number(item.reorderLevel || 0);
    if (before > reorderLevel && item.qty <= reorderLevel) {
      notify(d, { title: 'Stock running low', body: `${item.name} is down to ${item.qty} ${item.unit}.`, tone: 'amber', link: '/inventory' });
    }
    return { item, move };
  });
}
