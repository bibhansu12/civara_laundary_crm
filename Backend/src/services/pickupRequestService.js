import config from '../config/index.js';
import { ApiError } from '../utils/errors.js';
import { nowIso, uid } from '../utils/util.js';
import { runWithUser } from '../utils/context.js';
import { stateRepository } from '../repositories/index.js';
import { insertFront } from '../repositories/collectionRepository.js';
import { validatePickupRequest } from '../validators/pickupRequestValidator.js';
import { notify } from './notificationService.js';

/** Requests kept per workspace; the oldest handled ones go first. */
const MAX_REQUESTS = 500;

/**
 * The shop that receives website requests: WEBSITE_OWNER_EMAIL when set,
 * else the oldest active owner (the same account AUTH_DISABLED opens).
 */
export function websiteWorkspaceId() {
  const owners = stateRepository.listUsers().filter((u) => u.active && u.role === 'owner');
  const wanted = config.websiteOwnerEmail;
  const owner = wanted
    ? owners.find((u) => u.email === wanted)
    : owners.sort((a, b) => String(a.createdAt).localeCompare(String(b.createdAt)))[0];
  if (!owner) throw new ApiError(503, 'Online booking is not available right now. Please call or message us on WhatsApp.');
  return owner.id;
}

function trim(list) {
  if (list.length <= MAX_REQUESTS) return list;
  const extra = list.length - MAX_REQUESTS;
  const dropIds = new Set(list.filter((r) => r.status !== 'new').slice(-extra).map((r) => r.id));
  return list.filter((r) => !dropIds.has(r.id)).slice(0, MAX_REQUESTS);
}

/** Save a pickup request from the public website form and tell the shop. */
export function submitWebsiteRequest(body) {
  const fields = validatePickupRequest(body);
  return runWithUser(websiteWorkspaceId(), () => stateRepository.mutate((d) => {
    const request = {
      id: uid('wpr'),
      ...fields,
      source: 'website',
      status: 'new',
      at: nowIso(),
      orderId: null,
      handledAt: null,
      handledBy: null,
    };
    insertFront(d, 'pickupRequests', request);
    d.pickupRequests = trim(d.pickupRequests);
    const known = d.customers.find((c) => c.phone === request.phone);
    notify(d, {
      title: 'Website pickup request',
      body: [
        `${request.name}${known ? ' (existing customer)' : ''} · ${request.phone}`,
        request.address,
        request.kg ? `about ${request.kg} kg` : '',
        request.plan,
      ].filter(Boolean).join(' · '),
      tone: 'teal',
      link: '/calls',
    });
    return { id: request.id, ok: true };
  }), { id: 'website', name: 'Website', role: '' });
}
