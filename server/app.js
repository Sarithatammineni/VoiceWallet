import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import express from 'express';
import { attachUser } from './auth.js';
import { accountRouter } from './routes/account.js';
import { entriesRouter } from './routes/entries.js';
import { statementsRouter } from './routes/statements.js';
import { voiceRouter } from './routes/voice.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.join(__dirname, '..');

export function createApp(db, { distDir = path.join(ROOT, 'dist'), samplePath = path.join(ROOT, 'sample-statement.csv') } = {}) {
  const app = express();
  app.disable('x-powered-by');

  app.use((req, res, next) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Referrer-Policy', 'same-origin');
    res.setHeader('X-Frame-Options', 'DENY');
    next();
  });

  app.use(express.json({ limit: '1mb' }));
  app.use(attachUser(db));

  app.use('/api', (req, res, next) => {
    res.setHeader('Cache-Control', 'no-store');
    next();
  });

  app.get('/api/health', (_req, res) => {
    res.json({ ok: true, name: 'SpendSay', time: new Date().toISOString() });
  });

  app.get('/api/sample-statement.csv', (_req, res, next) => {
    if (!fs.existsSync(samplePath)) return next();
    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Content-Disposition', 'attachment; filename="spendsay-sample-statement.csv"');
    res.send(fs.readFileSync(samplePath));
  });

  app.use('/api/statements', statementsRouter(db));
  app.use('/api', accountRouter(db));
  app.use('/api', entriesRouter(db));
  app.use('/api', voiceRouter(db));

  app.use('/api', (_req, res) => {
    res.status(404).json({ error: { code: 'NOT_FOUND', message: 'That API route was not found.' } });
  });

  if (fs.existsSync(path.join(distDir, 'index.html'))) {
    app.use(
      express.static(distDir, {
        index: false,
        setHeaders: (res, filePath) => {
          const base = path.basename(filePath);
          if (base === 'sw.js' || base === 'manifest.webmanifest' || base === 'index.html') {
            res.setHeader('Cache-Control', 'no-cache');
          } else if (filePath.includes(`${path.sep}assets${path.sep}`)) {
            res.setHeader('Cache-Control', 'public, max-age=31536000, immutable');
          }
        },
      })
    );
    app.get(/^(?!\/api(?:\/|$)).*/, (req, res, next) => {
      if (req.method !== 'GET') return next();
      res.setHeader('Cache-Control', 'no-cache');
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  // eslint-disable-next-line no-unused-vars
  app.use((err, req, res, _next) => {
    if (res.headersSent) return;
    if (err?.name === 'MulterError') {
      const status = err.code === 'LIMIT_FILE_SIZE' ? 413 : 400;
      const message =
        err.code === 'LIMIT_FILE_SIZE'
          ? 'That file is too large. CSV files can be up to 5 MB and voice clips up to 10 MB.'
          : 'The upload could not be processed. Try again.';
      return res.status(status).json({ error: { code: err.code || 'UPLOAD_ERROR', message } });
    }
    if (err?.type === 'entity.too.large') {
      return res.status(413).json({ error: { code: 'BODY_TOO_LARGE', message: 'That request is too large.' } });
    }
    if (err?.type === 'entity.parse.failed') {
      return res.status(400).json({ error: { code: 'BAD_JSON', message: 'The request body is not valid JSON.' } });
    }

    const status = Number.isInteger(err?.status) && err.status >= 400 && err.status <= 599 ? err.status : 500;
    const code = typeof err?.code === 'string' && /^[A-Z0-9_]+$/.test(err.code) ? err.code : 'SERVER_ERROR';
    if (status >= 500) {
      console.error(`[error] ${req.method} ${req.path}:`, err?.message || err, err?.extra?.detail ? `(${err.extra.detail})` : '');
    }
    const message =
      status >= 500 && !err?.status
        ? 'Something went wrong on the server. Try again.'
        : err?.message || 'Something went wrong. Try again.';
    const payload = { error: { code, message } };
    if (Array.isArray(err?.extra?.problems)) payload.error.problems = err.extra.problems;
    res.status(status).json(payload);
  });

  return app;
}
