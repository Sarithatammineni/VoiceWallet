import { useMemo, useRef, useState, type DragEvent } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  ArrowLeft,
  ArrowRight,
  Check,
  CircleAlert,
  CircleCheck,
  Download,
  FileSpreadsheet,
  Info,
  LoaderCircle,
  LockKeyhole,
  ShieldCheck,
  Sparkles,
  Upload as UploadIcon,
} from 'lucide-react';
import { ApiError, api, errorMessage, notifyDataChanged, uploadWithProgress } from '../api';
import type { ColumnMapping, MappingKey, StatementPreview, StatementSummary } from '../types';
import { formatFileSize } from '../utils/format';

type Step = 'pick' | 'map' | 'importing' | 'done';

const EMPTY_MAPPING: ColumnMapping = {
  date: null,
  description: null,
  debit: null,
  credit: null,
  amount: null,
  type: null,
  reference: null,
  account: null,
};

const MAX_BYTES = 5 * 1024 * 1024;

const FIELDS: { key: MappingKey; label: string; hint: string; required?: boolean }[] = [
  { key: 'date', label: 'Date', hint: 'When the payment happened.', required: true },
  { key: 'description', label: 'Description', hint: 'Merchant, narration or remarks.', required: true },
  { key: 'debit', label: 'Debit amount', hint: 'Money taken out of your account.', required: true },
  { key: 'credit', label: 'Credit amount', hint: 'Money received. These rows are skipped.' },
  { key: 'amount', label: 'Amount', hint: 'Use this if the file has one amount column instead of debit/credit.' },
  { key: 'type', label: 'Debit / credit type', hint: 'Helps tell a debit from a credit when using Amount.' },
  { key: 'reference', label: 'Reference', hint: 'UPI ref, cheque no. or transaction ID.' },
  { key: 'account', label: 'Account number', hint: 'Only the last 4 digits are kept. Never the full number.' },
];

function normalizeMapping(input: Partial<ColumnMapping> | null | undefined): ColumnMapping {
  const out = { ...EMPTY_MAPPING };
  for (const key of Object.keys(EMPTY_MAPPING) as MappingKey[]) {
    const value = input?.[key];
    out[key] = value && typeof value === 'string' ? value : null;
  }
  return out;
}

function mappingProblems(mapping: ColumnMapping): string[] {
  const problems: string[] = [];
  if (!mapping.date) problems.push('Choose the date column.');
  if (!mapping.description) problems.push('Choose the description column.');
  if (!mapping.debit && !mapping.amount) problems.push('Choose a debit column or an amount column.');
  const amountCols = [mapping.debit, mapping.credit, mapping.amount].filter(Boolean) as string[];
  if (new Set(amountCols).size !== amountCols.length) {
    problems.push('Debit, credit and amount must use different columns.');
  }
  if (mapping.date && mapping.date === mapping.description) {
    problems.push('Date and description must use different columns.');
  }
  return problems;
}

export default function Upload() {
  const navigate = useNavigate();
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const [step, setStep] = useState<Step>('pick');
  const [file, setFile] = useState<File | null>(null);
  const [preview, setPreview] = useState<StatementPreview | null>(null);
  const [mapping, setMapping] = useState<ColumnMapping>(EMPTY_MAPPING);
  const [error, setError] = useState<string | null>(null);
  const [problems, setProblems] = useState<string[]>([]);
  const [previewing, setPreviewing] = useState(false);
  const [progress, setProgress] = useState(0);
  const [summary, setSummary] = useState<StatementSummary | null>(null);

  const localProblems = useMemo(() => mappingProblems(mapping), [mapping]);
  const shownProblems = problems.length ? problems : localProblems;
  const canImport = Boolean(file) && localProblems.length === 0 && step === 'map';

  const resetToPick = () => {
    setStep('pick');
    setFile(null);
    setPreview(null);
    setMapping(EMPTY_MAPPING);
    setError(null);
    setProblems([]);
    setSummary(null);
    setProgress(0);
    if (fileInputRef.current) fileInputRef.current.value = '';
  };

  const goBack = () => {
    if (step === 'importing') return;
    if (step === 'map') {
      resetToPick();
      return;
    }
    if (step === 'done' && summary && summary.debits === 0 && summary.errorCount > 0 && preview && file) {
      setStep('map');
      setSummary(null);
      setError(null);
      return;
    }
    navigate('/missed');
  };

  const handleFile = async (picked: File) => {
    setError(null);
    setProblems([]);
    if (!picked) return;
    const name = picked.name.toLowerCase();
    if (!name.endsWith('.csv') && !name.endsWith('.txt')) {
      setError('Choose a .csv file. Excel files are not supported.');
      return;
    }
    if (picked.size === 0) {
      setError('That file is empty. Choose another CSV.');
      return;
    }
    if (picked.size > MAX_BYTES) {
      setError('That file is larger than 5 MB. Split the statement and upload a smaller month.');
      return;
    }

    setPreviewing(true);
    setFile(picked);
    try {
      const form = new FormData();
      form.append('file', picked);
      const res = await api<StatementPreview>('/api/statements/preview', { method: 'POST', body: form });
      setPreview(res);
      setMapping(normalizeMapping(res.mapping));
      setStep('map');
    } catch (err) {
      setFile(null);
      setError(errorMessage(err));
    } finally {
      setPreviewing(false);
    }
  };

  const onDrop = (e: DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    const dropped = e.dataTransfer.files?.[0];
    if (dropped) void handleFile(dropped);
  };

  const runImport = async () => {
    if (!file || !canImport) {
      setProblems(localProblems);
      return;
    }
    setError(null);
    setProblems([]);
    setProgress(0);
    setStep('importing');
    try {
      const form = new FormData();
      form.append('file', file);
      form.append('mapping', JSON.stringify(mapping));
      const res = await uploadWithProgress<{ summary: StatementSummary }>('/api/statements/import', form, setProgress);
      setSummary(res.summary);
      setStep('done');
      notifyDataChanged();
    } catch (err) {
      setError(errorMessage(err));
      if (err instanceof ApiError && err.problems?.length) setProblems(err.problems);
      setStep('map');
    }
  };

  return (
    <div className="screen-frame upload-screen">
      <header className="screen-top">
        <button type="button" className="icon-btn" onClick={goBack} disabled={step === 'importing'} aria-label="Go back">
          <ArrowLeft size={21} />
        </button>
        <span className="screen-top-title">Upload statement</span>
        <span className="top-spacer" />
      </header>

      {step === 'pick' && (
        <div className="upload-body">
          <div className="upload-intro">
            <span className="step-kicker">
              <span>CSV</span> Bank statement
            </span>
            <h1>Let’s find what slipped your mind.</h1>
            <p>Add a CSV statement. We read the debits, check them against your diary, and show you only what is missing.</p>
          </div>

          <section className="privacy-card" aria-label="Privacy note">
            <div className="privacy-card-head">
              <span className="privacy-icon" aria-hidden>
                <ShieldCheck size={21} />
              </span>
              <h2>Private by design</h2>
            </div>
            <ul>
              <li>
                <Check size={15} aria-hidden /> Your CSV is read in memory. The file is never stored.
              </li>
              <li>
                <Check size={15} aria-hidden /> Only debit rows are kept. Credits and refunds are skipped.
              </li>
              <li>
                <LockKeyhole size={15} aria-hidden /> Account numbers are masked to the last 4 digits.
              </li>
            </ul>
          </section>

          <div
            className={`dropzone ${previewing ? 'is-busy' : ''}`}
            onDragOver={(e) => e.preventDefault()}
            onDrop={onDrop}
          >
            <span className="dropzone-icon" aria-hidden>
              {previewing ? <LoaderCircle size={30} className="spin" /> : <FileSpreadsheet size={32} />}
            </span>
            <h2>{previewing ? 'Reading your columns…' : 'Choose your CSV statement'}</h2>
            <p>CSV or TXT, up to 5 MB. You will check the column mapping before anything is imported.</p>
            <button
              type="button"
              className="btn btn-primary btn-lg"
              onClick={() => fileInputRef.current?.click()}
              disabled={previewing}
            >
              <UploadIcon size={18} aria-hidden /> Choose CSV file
            </button>
            <input
              ref={fileInputRef}
              className="sr-only"
              type="file"
              accept=".csv,text/csv,.txt,text/plain"
              onChange={(e) => {
                const picked = e.target.files?.[0];
                if (picked) void handleFile(picked);
                e.target.value = '';
              }}
              aria-label="Choose a CSV statement"
            />
          </div>

          {error && (
            <div className="inline-error" role="alert">
              <CircleAlert size={19} aria-hidden />
              <span>{error}</span>
            </div>
          )}

          <div className="sample-box">
            <div>
              <strong>Just trying it out?</strong>
              <p>Our sample uses TODAY and YESTERDAY, so it always lines up with entries you make today.</p>
            </div>
            <a className="btn btn-cream btn-sm" href="/api/sample-statement.csv" download>
              <Download size={16} aria-hidden /> Sample CSV
            </a>
          </div>

          <p className="upload-footnote">
            <Info size={15} aria-hidden /> Matching compares debits only. The amount must be equal and dates must be within one day.
          </p>
        </div>
      )}

      {step === 'map' && preview && file && (
        <div className="upload-body">
          <div className="file-chip">
            <span className="file-chip-icon" aria-hidden>
              <FileSpreadsheet size={20} />
            </span>
            <span className="file-chip-text">
              <strong>{file.name}</strong>
              <small>
                {formatFileSize(file.size)} · {preview.totalRows} {preview.totalRows === 1 ? 'row' : 'rows'}
              </small>
            </span>
            <button type="button" className="text-link small-link" onClick={resetToPick}>
              Change
            </button>
          </div>

          <div className="upload-intro compact">
            <h1>Match your columns.</h1>
            <p>We guessed these from your file. Check that the right information sits in the right place.</p>
          </div>

          <section className="preview-card" aria-label="File preview">
            <div className="preview-head">
              <h2>Preview</h2>
              <span>First {Math.min(3, preview.rows.length)} of {preview.totalRows} rows · masked</span>
            </div>
            {preview.rows.length === 0 ? (
              <p className="preview-empty">No data rows were found under the header.</p>
            ) : (
              <div className="preview-table-wrap">
                <table className="preview-table">
                  <thead>
                    <tr>
                      {preview.headers.map((h) => (
                        <th key={h}>{h}</th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {preview.rows.slice(0, 3).map((row, i) => (
                      <tr key={i}>
                        {preview.headers.map((h) => (
                          <td key={h}>{row[h] || '—'}</td>
                        ))}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </section>

          <section className="mapping-card" aria-label="Column mapping">
            <div className="mapping-head">
              <h2>Which column is which?</h2>
              <span>
                <span className="req-star">*</span> Needed
              </span>
            </div>
            <div className="mapping-list">
              {FIELDS.map((field) => (
                <label key={field.key} className="mapping-row">
                  <span className="mapping-label">
                    <strong>
                      {field.label}
                      {field.required && field.key !== 'debit' ? <span className="req-star"> *</span> : null}
                    </strong>
                    <small>{field.hint}</small>
                  </span>
                  <select
                    className="select"
                    value={mapping[field.key] ?? ''}
                    onChange={(e) => {
                      const value = e.target.value || null;
                      setMapping((prev) => ({ ...prev, [field.key]: value }));
                      setProblems([]);
                      setError(null);
                    }}
                    aria-label={`${field.label} column`}
                  >
                    <option value="">Not in my file</option>
                    {preview.headers.map((h) => (
                      <option key={h} value={h}>
                        {h}
                      </option>
                    ))}
                  </select>
                </label>
              ))}
            </div>
            <p className="mapping-note">
              <Info size={15} aria-hidden /> Map either Debit amount or Amount. If your file has separate Debit and Credit columns, map both.
            </p>
          </section>

          {shownProblems.length > 0 && (
            <div className="problem-box" role="alert">
              <div className="problem-head">
                <CircleAlert size={18} aria-hidden /> Check the mapping
              </div>
              <ul>
                {shownProblems.map((p) => (
                  <li key={p}>{p}</li>
                ))}
              </ul>
            </div>
          )}

          {error && (
            <div className="inline-error" role="alert">
              <CircleAlert size={19} aria-hidden />
              <span>{error}</span>
            </div>
          )}

          <div className="upload-actions">
            <button type="button" className="btn btn-primary btn-xl btn-full" onClick={() => void runImport()} disabled={!canImport}>
              <Sparkles size={19} aria-hidden /> Find my missed expenses
            </button>
            <p className="upload-footnote">
              <ShieldCheck size={15} aria-hidden /> Only debit rows are saved. The file and full account number are not kept.
            </p>
          </div>
        </div>
      )}

      {step === 'importing' && (
        <div className="importing-state">
          <div className="importing-orb" aria-hidden>
            <LoaderCircle size={40} className="spin" />
          </div>
          <h1>Checking your debits…</h1>
          <p>{progress < 100 ? 'Sending your statement securely.' : 'Reading rows and matching them with your diary.'}</p>
          <div className="progress-block">
            <div className="progress-track" role="progressbar" aria-valuemin={0} aria-valuemax={100} aria-valuenow={progress}>
              <span style={{ width: `${Math.max(4, progress)}%` }} />
            </div>
            <span className="progress-label">{progress < 100 ? `Uploading ${progress}%` : 'Almost there…'}</span>
          </div>
          <p className="importing-note">Account numbers are masked as we go. Hang tight.</p>
        </div>
      )}

      {step === 'done' && summary && (
        <div className="upload-body">
          {(() => {
            const errorsOnly = summary.debits === 0 && summary.errorCount > 0;
            const noDebits = summary.debits === 0 && summary.errorCount === 0;
            const noNew = !summary.alreadyImported && summary.added === 0 && summary.duplicates > 0;
            const title = summary.alreadyImported
              ? 'Already uploaded.'
              : errorsOnly
                ? 'We could not read those rows.'
                : noDebits
                  ? 'No debits in this file.'
                  : noNew
                    ? 'Nothing new this time.'
                    : 'Statement read!';
            const message = summary.alreadyImported
              ? 'This exact file is already in your records. We did not add it twice.'
              : errorsOnly
                ? 'No debit rows could be read. Check the mapping and try again, or fix the file and re-upload.'
                : noDebits
                  ? 'Every row was a credit or had no amount. There is nothing to chase from this file.'
                  : noNew
                    ? 'Every debit in this file was already imported before. Re-uploading never creates duplicates.'
                    : `${summary.added} ${summary.added === 1 ? 'debit was' : 'debits were'} added from ${summary.filename}.`;
            return (
              <>
                <div className={`result-card ${errorsOnly ? 'is-error' : noNew || summary.alreadyImported ? 'is-neutral' : ''}`}>
                  <span className="result-icon" aria-hidden>
                    {errorsOnly ? <CircleAlert size={30} /> : summary.alreadyImported || noNew ? <Info size={30} /> : <CircleCheck size={32} />}
                  </span>
                  <span className="step-kicker">
                    <span>DONE</span> {summary.accountMasked ? `Account ${summary.accountMasked}` : 'Statement check'}
                  </span>
                  <h1>{title}</h1>
                  <p>{message}</p>

                  <div className="result-stats">
                    <div className="result-stat result-stat-accent">
                      <small>New debits added</small>
                      <strong>{summary.added}</strong>
                    </div>
                    <div className="result-stat">
                      <small>Linked to your diary</small>
                      <strong>{summary.matched}</strong>
                    </div>
                    <div className="result-stat">
                      <small>{summary.alreadyImported || noNew ? 'Duplicates skipped' : 'Already seen before'}</small>
                      <strong>{summary.duplicates}</strong>
                    </div>
                    <div className="result-stat">
                      <small>Credits skipped</small>
                      <strong>{summary.skippedCredits}</strong>
                    </div>
                  </div>
                  {summary.errorCount > 0 && (
                    <div className="row-errors">
                      <div className="row-errors-head">
                        <CircleAlert size={17} aria-hidden /> {summary.errorCount} {summary.errorCount === 1 ? 'row was' : 'rows were'} skipped
                      </div>
                      <ul>
                        {summary.errors.map((e, i) => (
                          <li key={`${e.row}-${i}`}>
                            <strong>Row {e.row}:</strong> {e.message}
                          </li>
                        ))}
                      </ul>
                      {summary.errorCount > summary.errors.length && (
                        <p className="row-errors-more">+ {summary.errorCount - summary.errors.length} more rows with problems.</p>
                      )}
                    </div>
                  )}
                </div>

                <div className="result-actions">
                  {!errorsOnly && !noDebits && (
                    <button type="button" className="btn btn-primary btn-xl btn-full" onClick={() => navigate('/missed')}>
                      Open Missed expenses <ArrowRight size={19} aria-hidden />
                    </button>
                  )}
                  {errorsOnly ? (
                    <>
                      <button type="button" className="btn btn-primary btn-xl btn-full" onClick={goBack}>
                        Fix column mapping
                      </button>
                      <button type="button" className="btn btn-ghost btn-lg btn-full" onClick={resetToPick}>
                        Choose another file
                      </button>
                    </>
                  ) : (
                    <button type="button" className="btn btn-ghost btn-lg btn-full" onClick={resetToPick}>
                      Upload another file
                    </button>
                  )}
                  <button type="button" className="text-link center-link" onClick={() => navigate('/')}>
                    Back to Home
                  </button>
                </div>
              </>
            );
          })()}
        </div>
      )}
    </div>
  );
}
