import fs from 'node:fs';
import path from 'node:path';
import cors from 'cors';
import express from 'express';
import config from './config/index.js';
import { errorHandler } from './middlewares/errorHandler.js';
import api from './routes/index.js';

/**
 * Build the Express application. Exported as a factory so tests (or another
 * process) can create an app with a custom config.
 */
export function createApp({ config: cfg = config, log = console } = {}) {
  const app = express();
  app.disable('x-powered-by');

  // CORS: '*' allows any origin (Vite dev server on another port, phone on LAN, ...).
  app.use(cors(cfg.corsOrigins === '*' ? {} : { origin: cfg.corsOrigins }));

  // JSON bodies (backups can be a few MB, so the limit is generous).
  app.use(express.json({ limit: cfg.jsonLimit }));

  // API
  app.use('/api', api);

  // Built frontend (single-server deployment): serve frontend/dist when present.
  const indexPath = cfg.frontendDist ? path.join(cfg.frontendDist, 'index.html') : null;
  if (indexPath && fs.existsSync(indexPath)) {
    app.use(express.static(cfg.frontendDist));
    app.use((req, res, next) => {
      if (req.method !== 'GET' && req.method !== 'HEAD') return next();
      if (req.path.startsWith('/api')) return next();
      return res.sendFile(indexPath);
    });
  } else {
    app.get('/', (_req, res) => {
      res.json({
        ok: true,
        name: 'Civara Laundry CRM API',
        hint: 'API is running. Frontend build not found yet (run "npm run build" inside frontend/), or use the Vite dev server.',
        health: '/api/health',
      });
    });
  }

  // Errors (must be last) -> JSON { message }
  app.use(errorHandler);
  if (log !== console) app.locals.log = log;
  return app;
}

export default createApp;
