import { enumField, optionalString, requireObject, requireString } from './common.js';

export const CHANNELS = ['whatsapp', 'sms'];

export function validateMessageCreate(body) {
  const b = requireObject(body);
  return {
    customerId: requireString(b.customerId, 'Customer', { max: 64 }),
    text: requireString(b.text, 'Message', { max: 2000 }),
    channel: enumField(b.channel ?? 'whatsapp', 'channel', CHANNELS),
    direction: enumField(b.direction ?? 'out', 'direction', ['out', 'in']),
  };
}

export function validateThreadRead(body) {
  const b = requireObject(body);
  return { customerId: requireString(b.customerId, 'Customer', { max: 64 }) };
}
