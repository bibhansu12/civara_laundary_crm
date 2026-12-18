import { AsyncLocalStorage } from 'node:async_hooks';

/** Per-request authenticated user context; every workspace query is scoped to it. */
export const requestContext = new AsyncLocalStorage();

export function runWithUser(userId, fn) {
  return requestContext.run({ userId }, fn);
}

export function currentUserId() {
  return requestContext.getStore()?.userId ?? null;
}
