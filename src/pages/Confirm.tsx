import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  ArrowLeft,
  Banknote,
  Check,
  CircleAlert,
  CreditCard,
  Info,
  Landmark,
  LoaderCircle,
  MessageCircle,
  Plus,
  RefreshCw,
  Smartphone,
  Trash2,
  X,
} from 'lucide-react';
import { api, errorMessage, notifyDataChanged } from '../api';
import { CategoryIcon } from '../components/CategoryIcon';
import { Dialog } from '../components/Dialog';
import { useToast } from '../context/ToastContext';
import type { Category, Draft, DraftEntry, Entry, PaymentMethod } from '../types';
import { resolveCategoryMeta } from '../utils/categories';
import { blankDraftEntry, clearDraft, loadDraft, saveDraft } from '../utils/draft';
import {
  confidenceLabel,
  formatINR,
  parseAmountInput,
  sanitizeAmountInput,
  todayISTClient,
} from '../utils/format';

const PAYMENT_OPTIONS: { value: PaymentMethod; label: string; icon: typeof Banknote }[] = [
  { value: 'cash', label: 'Cash', icon: Banknote },
  { value: 'upi', label: 'UPI', icon: Smartphone },
  { value: 'card', label: 'Card', icon: CreditCard },
];

function genericFollowUp(merchant: string): string {
  const label = (merchant || 'that').toLowerCase();
  return `How much did ${label} cost?`;
}

export default function Confirm() {
  const navigate = useNavigate();
  const { toast } = useToast();

  const [draft, setDraft] = useState<Draft | null>(() => loadDraft());
  const [categories, setCategories] = useState<Category[]>([]);
  const [catsLoading, setCatsLoading] = useState(true);
  const [catsError, setCatsError] = useState<string | null>(null);
  const [showErrors, setShowErrors] = useState(false);
  const [saving, setSaving] = useState(false);
  const [discardOpen, setDiscardOpen] = useState(false);
  const [followUpInput, setFollowUpInput] = useState('');
  const [followUpError, setFollowUpError] = useState<string | null>(null);
  const listTopRef = useRef<HTMLDivElement | null>(null);

  const loadCategories = useCallback(async () => {
    setCatsLoading(true);
    setCatsError(null);
    try {
      const res = await api<{ categories: Category[] }>('/api/categories');
      setCategories(res.categories);
    } catch (err) {
      setCatsError(errorMessage(err));
    } finally {
      setCatsLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadCategories();
  }, [loadCategories]);

  // Keep the draft in sessionStorage so a refresh does not lose what was heard.
  useEffect(() => {
    if (draft) saveDraft(draft);
  }, [draft]);

  // If a category was renamed or removed in another tab, point the entry at Other.
  useEffect(() => {
    if (!categories.length) return;
    setDraft((prev) => {
      if (!prev) return prev;
      let changed = false;
      const fallback = categories.find((c) => c.name.toLowerCase() === 'other')?.name || categories[0].name;
      const entries = prev.entries.map((e) => {
        if (categories.some((c) => c.name === e.category)) return e;
        changed = true;
        return { ...e, category: fallback };
      });
      return changed ? { ...prev, entries } : prev;
    });
  }, [categories]);

  const flaggedIndex = draft ? draft.entries.findIndex((e) => e.needsAmount) : -1;
  const flaggedEntry = flaggedIndex >= 0 && draft ? draft.entries[flaggedIndex] : null;

  const totals = useMemo(() => {
    if (!draft) return { total: 0, validCount: 0 };
    return draft.entries.reduce(
      (acc, e) => {
        const value = parseAmountInput(e.amount);
        return { total: acc.total + (value ?? 0), validCount: acc.validCount + (value !== null ? 1 : 0) };
      },
      { total: 0, validCount: 0 }
    );
  }, [draft]);

  const updateEntry = (clientId: string, patch: Partial<DraftEntry>) => {
    setDraft((prev) => {
      if (!prev) return prev;
      return { ...prev, entries: prev.entries.map((e) => (e.clientId === clientId ? { ...e, ...patch } : e)) };
    });
  };

  const removeEntry = (clientId: string) => {
    setDraft((prev) => {
      if (!prev || prev.entries.length <= 1) return prev;
      return { ...prev, entries: prev.entries.filter((e) => e.clientId !== clientId) };
    });
  };

  const addAnother = () => {
    setDraft((prev) => {
      if (!prev) return prev;
      const entry = blankDraftEntry(categories);
      return { ...prev, entries: [...prev.entries, entry] };
    });
    setShowErrors(false);
    window.setTimeout(() => {
      window.scrollTo({ top: document.documentElement.scrollHeight, behavior: 'smooth' });
    }, 80);
  };

  const answerFollowUp = () => {
    if (!draft || !flaggedEntry) return;
    const amount = parseAmountInput(followUpInput);
    if (amount === null) {
      setFollowUpError('Enter the amount in rupees, like 80 or 120.50.');
      return;
    }
    setFollowUpError(null);
    setDraft((prev) => {
      if (!prev) return prev;
      return {
        ...prev,
        followUp: null,
        entries: prev.entries.map((e) =>
          e.clientId === flaggedEntry.clientId
            ? { ...e, amount: String(amount), needsAmount: false, confidence: Math.max(e.confidence, 0.85), isNew: false }
            : e
        ),
      };
    });
    setFollowUpInput('');
    window.setTimeout(() => listTopRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' }), 80);
  };

  const removeFlagged = () => {
    if (!draft || !flaggedEntry) return;
    if (draft.entries.length <= 1) {
      clearDraft();
      navigate(draft.sourceTxn ? '/missed' : '/', { replace: true });
      return;
    }
    setDraft((prev) => {
      if (!prev) return prev;
      const remaining = prev.entries.filter((e) => e.clientId !== flaggedEntry.clientId);
      const stillMissing = remaining.some((e) => e.needsAmount);
      return { ...prev, entries: remaining, followUp: stillMissing ? null : prev.followUp };
    });
  };

  const discard = () => {
    const target = draft?.sourceTxn ? '/missed' : '/';
    clearDraft();
    navigate(target, { replace: true });
  };

  const saveAll = async () => {
    if (!draft || saving) return;
    const invalid = draft.entries.some((e) => parseAmountInput(e.amount) === null || !e.merchant.trim());
    if (invalid) {
      setShowErrors(true);
      toast('Check the highlighted fields before saving.', 'error');
      window.setTimeout(() => {
        document.querySelector('.confirm-card.has-error')?.scrollIntoView({ behavior: 'smooth', block: 'center' });
      }, 60);
      return;
    }

    setSaving(true);
    try {
      const res = await api<{ entries: Entry[]; matched: boolean | null; matchWarning: string | null }>('/api/entries', {
        json: {
          entries: draft.entries.map((e) => ({
            amount: parseAmountInput(e.amount),
            category: e.category,
            merchant: e.merchant.trim(),
            date: e.date,
            payment_method: e.payment_method,
            confidence: e.confidence,
          })),
          source: draft.sourceTxn ? 'missed' : draft.origin === 'typed' ? 'typed' : 'voice',
          matchTransactionId: draft.sourceTxn?.id ?? null,
        },
      });
      clearDraft();
      notifyDataChanged();
      const count = res.entries.length;
      toast(`${count} ${count === 1 ? 'expense' : 'expenses'} saved to your diary.`, 'success');
      if (res.matchWarning) toast(res.matchWarning, 'default');
      navigate(draft.sourceTxn ? '/missed' : '/', { replace: true });
    } catch (err) {
      toast(errorMessage(err), 'error');
      setSaving(false);
    }
  };

  // ---------- Empty / loading states ----------
  if (!draft) {
    return (
      <div className="screen-frame">
        <header className="screen-top">
          <button type="button" className="icon-btn" onClick={() => navigate('/', { replace: true })} aria-label="Go home">
            <ArrowLeft size={21} />
          </button>
          <span className="screen-top-title">Check your entries</span>
          <span className="top-spacer" />
        </header>
        <div className="center-state">
          <span className="empty-bubble empty-bubble-peach" aria-hidden>
            <MessageCircle size={28} />
          </span>
          <h1>Nothing to check yet.</h1>
          <p>Say or type an expense first. We will show it here for you to confirm.</p>
          <button type="button" className="btn btn-primary btn-lg" onClick={() => navigate('/record', { replace: true })}>
            Add an expense
          </button>
        </div>
      </div>
    );
  }

  if (catsLoading && categories.length === 0) {
    return (
      <div className="screen-frame">
        <header className="screen-top">
          <button type="button" className="icon-btn" onClick={() => setDiscardOpen(true)} aria-label="Discard draft">
            <X size={21} />
          </button>
          <span className="screen-top-title">Check your entries</span>
          <span className="top-spacer" />
        </header>
        <div className="center-state">
          <LoaderCircle size={30} className="spin" aria-hidden />
          <h1>Getting your categories…</h1>
        </div>
        <Dialog
          open={discardOpen}
          title="Discard this draft?"
          onConfirm={discard}
          onCancel={() => setDiscardOpen(false)}
          confirmLabel="Discard"
          cancelLabel="Keep editing"
          danger
        >
          <p>Your unsaved entries will be removed. This cannot be undone.</p>
        </Dialog>
      </div>
    );
  }

  if (catsError && categories.length === 0) {
    return (
      <div className="screen-frame">
        <header className="screen-top">
          <button type="button" className="icon-btn" onClick={() => setDiscardOpen(true)} aria-label="Discard draft">
            <X size={21} />
          </button>
          <span className="screen-top-title">Check your entries</span>
          <span className="top-spacer" />
        </header>
        <div className="center-state">
          <CircleAlert size={30} aria-hidden />
          <h1>We could not load your categories.</h1>
          <p>{catsError}</p>
          <button type="button" className="btn btn-primary btn-lg" onClick={() => void loadCategories()}>
            <RefreshCw size={18} aria-hidden /> Try again
          </button>
        </div>
        <Dialog
          open={discardOpen}
          title="Discard this draft?"
          onConfirm={discard}
          onCancel={() => setDiscardOpen(false)}
          confirmLabel="Discard"
          cancelLabel="Keep editing"
          danger
        >
          <p>Your unsaved entries will be removed. This cannot be undone.</p>
        </Dialog>
      </div>
    );
  }

  // ---------- Follow-up question for a missing amount ----------
  if (flaggedEntry) {
    const question = draft.followUp || genericFollowUp(flaggedEntry.merchant);
    const previewAmount = parseAmountInput(followUpInput);
    return (
      <div className="screen-frame confirm-screen">
        <header className="screen-top">
          <button type="button" className="icon-btn" onClick={() => setDiscardOpen(true)} aria-label="Discard draft">
            <X size={21} />
          </button>
          <span className="screen-top-title">One quick question</span>
          <span className="top-spacer" />
        </header>
        <div className="followup-panel">
          <span className="followup-art" aria-hidden>
            <MessageCircle size={30} />
          </span>
          <span className="step-kicker">
            <span>PSST</span> Missing amount
          </span>
          <h1>{question}</h1>
          {draft.transcript && <p className="followup-said">You said: “{draft.transcript}”</p>}
          <p className="followup-hint">
            We never guess an amount. {flaggedEntry.merchant ? `Tell us what ${flaggedEntry.merchant} cost, ` : 'Tell us the amount, '}
            and we will add it to your check list.
          </p>

          <form
            className="followup-form"
            onSubmit={(e) => {
              e.preventDefault();
              answerFollowUp();
            }}
          >
            <label className="amount-field">
              <span className="field-label">Amount</span>
              <div className="amount-input-wrap followup-amount">
                <span className="rupee">₹</span>
                <input
                  autoFocus
                  inputMode="decimal"
                  value={followUpInput}
                  onChange={(e) => {
                    setFollowUpInput(sanitizeAmountInput(e.target.value));
                    setFollowUpError(null);
                  }}
                  placeholder="0"
                  aria-label="Missing amount in rupees"
                />
              </div>
            </label>
            {followUpError && (
              <p className="field-error" role="alert">
                {followUpError}
              </p>
            )}
            <button type="submit" className="btn btn-primary btn-xl btn-full">
              Continue{previewAmount !== null ? ` · ${formatINR(previewAmount)}` : ''}
            </button>
          </form>

          <div className="followup-links">
            <button type="button" className="text-link" onClick={removeFlagged}>
              {draft.entries.length > 1 ? 'Remove this item' : 'Remove and leave'}
            </button>
            <button type="button" className="text-link" onClick={() => setDiscardOpen(true)}>
              Discard draft
            </button>
          </div>
        </div>
        <Dialog
          open={discardOpen}
          title="Discard this draft?"
          onConfirm={discard}
          onCancel={() => setDiscardOpen(false)}
          confirmLabel="Discard"
          cancelLabel="Keep editing"
          danger
        >
          <p>Your unsaved entries will be removed. This cannot be undone.</p>
        </Dialog>
      </div>
    );
  }

  // ---------- Confirm entries ----------
  const entryCount = draft.entries.length;
  return (
    <div className="screen-frame confirm-screen">
      <header className="screen-top">
        <button type="button" className="icon-btn" onClick={() => setDiscardOpen(true)} aria-label="Discard draft">
          <X size={21} />
        </button>
        <span className="screen-top-title">Check your entries</span>
        <span className="top-spacer" />
      </header>

      <div className="confirm-content" ref={listTopRef}>
        <div className="confirm-intro">
          <span className="step-kicker">
            <span>{String(entryCount).padStart(2, '0')}</span> {entryCount === 1 ? 'Entry' : 'Entries'} to check
          </span>
          <h1>Does this look right?</h1>
          <p>Check each detail. Nothing is saved until you tap Save.</p>
        </div>

        {draft.transcript && (
          <div className="confirm-transcript">
            <MessageCircle size={20} aria-hidden />
            <div>
              <span>You said</span>
              <p>“{draft.transcript}”</p>
            </div>
          </div>
        )}

        {draft.notice && (
          <div className="notice-card">
            <Info size={18} aria-hidden />
            <span>{draft.notice}</span>
          </div>
        )}

        {draft.sourceTxn && (
          <div className="bank-context bank-context-pink">
            <Landmark size={17} aria-hidden />
            <span>
              Adding from bank debit <strong>{formatINR(draft.sourceTxn.amount)}</strong> · {draft.sourceTxn.description} ·{' '}
              {draft.sourceTxn.account_masked}
            </span>
          </div>
        )}

        <div className="confirm-list">
          {draft.entries.map((entry, index) => {
            const amountValue = parseAmountInput(entry.amount);
            const amountInvalid = amountValue === null;
            const merchantInvalid = !entry.merchant.trim();
            const hasError = showErrors && (amountInvalid || merchantInvalid);
            return (
              <article key={entry.clientId} className={`confirm-card ${hasError ? 'has-error' : ''}`}>
                <header className="confirm-card-head">
                  <span className="confirm-badge">
                    <Check size={15} strokeWidth={3} aria-hidden />
                    Entry {index + 1} of {entryCount}
                  </span>
                  <span className="conf-pill">{entry.isNew ? 'Added by you' : confidenceLabel(entry.confidence)}</span>
                  {entryCount > 1 && (
                    <button
                      type="button"
                      className="icon-btn icon-btn-small"
                      onClick={() => removeEntry(entry.clientId)}
                      aria-label={`Remove entry ${index + 1}`}
                    >
                      <Trash2 size={17} />
                    </button>
                  )}
                </header>

                <div className="confirm-card-body">
                  <label className="amount-field">
                    <span className="field-label">Amount</span>
                    <div className={`amount-input-wrap ${showErrors && amountInvalid ? 'has-error' : ''}`}>
                      <span className="rupee">₹</span>
                      <input
                        inputMode="decimal"
                        value={entry.amount}
                        onChange={(e) => updateEntry(entry.clientId, { amount: sanitizeAmountInput(e.target.value), isNew: entry.isNew })}
                        placeholder="0"
                        aria-label={`Amount for entry ${index + 1}`}
                      />
                    </div>
                  </label>
                  {showErrors && amountInvalid && <p className="field-error">Enter an amount greater than zero.</p>}

                  <label className="field">
                    <span className="field-label">Merchant or item</span>
                    <input
                      className={`input ${showErrors && merchantInvalid ? 'has-error' : ''}`}
                      type="text"
                      value={entry.merchant}
                      onChange={(e) => updateEntry(entry.clientId, { merchant: e.target.value })}
                      placeholder="e.g. Auto, Chai, Big Bazaar"
                      maxLength={80}
                    />
                  </label>
                  {showErrors && merchantInvalid && <p className="field-error">Add a short name for this expense.</p>}

                  <div className="field">
                    <span className="field-label">Category</span>
                    <div className="chip-row" role="group" aria-label={`Category for entry ${index + 1}`}>
                      {categories.map((cat) => {
                        const meta = resolveCategoryMeta(cat.name, categories);
                        const active = entry.category === cat.name;
                        return (
                          <button
                            key={cat.id}
                            type="button"
                            className={`cat-chip ${active ? 'is-active' : ''}`}
                            style={active ? { background: meta.color } : undefined}
                            aria-pressed={active}
                            onClick={() => updateEntry(entry.clientId, { category: cat.name })}
                          >
                            <span className="cat-chip-icon" style={{ background: active ? 'rgba(255,249,237,.7)' : meta.color }} aria-hidden>
                              <CategoryIcon icon={meta.icon} size={15} />
                            </span>
                            {cat.name}
                            {active && <Check size={14} strokeWidth={3} aria-hidden />}
                          </button>
                        );
                      })}
                    </div>
                  </div>

                  <div className="confirm-two-col">
                    <label className="field">
                      <span className="field-label">Date</span>
                      <input
                        className="input date-input"
                        type="date"
                        value={entry.date}
                        onChange={(e) => updateEntry(entry.clientId, { date: e.target.value || todayISTClient() })}
                      />
                    </label>
                    <div className="field">
                      <span className="field-label">Paid by</span>
                      <div className="pay-row" role="group" aria-label={`Payment method for entry ${index + 1}`}>
                        {PAYMENT_OPTIONS.map((opt) => {
                          const Icon = opt.icon;
                          const active = entry.payment_method === opt.value;
                          return (
                            <button
                              key={opt.value}
                              type="button"
                              className={`pay-btn ${active ? 'is-active' : ''}`}
                              aria-pressed={active}
                              onClick={() => updateEntry(entry.clientId, { payment_method: opt.value })}
                            >
                              <Icon size={17} aria-hidden />
                              {opt.label}
                            </button>
                          );
                        })}
                      </div>
                    </div>
                  </div>
                </div>
              </article>
            );
          })}
        </div>

        <button type="button" className="add-more-btn" onClick={addAnother}>
          <span className="add-more-icon" aria-hidden>
            <Plus size={19} />
          </span>
          <span>
            <strong>Add another expense</strong>
            <small>Forgot one? Add it before you save.</small>
          </span>
        </button>

        <div className="confirm-privacy">
          <Info size={15} aria-hidden /> Only confirmed entries go into your diary. You can edit or delete them later.
        </div>
      </div>

      <div className="save-dock">
        <div className="save-dock-row">
          <div>
            <span>{entryCount} {entryCount === 1 ? 'entry' : 'entries'}</span>
            <strong>{formatINR(totals.total)}</strong>
          </div>
          <button type="button" className="btn btn-primary btn-lg save-btn" onClick={() => void saveAll()} disabled={saving}>
            {saving ? <LoaderCircle size={19} className="spin" aria-hidden /> : <Check size={19} strokeWidth={2.8} aria-hidden />}
            {saving ? 'Saving…' : `Save ${entryCount === 1 ? 'entry' : `${entryCount} entries`}`}
          </button>
        </div>
      </div>

      <Dialog
        open={discardOpen}
        title="Discard this draft?"
        onConfirm={discard}
        onCancel={() => setDiscardOpen(false)}
        confirmLabel="Discard"
        cancelLabel="Keep editing"
        danger
      >
        <p>Your unsaved entries will be removed. This cannot be undone.</p>
      </Dialog>
    </div>
  );
}
