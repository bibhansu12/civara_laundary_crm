import { ApiError } from '../utils/errors.js';
import { nowIso, uid } from '../utils/util.js';
import { stateRepository } from '../repositories/index.js';
import { findById } from '../repositories/collectionRepository.js';

/**
 * Store a message. direction 'out' = sent by the shop (read), 'in' = received
 * from the customer (unread until the thread is opened).
 */
export function createMessage({ customerId, text, channel, direction }) {
  return stateRepository.mutate((d) => {
    if (!findById(d, 'customers', customerId)) throw ApiError.notFound('Customer not found.');
    const out = direction !== 'in';
    const message = {
      id: uid('msg'),
      customerId,
      direction: out ? 'out' : 'in',
      text,
      at: nowIso(),
      read: out,
      channel,
    };
    d.messages.push(message);
    return message;
  });
}

export function markThreadRead(customerId) {
  return stateRepository.mutate((d) => {
    if (!findById(d, 'customers', customerId)) throw ApiError.notFound('Customer not found.');
    let updated = 0;
    d.messages.forEach((m) => {
      if (m.customerId === customerId && !m.read) {
        m.read = true;
        updated += 1;
      }
    });
    return { updated };
  });
}

export function listMessages() {
  return structuredClone(stateRepository.rawState().messages);
}

