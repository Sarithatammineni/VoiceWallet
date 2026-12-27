import path from 'node:path';
import express from 'express';
import multer from 'multer';
import { requireAuth } from '../auth.js';
import { LANGUAGES, extractExpenses } from '../extract.js';
import { isSarvamConfigured, transcribeWithSarvam } from '../sarvam.js';
import { httpError, isValidISODate } from '../util.js';

const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 10 * 1024 * 1024, files: 1 },
  fileFilter: (_req, file, cb) => {
    const mime = String(file.mimetype || '').toLowerCase().split(';')[0].trim();
    const ext = path.extname(String(file.originalname || '')).toLowerCase();
    const ok =
      mime.startsWith('audio/') ||
      mime === 'video/webm' ||
      mime === 'application/octet-stream' ||
      ['.webm', '.m4a', '.mp4', '.ogg', '.opus', '.mp3', '.wav'].includes(ext);
    if (!ok) return cb(httpError(400, 'UNSUPPORTED_AUDIO', 'That audio format is not supported. Try again, or type instead.'));
    cb(null, true);
  },
});

function filenameFor(file) {
  const original = path.basename(String(file.originalname || ''));
  const safe = original.replace(/[^a-zA-Z0-9._-]/g, '').slice(-60);
  if (safe && /\.[a-z0-9]{2,5}$/i.test(safe)) return safe;
  const mime = String(file.mimetype || '').toLowerCase().split(';')[0].trim();
  const ext =
    mime === 'audio/mp4' ? '.m4a' :
    mime === 'audio/ogg' ? '.ogg' :
    mime === 'audio/mpeg' ? '.mp3' :
    mime === 'audio/wav' || mime === 'audio/x-wav' ? '.wav' :
    '.webm';
  return `voice${ext}`;
}

export function voiceRouter(db) {
  const router = express.Router();

  /**
   * Transcribe one clip (30 s max, enforced in the browser). The audio buffer
   * lives only in memory for this request and is never saved or logged.
   */
  router.post('/voice/transcribe', requireAuth, upload.single('audio'), async (req, res) => {
    if (!req.file || !req.file.buffer?.length) {
      throw httpError(400, 'AUDIO_REQUIRED', 'No audio was received. Try again, or type instead.');
    }
    if (!isSarvamConfigured()) {
      throw httpError(
        503,
        'VOICE_NOT_CONFIGURED',
        'Voice needs a Sarvam API key. Add SARVAM_API_KEY to the server .env file, or use "Type instead".'
      );
    }
    const mime = String(req.file.mimetype || 'audio/webm').split(';')[0].trim() || 'audio/webm';
    const result = await transcribeWithSarvam({
      buffer: req.file.buffer,
      filename: filenameFor(req.file),
      mimetype: mime,
    });
    // req.file.buffer goes out of scope here. Nothing is written to disk or the database.
    res.json({ transcript: result.transcript, language_code: result.language_code, mode: 'sarvam' });
  });

  router.post('/voice/extract', requireAuth, async (req, res) => {
    const body = req.body || {};
    const text = String(body.text ?? '').trim();
    const language = LANGUAGES.includes(body.language) ? body.language : req.user.language || 'en';
    const defaultDate = isValidISODate(body.defaultDate) ? body.defaultDate : null;
    const categories = db
      .prepare('SELECT name FROM categories WHERE user_id = ? ORDER BY id ASC')
      .all(req.user.id)
      .map((c) => c.name);

    const result = await extractExpenses(text, { language, categories, defaultDate });
    res.json(result);
  });

  return router;
}
