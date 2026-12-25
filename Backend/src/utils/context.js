import { AsyncLocalStorage } from 'node:async_hooks';

/** Per-request authenticated user context; every workspace query is scoped to it. */
export const requestContext = new AsyncLocalStorage();

/** actor: { id, name, role } of the person doing it, for the activity log. */
export function runWithUser(userId, fn, actor = null) {
  return requestContext.run({ userId, actor }, fn);
}

export function currentActor() {
  return requestContext.getStore()?.actor ?? null;
}

export function currentUserId() {
  return requestContext.getStore()?.userId ?? null;
}
