import { useCallback, useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  ArrowRight,
  Check,
  CircleAlert,
  CircleCheck,
  FileSpreadsheet,
  Landmark,
  LoaderCircle,
  Mic,
  Plus,
  RefreshCw,
  Upload,
  X,
} from 'lucide-react';
import { api, errorMessage, notifyDataChanged } from '../api';
import { CaughtUpArt, OnboardArt } from '../components/Art';
import { useToast } from '../context/ToastContext';
import type { Category, Draft, Entry, MissedData, StatementRecord, Transaction } from '../types';
import {
  guessCategoryFromText,
  merchantFromDescription,
  paymentFromDescription,
} from '../utils/categories';
import { draftEntryFromBank, saveDraft } from '../utils/draft';
import { formatINR, relativeDayLabel } from '../utils/format';

function importedLabel(iso: string): string {
  try {
    return new Intl.DateTimeFormat('en-IN', {
      day: 'numeric',
      month: 'short',
      timeZone: 'Asia/Kolkata',
    }).format(new Date(iso));
  } catch {
    return '';
  }
}

export default function Missed() {
  const navigate = useNavigate();
  const { toast } = useToast();
  const [data, setData] = useState<MissedData | null>(null);
  const [categories, setCategories] = useState<Category[]>([]);
  const [statements, setStatements] = useState<StatementRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [busyKey, setBusyKey] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [missed, cats, stmts] = await Promise.all([
        api<MissedData>('/api/transactions/missed'),
        api<{ categories: Category[] }>('/api/categories'),
        api<{ statements: StatementRecord[] }>('/api/statements'),
      ]);
      setData(missed);
      setCategories(cats.categories);
      setStatements(stmts.statements);
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const matchSame = async (txn: Transaction, entry: Entry) => {
    if (busyKey) return;
    setBusyKey(`match-${txn.id}`);
    try {
      const res = await api<{ missed: MissedData }>(`/api/transactions/${txn.id}/match`, {
        json: { entryId: entry.id },
      });
      setData(res.missed);
      notifyDataChanged();
      toast('Linked to your diary entry.', 'success');
    } catch (err) {
      toast(errorMessage(err), 'error');
    } finally {
      setBusyKey(null);
    }
  };

  const rejectSame = async (txn: Transaction) => {
    if (busyKey) return;
    setBusyKey(`reject-${txn.id}`);
    try {
      const res = await api<{ missed: MissedData }>(`/api/transactions/${txn.id}/reject`, { json: {} });
      setData(res.missed);
      notifyDataChanged();
      toast('Moved to “Not in your diary”.');
    } catch (err) {
      toast(errorMessage(err), 'error');
    } finally {
      setBusyKey(null);
    }
  };

  const ignore = async (txn: Transaction) => {
    if (busyKey) return;
    setBusyKey(`ignore-${txn.id}`);
    try {
      const res = await api<{ missed: MissedData }>(`/api/transactions/${txn.id}/ignore`, { json: {} });
      setData(res.missed);
      notifyDataChanged();
      toast('Ignored. This debit will not be flagged again.');
    } catch (err) {
      toast(errorMessage(err), 'error');
    } finally {
      setBusyKey(null);
    }
  };

  const addManually = (txn: Transaction) => {
    if (!categories.length) {
      toast('Categories are still loading. Try again in a moment.', 'error');
      return;
    }
    const merchant = merchantFromDescription(txn.description);
    const category = guessCategoryFromText(`${txn.description} ${merchant}`, categories);
    const payment = paymentFromDescription(txn.description);
    const draft: Draft = {
      entries: [draftEntryFromBank(txn, categories, merchant, category, payment)],
      transcript: null,
      followUp: null,
      notice: 'We filled this from the bank description. Check it before saving.',
      mode: 'bank',
      sourceTxn: txn,
      origin: 'bank',
      typed: false,
    };
    saveDraft(draft);
    navigate('/confirm');
  };

  const addByVoice = (txn: Transaction) => {
    navigate(`/record?txn=${txn.id}`);
  };

  const counts = data?.counts;
  const hasStatements = statements.length > 0;
  const caughtUp = Boolean(data && counts && counts.total === 0 && hasStatements);

  return (
    <div className="page missed-page">
      <header className="page-head">
        <div>
          <p className="eyebrow">Bank vs diary</p>
          <h1>Missed</h1>
        </div>
        <button type="button" className="round-add-btn round-add-pink" onClick={() => navigate('/upload')} aria-label="Upload a bank statement">
          <Upload size={20} aria-hidden />
        </button>
      </header>
      <p className="page-sub">Bank debits that do not have a home in your diary yet.</p>

      {loading && !data ? (
        <div className="missed-skeleton" aria-label="Loading missed expenses">
          <div className="skeleton skeleton-alert" />
          <div className="skeleton skeleton-card" />
          <div className="skeleton skeleton-card" />
        </div>
      ) : error && !data ? (
        <div className="error-card">
          <CircleAlert size={24} aria-hidden />
          <h2>We could not check your bank debits.</h2>
          <p>{error}</p>
          <button type="button" className="btn btn-primary" onClick={() => void load()}>
            <RefreshCw size={17} aria-hidden /> Try again
          </button>
        </div>
      ) : data && counts ? (
        <>
          {!hasStatements && counts.total === 0 ? (
            <div className="empty-state">
              <div className="empty-art">
                <OnboardArt slide={2} />
              </div>
              <h2>Nothing to chase yet.</h2>
              <p>Upload a bank statement and SpendSay will flag the debits that are not in your diary.</p>
              <button type="button" className="btn btn-primary btn-lg" onClick={() => navigate('/upload')}>
                <Upload size={19} aria-hidden /> Upload statement
              </button>
              <a className="text-link center-link" href="/api/sample-statement.csv" download>
                Download the sample CSV
              </a>
            </div>
          ) : null}

          {caughtUp && (
            <div className="caught-up-card">
              <div className="caught-up-art">
                <CaughtUpArt />
              </div>
              <h2>All caught up!</h2>
              <p>Every bank debit we found has a home in your diary, or was ignored by you.</p>
              <button type="button" className="btn btn-primary btn-lg" onClick={() => navigate('/upload')}>
                <Upload size={19} aria-hidden /> Upload another statement
              </button>
            </div>
          )}

          {data.uncertain.length > 0 && (
            <section className="missed-section">
              <div className="section-head">
                <h2>Is this the same expense?</h2>
                <span className="count-chip count-chip-pink">{data.uncertain.length}</span>
              </div>
              <p className="section-sub">Same amount, dates within a day. We did not link it on our own. You decide.</p>

              <div className="missed-list">
                {data.uncertain.map((item) => {
                  const txn = item.transaction;
                  const candidate = item.candidates[0];
                  const entry = candidate.entry;
                  const gap = Math.abs(candidate.date_gap_days);
                  const extras = item.extra_candidates + Math.max(0, item.candidates.length - 1);
                  const matchBusy = busyKey === `match-${txn.id}`;
                  const rejectBusy = busyKey === `reject-${txn.id}`;
                  return (
                    <article key={txn.id} className="uncertain-card" aria-busy={matchBusy || rejectBusy}>
                      <div className="uncertain-top">
                        <span className="bank-tag">
                          <Landmark size={14} aria-hidden /> Bank debit · {formatINR(txn.amount)}
                        </span>
                        <span className="gap-tag">{gap === 0 ? 'Same day' : `${gap} day${gap === 1 ? '' : 's'} apart`}</span>
                      </div>
                      <div className="uncertain-pair">
                        <div className="pair-side">
                          <small>Bank says</small>
                          <strong>{txn.description}</strong>
                          <span>{relativeDayLabel(txn.date)} · {txn.account_masked}</span>
                        </div>
                        <span className="pair-link" aria-hidden>
                          <ArrowRight size={17} />
                        </span>
                        <div className="pair-side pair-side-you">
                          <small>You noted</small>
                          <strong>{entry.merchant}</strong>
                          <span>{entry.category} · {relativeDayLabel(entry.date)}</span>
                        </div>
                      </div>
                      {extras > 0 && (
                        <p className="pair-extra">+{extras} other {extras === 1 ? 'entry is' : 'entries are'} close to this debit too.</p>
                      )}
                      <div className="uncertain-actions">
                        <button
                          type="button"
                          className="btn btn-ink btn-sm btn-grow"
                          disabled={Boolean(busyKey)}
                          onClick={() => void matchSame(txn, entry)}
                        >
                          {matchBusy ? <LoaderCircle size={17} className="spin" aria-hidden /> : <Check size={17} aria-hidden />}
                          Yes, same
                        </button>
                        <button
                          type="button"
                          className="btn btn-cream btn-sm btn-grow"
                          disabled={Boolean(busyKey)}
                          onClick={() => void rejectSame(txn)}
                        >
                          {rejectBusy ? <LoaderCircle size={17} className="spin" aria-hidden /> : <X size={17} aria-hidden />}
                          Not the same
                        </button>
                      </div>
                    </article>
                  );
                })}
              </div>
            </section>
          )}

          {data.unmatched.length > 0 && (
            <section className="missed-section">
              <div className="section-head">
                <h2>Not in your diary</h2>
                <span className="count-chip">{data.unmatched.length}</span>
              </div>
              <p className="section-sub">Add them in a tap, speak a voice note, or ignore them for good.</p>

              <div className="missed-list">
                {data.unmatched.map((txn) => {
                  const ignoreBusy = busyKey === `ignore-${txn.id}`;
                  return (
                    <article key={txn.id} className="missed-card" aria-busy={ignoreBusy}>
                      <div className="missed-card-top">
                        <span className="missed-icon" aria-hidden>
                          <Landmark size={19} />
                        </span>
                        <div className="missed-info">
                          <p className="missed-desc">{txn.description}</p>
                          <p className="missed-meta">
                            {relativeDayLabel(txn.date)} · {txn.account_masked}
                            {txn.reference ? ` · ${txn.reference}` : ''}
                          </p>
                        </div>
                        <span className="missed-amount">{formatINR(txn.amount)}</span>
                      </div>
                      <div className="missed-actions">
                        <button
                          type="button"
                          className="btn btn-ink btn-sm"
                          onClick={() => addManually(txn)}
                          disabled={Boolean(busyKey)}
                        >
                          <Plus size={16} aria-hidden /> Add
                        </button>
                        <button
                          type="button"
                          className="btn btn-voice-soft btn-sm"
                          onClick={() => addByVoice(txn)}
                          disabled={Boolean(busyKey)}
                        >
                          <Mic size={16} aria-hidden /> Voice note
                        </button>
                        <button
                          type="button"
                          className="btn btn-ghost btn-sm"
                          onClick={() => void ignore(txn)}
                          disabled={Boolean(busyKey)}
                        >
                          {ignoreBusy ? <LoaderCircle size={16} className="spin" aria-hidden /> : <X size={16} aria-hidden />}
                          Ignore
                        </button>
                      </div>
                    </article>
                  );
                })}
              </div>
            </section>
          )}

          {hasStatements && (
            <section className="section statements-section">
              <div className="section-head">
                <h2>Uploaded statements</h2>
                <button type="button" className="text-link" onClick={() => navigate('/upload')}>
                  Upload another <ArrowRight size={15} aria-hidden />
                </button>
              </div>
              <div className="statement-list">
                {statements.slice(0, 3).map((s) => (
                  <div key={s.id} className="statement-row">
                    <span className="statement-icon" aria-hidden>
                      <FileSpreadsheet size={19} />
                    </span>
                    <div className="statement-info">
                      <strong>{s.filename}</strong>
                      <small>
                        {s.account_masked !== '••••' ? s.account_masked : 'Account hidden'} · {importedLabel(s.imported_at)} ·{' '}
                        {s.debit_rows} {s.debit_rows === 1 ? 'debit' : 'debits'}
                      </small>
                    </div>
                    <span className="statement-stat">
                      <CircleCheck size={14} aria-hidden /> {s.matched_count}/{s.debit_rows}
                    </span>
                  </div>
                ))}
              </div>
            </section>
          )}

          <section className="how-card" aria-label="How matching works">
            <h3>How we match</h3>
            <ol>
              <li>
                <span>1</span> Only debits are compared. Credits and refunds are skipped.
              </li>
              <li>
                <span>2</span> The amount must be equal, and the dates must be within one day.
              </li>
              <li>
                <span>3</span> Same-day matches link on their own. One-day-apart matches wait for your call.
              </li>
            </ol>
          </section>
        </>
      ) : null}

    </div>
  );
}
