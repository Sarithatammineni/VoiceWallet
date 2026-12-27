import path from 'node:path';
import { parse } from 'csv-parse/sync';
import { recomputeMatches } from './matching.js';
import { withTransaction } from './db.js';
import {
  addDaysISO,
  hashHex,
  httpError,
  isValidISODate,
  maskAccount,
  normalizeWhitespace,
  nowISO,
  parseAmountToPaise,
  todayIST,
} from './util.js';

export const MAPPING_KEYS = ['date', 'description', 'debit', 'credit', 'amount', 'type', 'reference', 'account'];

function countDelimiter(line, delimiter) {
  let count = 0;
  let quoted = false;
  for (const ch of line) {
    if (ch === '"') quoted = !quoted;
    else if (ch === delimiter && !quoted) count += 1;
  }
  return count;
}

function detectDelimiter(text) {
  const firstLine = text.split(/\r?\n/).find((line) => line.trim()) || '';
  const candidates = [',', ';', '\t', '|'];
  let best = ',';
  let bestCount = -1;
  for (const c of candidates) {
    const n = countDelimiter(firstLine, c);
    if (n > bestCount) {
      best = c;
      bestCount = n;
    }
  }
  return best;
}

/**
 * Parse a CSV buffer into headers + raw data records. Only the header row and
 * data rows are kept in memory. Never writes the file to disk.
 */
export function parseCsvBuffer(buffer) {
  let text = Buffer.isBuffer(buffer) ? buffer.toString('utf8') : String(buffer ?? '');
  if (text.includes('\u0000')) {
    throw httpError(400, 'INVALID_CSV', 'That file does not look like a CSV text file.');
  }
  text = text.replace(/^\uFEFF/, '');
  if (!text.trim()) throw httpError(400, 'EMPTY_CSV', 'That CSV file is empty.');

  const delimiter = detectDelimiter(text);
  let records;
  try {
    records = parse(text, {
      delimiter,
      bom: true,
      relax_column_count: true,
      skip_empty_lines: true,
      trim: true,
    });
  } catch {
    throw httpError(400, 'INVALID_CSV', 'The CSV could not be read. Check the file and try again.');
  }
  if (!records.length) throw httpError(400, 'EMPTY_CSV', 'That CSV file is empty.');

  const HINTS = ['date', 'description', 'narration', 'particulars', 'debit', 'credit', 'amount', 'withdraw', 'deposit', 'reference', 'balance', 'type'];
  let fallbackIndex = -1;
  let headerIndex = -1;
  const scanLimit = Math.min(records.length, 25);
  for (let i = 0; i < scanLimit; i += 1) {
    const nonEmpty = records[i].filter((c) => normalizeWhitespace(c));
    if (nonEmpty.length < 2) continue;
    if (fallbackIndex === -1) fallbackIndex = i;
    const joined = nonEmpty.join(' ').toLowerCase();
    const hints = HINTS.filter((h) => joined.includes(h)).length;
    if (hints >= 2 && i < records.length - 1) {
      headerIndex = i;
      break;
    }
  }
  if (headerIndex === -1) headerIndex = fallbackIndex;
  if (headerIndex === -1) {
    throw httpError(400, 'INVALID_CSV', 'I could not find a header row. Use a CSV with column names on the first row.');
  }

  const rawHeaders = records[headerIndex].map((h, i) => normalizeWhitespace(h) || `Column ${i + 1}`);
  const seen = new Map();
  const headers = rawHeaders.map((h) => {
    const count = (seen.get(h.toLowerCase()) || 0) + 1;
    seen.set(h.toLowerCase(), count);
    return count === 1 ? h : `${h} (${count})`;
  });
  if (headers.length < 2) {
    throw httpError(400, 'INVALID_CSV', 'The CSV needs at least two columns, such as date and amount.');
  }

  const dataRecords = records.slice(headerIndex + 1).filter((r) => r.some((c) => normalizeWhitespace(c)));
  return { headers, records: dataRecords, headerLine: headerIndex + 1, delimiter };
}

function headerKey(header) {
  return String(header).toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
}

export function suggestMapping(headers) {
  const used = new Set();
  const pick = (tests, exclude = []) => {
    for (const test of tests) {
      for (const h of headers) {
        if (used.has(h) || exclude.includes(h)) continue;
        if (test.test(headerKey(h))) {
          used.add(h);
          return h;
        }
      }
    }
    return null;
  };

  const date = pick([/^date$/, /^txn date$/, /^transaction date$/, /^value date$/, /date/]);
  const debit = pick([/debit/, /withdraw/]);
  const credit = pick([/credit/, /deposit/]);
  const amount = pick([/^amount$/, /amount/, /^amt$/], [debit, credit].filter(Boolean));
  const description = pick([
    /^description$/, /narration/, /particulars/, /description/, /details/, /remarks/, /merchant/,
  ]);
  const type = pick([/^type$/, /^txn type$/, /^transaction type$/, /^dr cr$/, /^cr dr$/, /^drcr$/, /^crdr$/, /type/]);
  const reference = pick([/reference/, /^ref$/, /^utr$/, /cheque/, /^chq$/, /txn id/, /transaction id/]);
  const account = pick([/account number/, /account no/, /account/, /acct/, /a c/]);

  return { date, description, debit, credit, amount, type, reference, account };
}

export function validateMapping(input, headers) {
  if (!input || typeof input !== 'object' || Array.isArray(input)) {
    throw httpError(400, 'BAD_MAPPING', 'Column mapping is missing.');
  }
  const mapping = {};
  for (const key of MAPPING_KEYS) {
    const value = input[key];
    if (value === null || value === undefined || value === '' || value === 'none') {
      mapping[key] = null;
    } else if (!headers.includes(value)) {
      throw httpError(400, 'BAD_MAPPING', `The column "${value}" is not in this CSV file.`);
    } else {
      mapping[key] = value;
    }
  }
  const problems = [];
  if (!mapping.date) problems.push('Choose the date column.');
  if (!mapping.description) problems.push('Choose the description column.');
  if (!mapping.debit && !mapping.amount) problems.push('Choose a debit column or an amount column.');
  const amountCols = [mapping.debit, mapping.credit, mapping.amount].filter(Boolean);
  if (new Set(amountCols).size !== amountCols.length) {
    problems.push('Debit, credit and amount must use different columns.');
  }
  if (mapping.date && mapping.date === mapping.description) {
    problems.push('Date and description must use different columns.');
  }
  if (problems.length) throw httpError(400, 'BAD_MAPPING', problems.join(' '), { problems });
  return mapping;
}

const MONTHS = {
  jan: 1, january: 1, feb: 2, february: 2, mar: 3, march: 3, apr: 4, april: 4, may: 5,
  jun: 6, june: 6, jul: 7, july: 7, aug: 8, august: 8, sep: 9, sept: 9, september: 9,
  oct: 10, october: 10, nov: 11, november: 11, dec: 12, december: 12,
};

/** Parse common Indian bank date formats. Also accepts TODAY / YESTERDAY for the demo sample. */
export function parseStatementDate(raw, today = todayIST()) {
  let s = normalizeWhitespace(raw);
  if (!s) return null;
  const lower = s.toLowerCase();
  if (lower === 'today') return today;
  if (lower === 'yesterday') return addDaysISO(today, -1);
  if (lower === 'day before yesterday') return addDaysISO(today, -2);

  s = s.replace(/[T\s]\d{1,2}:\d{2}(?::\d{2})?(?:\s*[AP]M)?$/i, '').trim();

  let m = s.match(/^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})$/);
  if (m) {
    const iso = `${m[1]}-${m[2].padStart(2, '0')}-${m[3].padStart(2, '0')}`;
    return isValidISODate(iso) ? iso : null;
  }

  m = s.match(/^(\d{1,2})[-/.](\d{1,2})[-/.](\d{2,4})$/);
  if (m) {
    let year = Number(m[3]);
    if (m[3].length === 2) year += year >= 70 ? 1900 : 2000;
    const iso = `${String(year).padStart(4, '0')}-${m[2].padStart(2, '0')}-${m[1].padStart(2, '0')}`;
    return isValidISODate(iso) ? iso : null;
  }

  m = s.match(/^(\d{1,2})[\s/-]+([A-Za-z]{3,9})[\s,/-]+(\d{2,4})$/);
  if (m) {
    const month = MONTHS[m[2].toLowerCase()];
    if (month) {
      let year = Number(m[3]);
      if (m[3].length === 2) year += year >= 70 ? 1900 : 2000;
      const iso = `${String(year).padStart(4, '0')}-${String(month).padStart(2, '0')}-${m[1].padStart(2, '0')}`;
      return isValidISODate(iso) ? iso : null;
    }
  }

  m = s.match(/^([A-Za-z]{3,9})\s+(\d{1,2}),?\s+(\d{4})$/);
  if (m) {
    const month = MONTHS[m[1].toLowerCase()];
    if (month) {
      const iso = `${m[3]}-${String(month).padStart(2, '0')}-${m[2].padStart(2, '0')}`;
      return isValidISODate(iso) ? iso : null;
    }
  }
  return null;
}

function isBlankAmount(value) {
  return !value || /^[-–—]+$/.test(value);
}

function maskCell(value) {
  const raw = normalizeWhitespace(value);
  if (!raw) return '';
  const digits = raw.replace(/\D/g, '');
  if (digits.length >= 9) return maskAccount(raw);
  return raw;
}

/** Preview only: returns headers, masked sample rows and a suggested mapping. */
export function previewCsv(buffer) {
  const { headers, records } = parseCsvBuffer(buffer);
  const mapping = suggestMapping(headers);
  const accountHeaders = new Set(
    headers.filter((h) => /account|acct|a\/c|card number|card no/i.test(h))
  );
  const rows = records.slice(0, 6).map((record) => {
    const obj = {};
    headers.forEach((h, i) => {
      const value = normalizeWhitespace(record[i] ?? '');
      obj[h] = accountHeaders.has(h) || mapping.account === h ? (value ? maskAccount(value) : '') : maskCell(value);
    });
    return obj;
  });
  return { headers, rows, totalRows: records.length, mapping };
}

function cell(record, headerIndex, header) {
  if (!header) return '';
  const idx = headerIndex.get(header);
  if (idx === undefined) return '';
  return normalizeWhitespace(record[idx] ?? '');
}

function sanitizeFilename(name) {
  const base = path.basename(String(name || 'statement.csv')).replace(/[\u0000-\u001f\u007f]/g, '').slice(0, 120);
  return base || 'statement.csv';
}

/**
 * Import a statement: keep debit rows only, mask the account, ignore exact
 * duplicate rows, then re-run one-to-one matching for this user.
 */
export function importStatement(db, userId, { buffer, filename, mappingInput, today = todayIST() }) {
  if (!Buffer.isBuffer(buffer) || buffer.length === 0) {
    throw httpError(400, 'EMPTY_CSV', 'That CSV file is empty.');
  }
  const safeName = sanitizeFilename(filename);
  const fileHash = hashHex(buffer);

  const existing = db
    .prepare('SELECT * FROM statements WHERE user_id = ? AND file_hash = ?')
    .get(userId, fileHash);
  if (existing) {
    const matched = db
      .prepare("SELECT COUNT(*) AS c FROM transactions WHERE user_id = ? AND statement_id = ? AND status = 'matched'")
      .get(userId, existing.id).c;
    return {
      alreadyImported: true,
      statementId: existing.id,
      filename: existing.filename,
      importedAt: existing.imported_at,
      totalRows: existing.total_rows,
      debits: existing.debit_rows,
      added: 0,
      duplicates: existing.debit_rows,
      skippedCredits: existing.credit_rows,
      matched,
      errorCount: existing.error_count,
      errors: [],
      accountMasked: existing.account_masked === '••••' ? null : existing.account_masked,
    };
  }

  const { headers, records } = parseCsvBuffer(buffer);
  const mapping = validateMapping(mappingInput, headers);
  const headerIndex = new Map(headers.map((h, i) => [h, i]));

  const errors = [];
  const debitRows = [];
  let skippedCredits = 0;
  let debitOrdinal = 0;

  records.forEach((record, idx) => {
    const rowNumber = idx + 1;
    const dateRaw = cell(record, headerIndex, mapping.date);
    const description = cell(record, headerIndex, mapping.description).slice(0, 200) || 'Bank debit';
    const reference = cell(record, headerIndex, mapping.reference).slice(0, 100);
    const typeRaw = cell(record, headerIndex, mapping.type);
    const debitRaw = cell(record, headerIndex, mapping.debit);
    const creditRaw = cell(record, headerIndex, mapping.credit);
    const amountRaw = cell(record, headerIndex, mapping.amount);

    const anyAmount = [debitRaw, creditRaw, amountRaw].some((v) => !isBlankAmount(v));
    if (!anyAmount) return; // Footer or note line, not a transaction.

    let direction = null;
    let amountPaise = null;
    let rowError = null;

    if (mapping.debit && !isBlankAmount(debitRaw)) {
      const v = parseAmountToPaise(debitRaw);
      if (v === null) rowError = `Debit amount "${debitRaw}" is not valid.`;
      else if (v > 0) {
        direction = 'debit';
        amountPaise = v;
      } else {
        direction = 'credit';
      }
    }

    if (!direction && !rowError && mapping.credit && !isBlankAmount(creditRaw)) {
      const v = parseAmountToPaise(creditRaw);
      if (v === null) {
        if (!mapping.amount || isBlankAmount(amountRaw)) rowError = `Credit amount "${creditRaw}" is not valid.`;
      } else if (v > 0) {
        direction = 'credit';
      } else {
        direction = 'debit';
        amountPaise = -v;
      }
    }

    if (!direction && !rowError && mapping.amount && !isBlankAmount(amountRaw)) {
      const v = parseAmountToPaise(amountRaw);
      if (v === null) {
        rowError = `Amount "${amountRaw}" is not valid.`;
      } else {
        const type = typeRaw.toLowerCase();
        const saysCredit = /(^|[^a-z])(cr|credit|deposit|received)([^a-z]|$)/.test(type);
        const saysDebit = /(^|[^a-z])(dr|debit|withdrawal|withdrawl|wdl|payment|purchase|spend)([^a-z]|$)/.test(type);
        if (saysCredit && !saysDebit) {
          direction = 'credit';
        } else if (v < 0) {
          direction = 'debit';
          amountPaise = -v;
        } else {
          direction = 'debit';
          amountPaise = v;
        }
      }
    }

    if (rowError) {
      errors.push({ row: rowNumber, message: rowError });
      return;
    }
    if (!direction) return;
    if (direction === 'credit') {
      skippedCredits += 1;
      return;
    }

    const date = parseStatementDate(dateRaw, today);
    if (!date) {
      errors.push({ row: rowNumber, message: `Date "${dateRaw || '(empty)'}" is not a valid date.` });
      return;
    }
    if (!amountPaise || amountPaise <= 0) {
      errors.push({ row: rowNumber, message: 'Debit amount must be more than zero.' });
      return;
    }

    const accountRaw = mapping.account ? cell(record, headerIndex, mapping.account) : '';
    debitOrdinal += 1;
    const fingerprint = hashHex(
      [date, amountPaise, description.toLowerCase(), reference.toLowerCase(), debitOrdinal].join('|')
    );

    debitRows.push({
      date,
      amountPaise,
      description,
      reference,
      account: accountRaw ? maskAccount(accountRaw) : null,
      fingerprint,
    });
  });

  const importedAt = nowISO();
  const primaryAccount = debitRows.find((r) => r.account && r.account !== '••••')?.account || null;

  let statementId;
  let added = 0;
  let duplicates = 0;

  withTransaction(db, () => {
    const info = db
      .prepare(
        `INSERT INTO statements (user_id, filename, file_hash, account_masked, imported_at, total_rows, debit_rows, credit_rows, duplicate_rows, error_count)
         VALUES (?, ?, ?, ?, ?, ?, 0, 0, 0, 0)`
      )
      .run(userId, safeName, fileHash, primaryAccount || '••••', importedAt, records.length);
    statementId = Number(info.lastInsertRowid);

    const insert = db.prepare(
      `INSERT OR IGNORE INTO transactions
       (user_id, statement_id, txn_date, amount_paise, description, reference, account_masked, fingerprint, status, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'unmatched', ?)`
    );
    for (const row of debitRows) {
      const result = insert.run(
        userId,
        statementId,
        row.date,
        row.amountPaise,
        row.description,
        row.reference || null,
        row.account || primaryAccount || '••••',
        row.fingerprint,
        importedAt
      );
      if (Number(result.changes) > 0) added += 1;
      else duplicates += 1;
    }
    db.prepare(
      'UPDATE statements SET debit_rows = ?, credit_rows = ?, duplicate_rows = ?, error_count = ? WHERE id = ?'
    ).run(debitRows.length, skippedCredits, duplicates, errors.length, statementId);
  });

  recomputeMatches(db, userId);

  const matched = db
    .prepare("SELECT COUNT(*) AS c FROM transactions WHERE user_id = ? AND statement_id = ? AND status = 'matched'")
    .get(userId, statementId).c;

  return {
    alreadyImported: false,
    statementId,
    filename: safeName,
    importedAt,
    totalRows: records.length,
    debits: debitRows.length,
    added,
    duplicates,
    skippedCredits,
    matched,
    errorCount: errors.length,
    errors: errors.slice(0, 40),
    accountMasked: primaryAccount,
  };
}
