import crypto from 'node:crypto';
import { publicState, backupState } from '../models/stateModel.js';
import { currentActor, currentUserId } from '../utils/context.js';

const hashToken = (token) => crypto.createHash('sha256').update(token).digest('hex');

function requireUser() {
  const userId = currentUserId();
  if (!userId) throw new Error('No authenticated user in request context.');
  return userId;
}

/** Data access for per-user workspace snapshots, global login accounts and sessions. */
export function createStateRepository({ database }) {
  return {
    getPublicState: () => publicState(database.getState(requireUser())),
    getBackup: () => backupState(database.getState(requireUser())),
    rawState: () => database.getState(requireUser()),
    mutate: (fn) => database.mutateState(requireUser(), fn, currentActor()),
    replace: (next) => database.replaceState(requireUser(), next, currentActor()),
    listActivity: (filter) => database.listActivity(requireUser(), filter),
    getActivity: (id) => database.getActivity(requireUser(), id),

    // Explicit workspace helpers (used by admin/reset flows that target a specific account).
    rawStateFor: (userId) => database.getState(userId),
    replaceFor: (userId, next) => database.replaceState(userId, next),

    /* ----------------------------- users ----------------------------- */

    listUsers: () => database.getUsers(),
    findUserById: (id) => database.getUserById(id),
    findUserByEmail: (email) => database.getUserByEmail(email),
    createUser: (record, initialState) => database.createUser(record, initialState),
    updateUser: (id, patch) => database.updateUser(id, patch),
    deleteUser: (id) => database.deleteUser(id),

    /* ----------------------------- sessions ----------------------------- */

    createSession: async (staffId, ttlHours) => {
      const now = Date.now();
      const token = crypto.randomBytes(32).toString('hex');
      const tokenHash = hashToken(token);
      const expiresAt = new Date(now + ttlHours * 3600 * 1000).toISOString();
      await database.updateSessions((sessions) => {
        const next = sessions.filter((s) => new Date(s.expiresAt).getTime() > now);
        next.push({
          tokenHash,
          staffId,
          createdAt: new Date(now).toISOString(),
          lastUsedAt: new Date(now).toISOString(),
          expiresAt,
        });
        return next;
      });
      return { token, expiresAt };
    },

    findSession: async (token) => {
      if (!token) return null;
      const tokenHash = hashToken(token);
      const session = database.getSessions().find((s) => s.tokenHash === tokenHash);
      if (!session) return null;
      if (new Date(session.expiresAt).getTime() <= Date.now()) {
        await database.updateSessions((sessions) => sessions.filter((s) => s.tokenHash !== tokenHash));
        return null;
      }
      session.lastUsedAt = new Date().toISOString();
      return { staffId: session.staffId, expiresAt: session.expiresAt };
    },

    deleteSession: async (token) => {
      if (!token) return;
      const tokenHash = hashToken(token);
      if (!database.getSessions().some((s) => s.tokenHash === tokenHash)) return;
      await database.updateSessions((sessions) => sessions.filter((s) => s.tokenHash !== tokenHash));
    },

    deleteSessionsForStaff: async (staffId) => {
      if (!database.getSessions().some((s) => s.staffId === staffId)) return;
      await database.updateSessions((sessions) => sessions.filter((s) => s.staffId !== staffId));
    },

    pruneSessions: async () => {
      const now = Date.now();
      if (!database.getSessions().some((s) => new Date(s.expiresAt).getTime() <= now)) return;
      await database.updateSessions((sessions) => sessions.filter((s) => new Date(s.expiresAt).getTime() > now));
    },
  };
}
