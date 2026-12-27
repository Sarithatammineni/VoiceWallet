import express from 'express';
import multer from 'multer';
import { requireAuth } from '../auth.js';
import { importStatement, previewCsv } from '../csv.js';
import { httpError } from '../util.js';

const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 5 * 1024 * 1024, files: 1 },
  fileFilter: (_req, file, cb) => {
    const name = String(file.originalname || '').toLowerCase();
    const mime = String(file.mimetype || '').toLowerCase();
    const looksCsv =
      name.endsWith('.csv') ||
      name.endsWith('.txt') ||
      mime === 'text/csv' ||
      mime === 'text/plain' ||
      mime === 'application/csv' ||
      mime === 'application/vnd.ms-excel';
    if (!looksCsv) return cb(httpError(400, 'INVALID_FILE', 'Choose a .csv file.'));
    cb(null, true);
  },
});

export function statementsRouter(db) {
  const router = express.Router();
  router.use(requireAuth);

  router.post('/preview', upload.single('file'), (req, res) => {
    if (!req.file) throw httpError(400, 'FILE_REQUIRED', 'Choose a CSV statement to upload.');
    const preview = previewCsv(req.file.buffer);
    res.json(preview);
  });

  router.post('/import', upload.single('file'), (req, res) => {
    if (!req.file) throw httpError(400, 'FILE_REQUIRED', 'Choose a CSV statement to upload.');
    let mapping;
    try {
      mapping = JSON.parse(req.body?.mapping || '');
    } catch {
      throw httpError(400, 'BAD_MAPPING', 'Column mapping is missing or not valid JSON.');
    }
    const summary = importStatement(db, req.user.id, {
      buffer: req.file.buffer,
      filename: req.file.originalname,
      mappingInput: mapping,
    });
    res.json({ summary });
  });

  router.get('/', (req, res) => {
    const rows = db
      .prepare(
        `SELECT s.id, s.filename, s.account_masked, s.imported_at, s.total_rows, s.debit_rows, s.credit_rows,
                s.duplicate_rows, s.error_count,
                (SELECT COUNT(*) FROM transactions t WHERE t.statement_id = s.id AND t.status = 'matched') AS matched_count,
                (SELECT COUNT(*) FROM transactions t WHERE t.statement_id = s.id AND t.status = 'unmatched') AS unmatched_count,
                (SELECT COUNT(*) FROM transactions t WHERE t.statement_id = s.id AND t.status = 'ignored') AS ignored_count
         FROM statements s WHERE s.user_id = ? ORDER BY s.imported_at DESC, s.id DESC LIMIT 15`
      )
      .all(req.user.id);
    res.json({
      statements: rows.map((r) => ({
        id: r.id,
        filename: r.filename,
        account_masked: r.account_masked,
        imported_at: r.imported_at,
        total_rows: r.total_rows,
        debit_rows: r.debit_rows,
        credit_rows: r.credit_rows,
        duplicate_rows: r.duplicate_rows,
        error_count: r.error_count,
        matched_count: r.matched_count,
        unmatched_count: r.unmatched_count,
        ignored_count: r.ignored_count,
      })),
    });
  });

  return router;
}
