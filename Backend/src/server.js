import config from './config/index.js';
import { createApp } from './app.js';
import database from './db/index.js';
import { stateRepository } from './repositories/index.js';

const app = createApp();

await stateRepository.pruneSessions();

const server = app.listen(config.port, config.host, () => {
  console.log(`[server] Civara Laundry CRM API listening on http://localhost:${config.port} (${config.env})`);
  console.log(`[server] Database: MySQL ${config.db.user}@${config.db.host}:${config.db.port}/${config.db.name}`);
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
