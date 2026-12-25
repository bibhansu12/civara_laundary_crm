import fs from 'node:fs';
import mysql from 'mysql2/promise';
import {
  buildEmptyUserState, buildSeedState, buildSeedUsers, ensureStateShape, usersFromLegacyStaff, COLLECTION_KEYS,
} from '../models/stateModel.js';
import { describeActivity, describeReplace, searchText } from '../utils/activity.js';

/** customers -> customers, stockMoves -> stock_moves */
const tableFor = (key) => key.replace(/[A-Z]/g, (c) => `_${c.toLowerCase()}`);
const TABLES = Object.fromEntries(COLLECTION_KEYS.map((key) => [key, tableFor(key)]));
const assertDbName = (name) => {
  if (!/^[A-Za-z0-9_]+$/.test(name)) throw new Error(`Invalid MySQL database name: ${name}`);
  return name;
};

const userRow = (u) => [
  String(u.id),
  String(u.name || ''),
  String(u.email || '').trim().toLowerCase(),
  String(u.passwordHash || ''),
  String(u.role || 'owner'),
  u.active === false ? 0 : 1,
  String(u.phone || ''),
  String(u.homeUserId || u.id),
  String(u.createdAt || ''),
  String(u.updatedAt || ''),
];

const mapUserRow = (r) => ({
  id: r.id,
  name: r.name,
  email: r.email,
  passwordHash: r.password_hash,
  role: r.role,
  active: Boolean(r.active),
  phone: r.phone || '',
  homeUserId: r.home_user_id || r.id,
  createdAt: r.created_at || '',
  updatedAt: r.updated_at || '',
});

/** Pick the account that owns any legacy/shared data when upgrading an old single-tenant database. */
function choosePrimaryUserId(users) {
  const preferred = ['stf_796c6726acfc'];
  for (const id of preferred) {
    if (users.some((u) => u.id === id)) return id;
  }
  const owner = users.find((u) => u.role === 'owner' && u.active) || users.find((u) => u.role === 'owner');
  return (owner || users[0])?.id ?? null;
}

/**
 * MySQL-backed multi-user database.
 *
 * - `users` is the global login table (one row per account, hashed passwords only).
 * - Every account has its own isolated workspace: each collection table has a
 *   `user_id` column, settings are per user, and records are scoped to the
 *   signed-in user's workspace. The same record id may exist in different workspaces.
 * - Reads are served from an in-memory cache per workspace (sync, fast).
 * - Every write runs through a serialized promise queue, commits to MySQL inside a
 *   transaction, and only then becomes visible in memory.
 */
export async function createMysqlDatabase({
  host = '127.0.0.1',
  port = 3306,
  user = 'root',
  password = '',
  database: rawDatabase = 'civara_laundry',
  dataFile,
  log = console,
} = {}) {
  const databaseName = assertDbName(rawDatabase);
  let connection;
  let users = [];
  const workspaces = new Map();
  let sessions = [];
  let closed = false;

  // Persisted JSON baseline per workspace: userId -> { settingsJson, collections: Map(key -> json) }
  const persisted = new Map();
  let lastSessionsJson = null;

  // Every DB operation goes through this queue: one connection + transactions.
  let queue = Promise.resolve();
  const enqueue = (fn) => {
    const run = queue.then(fn, fn);
    queue = run.then(() => undefined, () => undefined);
    return run;
  };
  const withLock = (fn) => enqueue(async () => {
    await ensureConnection();
    return fn();
  });

  async function connect() {
    const conn = await mysql.createConnection({
      host,
      port,
      user,
      password,
      database: databaseName,
      charset: 'utf8mb4',
    });
    // Without a listener, losing an idle connection could stop the whole process.
    conn.on('error', (err) => log.warn?.(`[db] MySQL connection lost (${err.message}); reconnecting on the next save.`));
    return conn;
  }

  /** MySQL closes idle connections (wait_timeout, 8 hours by default) and drops them all when it restarts. */
  async function ensureConnection() {
    if (closed) throw new Error('The database is closed.');
    try {
      await connection.ping();
    } catch {
      connection.destroy();
      connection = await connect();
      log.info?.('[db] Reconnected to MySQL.');
    }
  }

  /* ----------------------------- schema ----------------------------- */

  async function ensureDatabase() {
    const admin = await mysql.createConnection({ host, port, user, password });
    try {
      await admin.query(
        `CREATE DATABASE IF NOT EXISTS \`${databaseName}\` CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci`
      );
    } finally {
      await admin.end();
    }
  }

  async function columnExists(conn, table, column) {
    const [rows] = await conn.query(`SHOW COLUMNS FROM \`${table}\` LIKE ?`, [column]);
    return rows.length > 0;
  }

  async function ensureSchema(conn) {
    await conn.query(`
      CREATE TABLE IF NOT EXISTS settings (
        user_id VARCHAR(191) NOT NULL PRIMARY KEY,
        id TINYINT UNSIGNED NOT NULL DEFAULT 1,
        data LONGTEXT NOT NULL,
        updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
    `);
    for (const table of Object.values(TABLES)) {
      await conn.query(`
        CREATE TABLE IF NOT EXISTS \`${table}\` (
          user_id VARCHAR(191) NOT NULL,
          id VARCHAR(191) NOT NULL,
          position INT UNSIGNED NOT NULL DEFAULT 0,
          data LONGTEXT NOT NULL,
          updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
          PRIMARY KEY (user_id, id),
          INDEX idx_${table}_user_position (user_id, position)
        ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
      `);
    }
    await conn.query(`
      CREATE TABLE IF NOT EXISTS sessions (
        token_hash CHAR(64) NOT NULL PRIMARY KEY,
        staff_id VARCHAR(191) NOT NULL,
        created_at VARCHAR(40) NOT NULL,
        last_used_at VARCHAR(40) NOT NULL,
        expires_at VARCHAR(40) NOT NULL,
        INDEX idx_sessions_staff (staff_id),
        INDEX idx_sessions_expires (expires_at)
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
    `);
    await conn.query(`
      CREATE TABLE IF NOT EXISTS users (
        id VARCHAR(191) NOT NULL PRIMARY KEY,
        name VARCHAR(191) NOT NULL DEFAULT '',
        email VARCHAR(191) NOT NULL,
        password_hash VARCHAR(255) NOT NULL,
        role VARCHAR(32) NOT NULL,
        active TINYINT(1) NOT NULL DEFAULT 1,
        phone VARCHAR(40) NOT NULL DEFAULT '',
        home_user_id VARCHAR(191) NOT NULL DEFAULT '',
        created_at VARCHAR(40) NOT NULL DEFAULT '',
        updated_at VARCHAR(40) NOT NULL DEFAULT '',
        UNIQUE KEY uniq_users_email (email),
        INDEX idx_users_role (role)
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
    `);

    // The activity log only grows. It is not part of the workspace state, so it is never sent with /api/state or a backup.
    await conn.query(`
      CREATE TABLE IF NOT EXISTS activities (
        seq BIGINT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
        user_id VARCHAR(191) NOT NULL,
        id VARCHAR(191) NOT NULL,
        at VARCHAR(40) NOT NULL,
        actor_id VARCHAR(191) NOT NULL DEFAULT '',
        kinds VARCHAR(191) NOT NULL DEFAULT '',
        search TEXT NOT NULL,
        summary TEXT NOT NULL,
        changes LONGTEXT NOT NULL,
        UNIQUE KEY uniq_activities_id (user_id, id),
        INDEX idx_activities_user_at (user_id, at)
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
    `);

    /* Upgrade an older shared-data database to per-user workspaces. */
    if (!(await columnExists(conn, 'users', 'home_user_id'))) {
      await conn.query(`ALTER TABLE users ADD COLUMN home_user_id VARCHAR(191) NOT NULL DEFAULT '' AFTER phone`);
    }
    if (!(await columnExists(conn, 'settings', 'user_id'))) {
      await conn.query(`ALTER TABLE settings ADD COLUMN user_id VARCHAR(191) NOT NULL DEFAULT '' FIRST`);
      await conn.query('ALTER TABLE settings DROP PRIMARY KEY, ADD PRIMARY KEY (user_id)');
    }
    for (const table of Object.values(TABLES)) {
      if (!(await columnExists(conn, table, 'user_id'))) {
        await conn.query(`ALTER TABLE \`${table}\` ADD COLUMN user_id VARCHAR(191) NOT NULL DEFAULT '' FIRST`);
        await conn.query(`ALTER TABLE \`${table}\` DROP PRIMARY KEY, ADD PRIMARY KEY (user_id, id)`);
        try {
          await conn.query(`ALTER TABLE \`${table}\` ADD INDEX idx_${table}_user_position (user_id, position)`);
        } catch {
          // Older databases may already have a compatible index; safe to ignore.
        }
      }
    }
  }

  /* ----------------------------- writes ----------------------------- */

  function computeStateDelta(userId, nextState) {
    const prev = persisted.get(userId) || { settingsJson: null, collections: new Map() };
    const changed = [];
    for (const key of COLLECTION_KEYS) {
      const json = JSON.stringify(nextState[key]);
      if (prev.collections.get(key) !== json) changed.push({ key, json, records: nextState[key] });
    }
    const settingsJson = JSON.stringify(nextState.settings);
    return {
      prev,
      changed,
      settingsJson,
      settingsChanged: prev.settingsJson !== settingsJson,
    };
  }

  function commitStateDelta(userId, delta) {
    const nextPrev = {
      settingsJson: delta.prev.settingsJson,
      collections: new Map(delta.prev.collections),
    };
    for (const { key, json } of delta.changed) nextPrev.collections.set(key, json);
    if (delta.settingsChanged) nextPrev.settingsJson = delta.settingsJson;
    persisted.set(userId, nextPrev);
  }

  async function applyStateDelta(conn, userId, delta) {
    for (const { key, records } of delta.changed) {
      const table = TABLES[key];
      await conn.query(`DELETE FROM \`${table}\` WHERE user_id = ?`, [userId]);
      if (records.length > 0) {
        const rows = records.map((rec, index) => [userId, String(rec.id), index, JSON.stringify(rec)]);
        // Chunk so a huge backup cannot exceed max_allowed_packet in one INSERT.
        const CHUNK = 200;
        for (let i = 0; i < rows.length; i += CHUNK) {
          await conn.query(
            `INSERT INTO \`${table}\` (user_id, id, position, data) VALUES ?`,
            [rows.slice(i, i + CHUNK)]
          );
        }
      }
    }
    if (delta.settingsChanged) {
      await conn.query(
        'INSERT INTO settings (user_id, id, data) VALUES (?, 1, ?) ON DUPLICATE KEY UPDATE data = VALUES(data)',
        [userId, delta.settingsJson]
      );
    }
  }

  async function insertActivity(conn, userId, { changes, ...summary }) {
    await conn.query(
      'INSERT INTO activities (user_id, id, at, actor_id, kinds, search, summary, changes) VALUES (?, ?, ?, ?, ?, ?, ?, ?)',
      [userId, summary.id, summary.at, summary.actorId, `,${summary.kinds.join(',')},`, searchText(summary), JSON.stringify(summary), JSON.stringify(changes)]
    );
  }

  /** The log must never stop a save, so a mistake in describing it only leaves the entry out. */
  function activityFor(describe) {
    try {
      return describe();
    } catch (err) {
      log.error?.(`[db] Activity could not be described: ${err.message}`);
      return null;
    }
  }

  async function persistState(userId, nextState, activity = null) {
    const delta = computeStateDelta(userId, nextState);
    if (delta.changed.length === 0 && !delta.settingsChanged) return;
    await connection.beginTransaction();
    try {
      await applyStateDelta(connection, userId, delta);
      if (activity) await insertActivity(connection, userId, activity);
      await connection.commit();
    } catch (err) {
      try {
        await connection.rollback();
      } catch {
        // Rollback is best effort; the original error is what matters.
      }
      throw err;
    }
    commitStateDelta(userId, delta);
  }

  function setStateBaseline(userId, state) {
    const collections = new Map();
    for (const key of COLLECTION_KEYS) collections.set(key, JSON.stringify(state[key]));
    persisted.set(userId, { settingsJson: JSON.stringify(state.settings), collections });
  }

  async function writeUsersRows(conn, nextUsers) {
    await conn.query('DELETE FROM users');
    const rows = nextUsers.map(userRow);
    if (rows.length > 0) {
      await conn.query(
        'INSERT INTO users (id, name, email, password_hash, role, active, phone, home_user_id, created_at, updated_at) VALUES ?',
        [rows]
      );
    }
  }

  async function persistUsers(nextUsers) {
    await connection.beginTransaction();
    try {
      await writeUsersRows(connection, nextUsers);
      await connection.commit();
    } catch (err) {
      try {
        await connection.rollback();
      } catch {
        // Best effort rollback.
      }
      throw err;
    }
  }

  async function persistSessions(nextSessions) {
    const json = JSON.stringify(nextSessions);
    if (json === lastSessionsJson) return;
    await connection.beginTransaction();
    try {
      await connection.query('DELETE FROM sessions');
      if (nextSessions.length > 0) {
        const rows = nextSessions.map((s) => [s.tokenHash, s.staffId, s.createdAt, s.lastUsedAt, s.expiresAt]);
        await connection.query(
          'INSERT INTO sessions (token_hash, staff_id, created_at, last_used_at, expires_at) VALUES ?',
          [rows]
        );
      }
      await connection.commit();
    } catch (err) {
      try {
        await connection.rollback();
      } catch {
        // Best effort rollback.
      }
      throw err;
    }
    lastSessionsJson = json;
  }

  async function deleteWorkspaceRows(userId) {
    await connection.query('DELETE FROM settings WHERE user_id = ?', [userId]);
    await connection.query('DELETE FROM activities WHERE user_id = ?', [userId]);
    for (const table of Object.values(TABLES)) {
      await connection.query(`DELETE FROM \`${table}\` WHERE user_id = ?`, [userId]);
    }
  }

  /* ----------------------------- load ------------------------------- */

  function readLegacyFile() {
    if (!dataFile || !fs.existsSync(dataFile)) return null;
    try {
      const parsed = JSON.parse(fs.readFileSync(dataFile, 'utf8'));
      if (!parsed || typeof parsed !== 'object' || !parsed.state) return null;
      const now = Date.now();
      const legacySessions = (Array.isArray(parsed.sessions) ? parsed.sessions : [])
        .filter((s) => s && typeof s.tokenHash === 'string' && typeof s.staffId === 'string' && new Date(s.expiresAt).getTime() > now);
      const legacyUsers = usersFromLegacyStaff(parsed.state.staff);
      return { state: ensureStateShape(parsed.state), sessions: legacySessions, users: legacyUsers };
    } catch (err) {
      log.error?.(`[db] Legacy data file could not be read (${err.message}); ignoring it.`);
      return null;
    }
  }

  async function readSessions() {
    const now = Date.now();
    const [sessionRows] = await connection.query(
      'SELECT token_hash, staff_id, created_at, last_used_at, expires_at FROM sessions'
    );
    sessions = sessionRows
      .map((r) => ({
        tokenHash: r.token_hash,
        staffId: r.staff_id,
        createdAt: r.created_at,
        lastUsedAt: r.last_used_at,
        expiresAt: r.expires_at,
      }))
      .filter((s) => new Date(s.expiresAt).getTime() > now);
    lastSessionsJson = JSON.stringify(sessions);
  }

  async function loadWorkspaces() {
    for (const u of users) {
      const [settingsRows] = await connection.query('SELECT data FROM settings WHERE user_id = ?', [u.id]);
      if (settingsRows.length === 0) {
        const fresh = buildEmptyUserState(u);
        await persistState(u.id, fresh);
        workspaces.set(u.id, fresh);
        continue;
      }
      const loaded = { version: 2, settings: JSON.parse(settingsRows[0].data) };
      for (const key of COLLECTION_KEYS) {
        const table = TABLES[key];
        const [rows] = await connection.query(
          `SELECT data FROM \`${table}\` WHERE user_id = ? ORDER BY position ASC, id ASC`,
          [u.id]
        );
        loaded[key] = rows.map((r) => JSON.parse(r.data));
      }
      const state = ensureStateShape(loaded);
      workspaces.set(u.id, state);
      setStateBaseline(u.id, state);
    }
  }

  async function loadState() {
    const [userRows] = await connection.query(
      'SELECT id, name, email, password_hash, role, active, phone, home_user_id, created_at, updated_at FROM users ORDER BY created_at ASC, id ASC'
    );
    users = userRows.map(mapUserRow);

    if (users.length === 0) {
      const legacy = readLegacyFile();
      if (legacy && legacy.users.length > 0) {
        users = legacy.users;
        await persistUsers(users);
        sessions = legacy.sessions;
        const primaryId = choosePrimaryUserId(users);
        // Clear any stray rows and load the legacy data into the primary user's workspace.
        await connection.beginTransaction();
        try {
          await deleteWorkspaceRows(primaryId);
          await connection.commit();
        } catch (err) {
          await connection.rollback().catch(() => {});
          throw err;
        }
        const state = ensureStateShape(legacy.state);
        await persistState(primaryId, state);
        workspaces.set(primaryId, state);
        await loadWorkspaces();
        await persistSessions(sessions);
        log.info?.(`[db] Imported existing JSON data into MySQL database "${databaseName}"`);
        return;
      }
      users = buildSeedUsers();
      if (users.length === 0) throw new Error('Seed data has no login account.');
      await persistUsers(users);
      sessions = [];
      const primaryId = choosePrimaryUserId(users);
      const state = buildSeedState();
      await persistState(primaryId, state);
      workspaces.set(primaryId, state);
      await loadWorkspaces();
      await persistSessions(sessions);
      log.info?.(`[db] Created MySQL database "${databaseName}" with demo data`);
      return;
    }

    // Older `users` rows predate home workspace tracking.
    let usersChanged = false;
    users = users.map((u) => {
      if (u.homeUserId) return u;
      usersChanged = true;
      return { ...u, homeUserId: u.id };
    });
    if (usersChanged) await persistUsers(users);

    // Older single-tenant rows have user_id = '' — hand them to the primary owner.
    // Upsert instead of a plain UPDATE so a previously interrupted migration
    // (legacy and primary rows both present) cannot fail on duplicate keys; the
    // legacy shared row is the live copy and wins over any stale primary row.
    const primaryId = choosePrimaryUserId(users);
    if (primaryId) {
      await connection.beginTransaction();
      try {
        const [legacySettings] = await connection.query(
          "SELECT id, data FROM settings WHERE user_id = ''"
        );
        for (const row of legacySettings) {
          await connection.query(
            'INSERT INTO settings (user_id, id, data) VALUES (?, ?, ?) ON DUPLICATE KEY UPDATE id = VALUES(id), data = VALUES(data)',
            [primaryId, row.id, row.data]
          );
        }
        await connection.query("DELETE FROM settings WHERE user_id = ''");
        for (const table of Object.values(TABLES)) {
          const [legacyRows] = await connection.query(
            `SELECT id, position, data FROM \`${table}\` WHERE user_id = '' ORDER BY position ASC, id ASC`
          );
          if (legacyRows.length > 0) {
            const rows = legacyRows.map((r) => [primaryId, r.id, r.position, r.data]);
            const CHUNK = 200;
            for (let i = 0; i < rows.length; i += CHUNK) {
              await connection.query(
                `INSERT INTO \`${table}\` (user_id, id, position, data) VALUES ? ON DUPLICATE KEY UPDATE position = VALUES(position), data = VALUES(data)`,
                [rows.slice(i, i + CHUNK)]
              );
            }
            await connection.query(`DELETE FROM \`${table}\` WHERE user_id = ''`);
          }
        }
        await connection.commit();
      } catch (err) {
        await connection.rollback().catch(() => {});
        throw err;
      }
    }

    await loadWorkspaces();
    await readSessions();
    log.info?.(`[db] Loaded ${users.length} user workspace(s) from MySQL database "${databaseName}"`);
  }

  /* ----------------------------- init ------------------------------- */

  await ensureDatabase();
  connection = await connect();
  await ensureSchema(connection);
  await loadState();

  return {
    engine: 'mysql',
    database: databaseName,
    host,
    port,

    getSessions: () => sessions,

    /* ----------------------------- users ----------------------------- */

    getUsers: () => users,

    getUserById: (id) => users.find((u) => u.id === id) ?? null,

    getUserByEmail: (email) => {
      const clean = String(email || '').trim().toLowerCase();
      return users.find((u) => u.email === clean) ?? null;
    },

    /** Create a login account and (optionally) its initial isolated workspace in one transaction. */
    createUser(record, initialState = buildEmptyUserState(record)) {
      return withLock(async () => {
        if (users.some((u) => u.id === record.id)) throw new Error('A user with this id already exists.');
        if (users.some((u) => u.email === record.email)) throw new Error('An account with this email already exists.');
        const normalized = {
          id: String(record.id),
          name: String(record.name || ''),
          email: String(record.email || '').trim().toLowerCase(),
          passwordHash: String(record.passwordHash || ''),
          role: String(record.role || 'owner'),
          active: record.active !== false,
          phone: String(record.phone || ''),
          homeUserId: String(record.homeUserId || record.id),
          createdAt: String(record.createdAt || ''),
          updatedAt: String(record.updatedAt || ''),
        };
        const nextState = ensureStateShape(structuredClone(initialState));
        const nextUsers = [...users, normalized];
        const delta = computeStateDelta(normalized.id, nextState);
        await connection.beginTransaction();
        try {
          await writeUsersRows(connection, nextUsers);
          await applyStateDelta(connection, normalized.id, delta);
          await connection.commit();
        } catch (err) {
          await connection.rollback().catch(() => {});
          throw err;
        }
        users = nextUsers;
        commitStateDelta(normalized.id, delta);
        workspaces.set(normalized.id, nextState);
        return structuredClone(normalized);
      });
    },

    updateUser(id, patch) {
      return withLock(async () => {
        const index = users.findIndex((u) => u.id === id);
        if (index === -1) return null;
        const current = users[index];
        const nextEmail = patch.email !== undefined ? String(patch.email).trim().toLowerCase() : current.email;
        if (nextEmail !== current.email && users.some((u) => u.id !== id && u.email === nextEmail)) {
          throw new Error('An account with this email already exists.');
        }
        const next = { ...current, ...patch, email: nextEmail };
        const nextUsers = users.map((u, i) => (i === index ? next : u));
        await persistUsers(nextUsers);
        users = nextUsers;
        return structuredClone(next);
      });
    },

    /** Delete an account, its sessions are handled by the caller, and its workspace rows. */
    deleteUser(id) {
      return withLock(async () => {
        if (!users.some((u) => u.id === id)) return false;
        const nextUsers = users.filter((u) => u.id !== id);
        await connection.beginTransaction();
        try {
          await writeUsersRows(connection, nextUsers);
          await deleteWorkspaceRows(id);
          await connection.commit();
        } catch (err) {
          await connection.rollback().catch(() => {});
          throw err;
        }
        users = nextUsers;
        workspaces.delete(id);
        persisted.delete(id);
        return true;
      });
    },

    /* ----------------------------- workspaces ----------------------------- */

    getState: (userId) => workspaces.get(userId) ?? null,

    getWorkspaces: () => workspaces,

    /** Replace one user's workspace (reset/import). Committed to MySQL before returning. */
    replaceState(userId, nextState, actor = null) {
      return withLock(async () => {
        if (!workspaces.has(userId)) throw new Error('Workspace not found.');
        const normalized = ensureStateShape(structuredClone(nextState));
        await persistState(userId, normalized, actor && activityFor(() => describeReplace(normalized, actor)));
        workspaces.set(userId, normalized);
        return normalized;
      });
    },

    /** Run fn against a deep copy of one user's workspace. Saved to MySQL before it becomes visible. */
    mutateState(userId, fn, actor = null) {
      return withLock(async () => {
        const current = workspaces.get(userId);
        if (!current) throw new Error('Workspace not found.');
        const draft = structuredClone(current);
        const result = fn(draft);
        const normalized = ensureStateShape(draft);
        await persistState(userId, normalized, activityFor(() => describeActivity(current, normalized, actor)));
        workspaces.set(userId, normalized);
        return result === undefined ? undefined : structuredClone(result);
      });
    },

    /** One page of the activity log, newest first, without the changed values. */
    listActivity(userId, { kind, from, to, actorId, q, limit }) {
      const where = ['user_id = ?'];
      const params = [userId];
      const add = (sql, value) => { where.push(sql); params.push(value); };
      if (kind) add('kinds LIKE ?', `%,${kind},%`);
      if (from) add('at >= ?', from);
      if (to) add('at < ?', to);
      if (actorId) add('actor_id = ?', actorId);
      if (q) add('search LIKE ?', `%${q.replace(/[\\%_]/g, '\\$&')}%`);
      const sql = `FROM activities WHERE ${where.join(' AND ')}`;
      return withLock(async () => {
        const [rows] = await connection.query(`SELECT summary ${sql} ORDER BY seq DESC LIMIT ?`, [...params, limit]);
        const [[{ total }]] = await connection.query(`SELECT COUNT(*) AS total ${sql}`, params);
        // Everyone in the log, for the person filter; the newest entry has their present name.
        const [people] = await connection.query(
          'SELECT summary FROM activities WHERE seq IN (SELECT MAX(seq) FROM activities WHERE user_id = ? GROUP BY actor_id)', [userId]
        );
        return {
          rows: rows.map((r) => JSON.parse(r.summary)),
          total: Number(total),
          people: people.map((r) => JSON.parse(r.summary)).map((a) => ({ id: a.actorId, name: a.actorName })).filter((p) => p.id),
        };
      });
    },

    getActivity(userId, id) {
      return withLock(async () => {
        const [[row]] = await connection.query('SELECT summary, changes FROM activities WHERE user_id = ? AND id = ?', [userId, id]);
        return row ? { ...JSON.parse(row.summary), changes: JSON.parse(row.changes) } : null;
      });
    },

    /** Update sessions atomically (fn receives a draft array and returns the next array, or mutates it). */
    updateSessions(fn) {
      return withLock(async () => {
        const draft = structuredClone(sessions);
        const result = fn(draft);
        const next = result === undefined ? draft : result;
        await persistSessions(next);
        sessions = next;
        return undefined;
      });
    },

    close({ dropDatabase = false } = {}) {
      return enqueue(async () => {
        if (closed) return;
        closed = true;
        if (connection) await connection.end();
        if (dropDatabase) {
          const admin = await mysql.createConnection({ host, port, user, password });
          try {
            await admin.query(`DROP DATABASE IF EXISTS \`${databaseName}\``);
          } finally {
            await admin.end();
          }
        }
      });
    },
  };
}
