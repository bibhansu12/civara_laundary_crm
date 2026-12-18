/**
 * Collection helpers that operate on a cloned draft state (`db`) inside
 * `stateRepository.mutate(draft => ...)`. Keeping every write inside mutate()
 * means a thrown error rolls back the whole change.
 */
export function findById(db, collection, id) {
  return db[collection].find((x) => x.id === id) ?? null;
}

export function insertFront(db, collection, item) {
  db[collection].unshift(item);
  return item;
}

export function insertBack(db, collection, item) {
  db[collection].push(item);
  return item;
}

export function removeById(db, collection, id) {
  const before = db[collection].length;
  db[collection] = db[collection].filter((x) => x.id !== id);
  return db[collection].length !== before;
}

export function idExists(db, collection, id) {
  return db[collection].some((x) => x.id === id);
}
