import path from 'node:path';
import { fileURLToPath } from 'node:url';
import dotenv from 'dotenv';
import { createApp } from './app.js';
import { DEFAULT_DB_PATH, createDb } from './db.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.join(__dirname, '..');

dotenv.config({ path: path.join(ROOT, '.env'), quiet: true });

const port = Number(process.env.PORT) || 8787;
const host = process.env.HOST || '127.0.0.1';
const dbPath = process.env.DATABASE_PATH || DEFAULT_DB_PATH;

const db = createDb(dbPath);
const app = createApp(db);

const server = app.listen(port, host, () => {
  console.log(`SpendSay server listening on http://${host}:${port}`);
  console.log(`Database: ${dbPath}`);
  console.log(`Sarvam key: ${process.env.SARVAM_API_KEY ? 'configured' : 'not set (voice will guide you; typed text uses the built-in parser)'}`);
});

function shutdown() {
  server.close(() => {
    try {
      db.close();
    } catch {
      // Ignore close errors on shutdown.
    }
    process.exit(0);
  });
}

process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);
