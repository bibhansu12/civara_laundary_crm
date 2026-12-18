import fs from 'node:fs';
import path from 'node:path';
import { buildSeedState, ensureStateShape } from '../models/stateModel.js';

/**
 * JSON-file backed database (no SQL engine involved).
 *
 * One file holds everything:
 *   { savedAt, state: { ...CRM data... }, sessions: [ ...hashed login sessions... ] }
 *
 * - Writes are atomic: temp file + rename, so a crash never leaves half a file.
 * - State is passed around as deep clones inside mutateState(), so a failed
 *   mutation can never leave partially applied data in memory.
 */
export function createJsonDatabase({ dataFile, log = console } = {}) {
  const file = path.resolve(dataFile || './data/civara-data.json');
  let state;
  let sessions = [];

  function persist() {
    fs.mkdirSync(path.dirname(file), { recursive: true });
    const payload = JSON.stringify({ savedAt: new Date().toISOString(), state, sessions }, null, 2);
    const tmp = `${file}.${process.pid}.tmp`;
    fs.writeFileSync(tmp, payload, 'utf8');
    fs.renameSync(tmp, file);
  }

  function load() {
    if (!fs.existsSync(file)) {
      state = buildSeedState();
      sessions = [];
      persist();
      log.info?.(`[db] Created new data file with demo data: ${file}`);
      return;
    }
    try {
      const parsed = JSON.parse(fs.readFileSync(file, 'utf8'));
      if (!parsed || typeof parsed !== 'object' || !parsed.state) throw new Error('Unexpected file format');
      state = ensureStateShape(parsed.state);
      const now = Date.now();
      sessions = (Array.isArray(parsed.sessions) ? parsed.sessions : [])
        .filter((s) => s && typeof s.tokenHash === 'string' && typeof s.staffId === 'string' && new Date(s.expiresAt).getTime() > now);
      log.info?.(`[db] Loaded data file: ${file}`);
    } catch (err) {
      const backup = `${file}.corrupt-${Date.now()}.bak`;
      try {
        fs.copyFileSync(file, backup);
      } catch {
        // Backup copy is best effort only.
      }
      log.error?.(`[db] Data file was unreadable (${err.message}); starting fresh. Old file kept at ${backup}`);
      state = buildSeedState();
      sessions = [];
      persist();
    }
  }

  load();

  return {
    file,

    getState: () => state,

    replaceState(nextState) {
      const normalized = ensureStateShape(structuredClone(nextState));
      const prev = state;
      state = normalized;
      try {
        persist();
      } catch (err) {
        state = prev;
        throw err;
      }
      return state;
    },

    /** Run fn against a deep copy. Saved to disk before it becomes visible. */
    mutateState(fn) {
      const draft = structuredClone(state);
      const result = fn(draft);
      const prev = state;
      state = draft;
      try {
        persist();
      } catch (err) {
        state = prev;
        throw err;
      }
      return result === undefined ? undefined : structuredClone(result);
    },

    getSessions: () => sessions,

    setSessions(next) {
      const prev = sessions;
      sessions = next;
      try {
        persist();
      } catch (err) {
        sessions = prev;
        throw err;
      }
    },
  };
}
