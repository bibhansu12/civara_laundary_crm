import config from './config/index.js';
import { createApp } from './app.js';
import database from './db/index.js';
import { stateRepository } from './repositories/index.js';

const app = createApp();

await stateRepository.pruneSessions();

const server = app.listen(config.port, config.host, (err) => {
  // Express 5 passes listen errors here instead of throwing them.
  if (err) {
    console.error(err.code === 'EADDRINUSE'
      ? `[server] Port ${config.port} is already in use. Another copy of the API is probably running; stop it first.`
      : `[server] Could not start: ${err.message}`);
    process.exit(1);
  }
  console.log(`[server] Civara Laundry CRM API listening on http://localhost:${config.port} (${config.env})`);
  console.log(`[server] Database: MySQL ${config.db.user}@${config.db.host}:${config.db.port}/${config.db.name}`);
  if (config.authDisabled) console.warn('[server] WARNING: AUTH_DISABLED=true, anyone who can reach this server has owner access.');
  console.log(`[server] Health check: http://localhost:${config.port}/api/health`);
});

function shutdown(signal) {
  console.log(`\n[server] ${signal} received, shutting down...`);
  server.close(async () => {
    try {
      await database.close();
    } catch (err) {
      console.error('[server] Error closing database:', err.message);
    }
    console.log('[server] Stopped.');
    process.exit(0);
  });
  setTimeout(() => process.exit(1), 5000).unref();
}

process.on('SIGINT', () => shutdown('SIGINT'));
process.on('SIGTERM', () => shutdown('SIGTERM'));
