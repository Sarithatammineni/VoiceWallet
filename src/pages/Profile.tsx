import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  Check,
  ChevronRight,
  CircleAlert,
  Download,
  Globe,
  LoaderCircle,
  LogOut,
  Pencil,
  Plus,
  ShieldCheck,
  Tags,
  Target,
  Trash2,
  X,
} from 'lucide-react';
import { api, errorMessage, notifyDataChanged } from '../api';
import { CategoryIcon } from '../components/CategoryIcon';
import { Dialog } from '../components/Dialog';
import { useAuth } from '../context/AuthContext';
import { useToast } from '../context/ToastContext';
import type { Category, Language, User } from '../types';
import { resolveCategoryMeta } from '../utils/categories';
import {
  formatINR,
  formatMonthYear,
  initials,
  parseAmountInput,
  sanitizeAmountInput,
  todayISTClient,
} from '../utils/format';

const LANGUAGE_OPTIONS: { code: Language; label: string }[] = [
  { code: 'en', label: 'English' },
  { code: 'te', label: 'తెలుగు' },
  { code: 'hi', label: 'हिंदी' },
];

export default function Profile() {
  const navigate = useNavigate();
  const { toast } = useToast();
  const { user: authUser, updateUser, logout } = useAuth();

  const [categories, setCategories] = useState<Category[]>([]);
  const [catsLoading, setCatsLoading] = useState(true);
  const [catsError, setCatsError] = useState<string | null>(null);
  const [languageBusy, setLanguageBusy] = useState<Language | null>(null);
  const [budgetInput, setBudgetInput] = useState('');
  const [budgetError, setBudgetError] = useState<string | null>(null);
  const [savingBudget, setSavingBudget] = useState(false);
  const [newCategoryName, setNewCategoryName] = useState('');
  const [categoryBusy, setCategoryBusy] = useState<string | null>(null);
  const [categoryError, setCategoryError] = useState<string | null>(null);
  const [editingCategoryId, setEditingCategoryId] = useState<number | null>(null);
  const [editName, setEditName] = useState('');
  const [deletingCategory, setDeletingCategory] = useState<Category | null>(null);
  const [exporting, setExporting] = useState(false);
  const [deleteOpen, setDeleteOpen] = useState(false);
  const [deletePassword, setDeletePassword] = useState('');
  const [deleteError, setDeleteError] = useState<string | null>(null);
  const [deleteBusy, setDeleteBusy] = useState(false);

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

  useEffect(() => {
    if (!authUser) return;
    setBudgetInput(authUser.monthly_budget > 0 ? String(authUser.monthly_budget) : '');
  }, [authUser]);

  if (!authUser) return null;
  const user: User = authUser;

  const changeLanguage = async (code: Language) => {
    if (languageBusy || code === user.language) return;
    setLanguageBusy(code);
    try {
      const res = await api<{ user: User }>('/api/profile', { method: 'PATCH', json: { language: code } });
      updateUser(res.user);
      const label = LANGUAGE_OPTIONS.find((l) => l.code === code)?.label || code;
      toast(`Follow-up questions will now use ${label}.`, 'success');
    } catch (err) {
      toast(errorMessage(err), 'error');
    } finally {
      setLanguageBusy(null);
    }
  };

  const saveBudget = async (e: FormEvent) => {
    e.preventDefault();
    if (savingBudget) return;
    const raw = budgetInput.trim();
    let value = 0;
    if (raw !== '' && raw !== '0') {
      const parsed = parseAmountInput(raw);
      if (parsed === null) {
        setBudgetError('Enter a budget like 8000, or 0 to clear it.');
        return;
      }
      value = parsed;
    }
    setBudgetError(null);
    setSavingBudget(true);
    try {
      const res = await api<{ user: User }>('/api/profile', { method: 'PATCH', json: { monthly_budget: value } });
      updateUser(res.user);
      setBudgetInput(value > 0 ? String(value) : '');
      toast(value > 0 ? 'Monthly budget saved.' : 'Monthly budget cleared.', 'success');
    } catch (err) {
      const message = errorMessage(err);
      setBudgetError(message);
      toast(message, 'error');
    } finally {
      setSavingBudget(false);
    }
  };

  const addCategory = async (e: FormEvent) => {
    e.preventDefault();
    const name = newCategoryName.trim();
    if (!name || categoryBusy) return;
    setCategoryError(null);
    setCategoryBusy('add');
    try {
      await api<{ category: Category }>('/api/categories', { json: { name } });
      setNewCategoryName('');
      await loadCategories();
      notifyDataChanged();
      toast(`“${name}” added to your categories.`, 'success');
    } catch (err) {
      setCategoryError(errorMessage(err));
    } finally {
      setCategoryBusy(null);
    }
  };

  const startRename = (cat: Category) => {
    setEditingCategoryId(cat.id);
    setEditName(cat.name);
    setCategoryError(null);
  };

  const saveRename = async (cat: Category) => {
    const name = editName.trim();
    if (!name || categoryBusy) {
      if (!name) setCategoryError('Enter a category name.');
      return;
    }
    if (name === cat.name) {
      setEditingCategoryId(null);
      return;
    }
    setCategoryError(null);
    setCategoryBusy(`edit-${cat.id}`);
    try {
      const res = await api<{ category: Category; movedEntries: number }>(`/api/categories/${cat.id}`, {
        method: 'PATCH',
        json: { name },
      });
      setEditingCategoryId(null);
      await loadCategories();
      notifyDataChanged();
      toast(
        res.movedEntries > 0
          ? `Renamed to “${name}”. ${res.movedEntries} ${res.movedEntries === 1 ? 'entry was' : 'entries were'} updated.`
          : `Renamed to “${name}”.`,
        'success'
      );
    } catch (err) {
      setCategoryError(errorMessage(err));
    } finally {
      setCategoryBusy(null);
    }
  };

  const confirmDeleteCategory = async () => {
    if (!deletingCategory || categoryBusy) return;
    setCategoryBusy(`delete-${deletingCategory.id}`);
    try {
      const res = await api<{ ok: boolean; movedTo: string; movedEntries: number }>(`/api/categories/${deletingCategory.id}`, {
        method: 'DELETE',
      });
      setDeletingCategory(null);
      if (editingCategoryId === deletingCategory.id) setEditingCategoryId(null);
      await loadCategories();
      notifyDataChanged();
      toast(
        res.movedEntries > 0
          ? `Category removed. ${res.movedEntries} ${res.movedEntries === 1 ? 'entry moved' : 'entries moved'} to ${res.movedTo}.`
          : 'Category removed.',
        'success'
      );
    } catch (err) {
      toast(errorMessage(err), 'error');
      setDeletingCategory(null);
    } finally {
      setCategoryBusy(null);
    }
  };

  const exportDiary = async () => {
    if (exporting) return;
    setExporting(true);
    try {
      const res = await fetch('/api/export.csv', { credentials: 'same-origin' });
      if (!res.ok) {
        if (res.status === 401) window.dispatchEvent(new CustomEvent('spendsay:unauthorized'));
        let message = 'The export could not be prepared. Try again.';
        try {
          const data = await res.json();
          if (data?.error?.message) message = data.error.message;
        } catch {
          // Keep the fallback message.
        }
        throw new Error(message);
      }
      const blob = await res.blob();
      const disposition = res.headers.get('Content-Disposition') || '';
      const match = disposition.match(/filename="([^"]+)"/);
      const filename = match?.[1] || `spendsay-diary-${todayISTClient()}.csv`;
      const url = URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = url;
      link.download = filename;
      document.body.appendChild(link);
      link.click();
      link.remove();
      window.setTimeout(() => URL.revokeObjectURL(url), 1500);
      toast('Diary exported as CSV.', 'success');
    } catch (err) {
      toast(errorMessage(err), 'error');
    } finally {
      setExporting(false);
    }
  };

  const handleLogout = async () => {
    await logout();
    toast('Logged out.');
    navigate('/welcome', { replace: true });
  };

  const confirmDeleteAccount = async () => {
    if (deleteBusy) return;
    if (!deletePassword) {
      setDeleteError('Enter your password to confirm.');
      return;
    }
    setDeleteError(null);
    setDeleteBusy(true);
    try {
      await api<{ ok: boolean }>('/api/profile', { method: 'DELETE', json: { password: deletePassword } });
      setDeleteOpen(false);
      setDeletePassword('');
      toast('Your account and all your data were deleted.', 'success');
      await logout();
    } catch (err) {
      setDeleteError(errorMessage(err));
      setDeleteBusy(false);
    }
  };

  return (
    <div className="page profile-page">
      <header className="page-head">
        <div>
          <p className="eyebrow">Your corner</p>
          <h1>Profile</h1>
        </div>
      </header>

      <section className="profile-card" aria-label="Account">
        <span className="profile-avatar" aria-hidden>
          {initials(user.name)}
        </span>
        <div className="profile-id">
          <h2>{user.name}</h2>
          <p>{user.email}</p>
          <span className="profile-since">Diary keeper since {formatMonthYear(user.created_at.slice(0, 10))}</span>
        </div>
      </section>

      <div className="profile-stack">
        <section className="settings-card">
          <div className="settings-head">
            <span className="settings-icon" style={{ background: '#FFD9C7' }} aria-hidden>
              <Globe size={20} />
            </span>
            <div>
              <h2>Speaking language</h2>
              <p>Used for quick follow-up questions when your voice note has a missing amount.</p>
            </div>
          </div>
          <div className="lang-seg" role="radiogroup" aria-label="Speaking language">
            {LANGUAGE_OPTIONS.map((l) => {
              const active = user.language === l.code;
              const busy = languageBusy === l.code;
              return (
                <button
                  key={l.code}
                  type="button"
                  role="radio"
                  aria-checked={active}
                  className={`lang-seg-btn ${active ? 'is-active' : ''}`}
                  disabled={Boolean(languageBusy)}
                  onClick={() => void changeLanguage(l.code)}
                >
                  {busy ? <LoaderCircle size={16} className="spin" aria-hidden /> : active ? <Check size={16} strokeWidth={3} aria-hidden /> : null}
                  {l.label}
                </button>
              );
            })}
          </div>
        </section>

        <section className="settings-card">
          <div className="settings-head">
            <span className="settings-icon" style={{ background: '#C5DD8B' }} aria-hidden>
              <Target size={20} />
            </span>
            <div>
              <h2>Monthly budget</h2>
              <p>See how much of it is left on Insights. Enter 0 or leave empty to clear it.</p>
            </div>
          </div>
          <form className="budget-form" onSubmit={saveBudget} noValidate>
            <div className={`amount-input-wrap budget-input ${budgetError ? 'has-error' : ''}`}>
              <span className="rupee">₹</span>
              <input
                inputMode="decimal"
                value={budgetInput}
                onChange={(e) => {
                  setBudgetInput(sanitizeAmountInput(e.target.value));
                  setBudgetError(null);
                }}
                placeholder="e.g. 8000"
                aria-label="Monthly budget in rupees"
              />
            </div>
            <button type="submit" className="btn btn-ink btn-lg" disabled={savingBudget}>
              {savingBudget ? <LoaderCircle size={18} className="spin" aria-hidden /> : <Check size={18} aria-hidden />}
              {savingBudget ? 'Saving…' : 'Save'}
            </button>
          </form>
          {budgetError && (
            <p className="field-error" role="alert">
              {budgetError}
            </p>
          )}
          {user.monthly_budget > 0 && !budgetError && (
            <p className="budget-current">
              Current budget: <strong>{formatINR(user.monthly_budget)}</strong> a month.
            </p>
          )}
        </section>

        <section className="settings-card">
          <div className="settings-head">
            <span className="settings-icon" style={{ background: '#E7A6D9' }} aria-hidden>
              <Tags size={20} />
            </span>
            <div>
              <h2>Categories</h2>
              <p>Rename or remove them. Entries in a removed category move to Other, so nothing gets lost.</p>
            </div>
          </div>

          {catsLoading && categories.length === 0 ? (
            <div className="inline-loading">
              <LoaderCircle size={19} className="spin" aria-hidden /> Loading categories…
            </div>
          ) : catsError && categories.length === 0 ? (
            <div className="inline-error" role="alert">
              <CircleAlert size={18} aria-hidden />
              <span>{catsError}</span>
              <button type="button" className="text-link small-link" onClick={() => void loadCategories()}>
                Retry
              </button>
            </div>
          ) : (
            <div className="category-manage-list">
              {categories.map((cat) => {
                const meta = resolveCategoryMeta(cat.name, categories);
                const usage = cat.usage_count ?? 0;
                const isEditing = editingCategoryId === cat.id;
                const editBusy = categoryBusy === `edit-${cat.id}`;
                if (isEditing) {
                  return (
                    <form
                      key={cat.id}
                      className="category-edit-row"
                      onSubmit={(e) => {
                        e.preventDefault();
                        void saveRename(cat);
                      }}
                    >
                      <span className="cat-bubble cat-bubble-small" style={{ background: meta.color }} aria-hidden>
                        <CategoryIcon icon={meta.icon} size={17} />
                      </span>
                      <input
                        className="input"
                        value={editName}
                        onChange={(e) => {
                          setEditName(e.target.value);
                          setCategoryError(null);
                        }}
                        maxLength={24}
                        autoFocus
                        aria-label={`New name for ${cat.name}`}
                      />
                      <button type="submit" className="icon-btn icon-btn-small icon-btn-ink" disabled={Boolean(categoryBusy)} aria-label="Save category name">
                        {editBusy ? <LoaderCircle size={17} className="spin" /> : <Check size={18} />}
                      </button>
                      <button
                        type="button"
                        className="icon-btn icon-btn-small"
                        onClick={() => {
                          setEditingCategoryId(null);
                          setCategoryError(null);
                        }}
                        disabled={Boolean(categoryBusy)}
                        aria-label="Cancel rename"
                      >
                        <X size={18} />
                      </button>
                    </form>
                  );
                }
                return (
                  <div key={cat.id} className="category-manage-row">
                    <span className="cat-bubble cat-bubble-small" style={{ background: meta.color }} aria-hidden>
                      <CategoryIcon icon={meta.icon} size={17} />
                    </span>
                    <div className="cat-manage-info">
                      <strong>{cat.name}</strong>
                      <small>
                        {usage} {usage === 1 ? 'entry' : 'entries'}
                      </small>
                    </div>
                    <button
                      type="button"
                      className="icon-btn icon-btn-small"
                      onClick={() => startRename(cat)}
                      aria-label={`Rename ${cat.name}`}
                      disabled={Boolean(categoryBusy)}
                    >
                      <Pencil size={17} />
                    </button>
                    <button
                      type="button"
                      className="icon-btn icon-btn-small icon-btn-danger"
                      onClick={() => setDeletingCategory(cat)}
                      aria-label={`Delete ${cat.name}`}
                      disabled={Boolean(categoryBusy) || categories.length <= 1}
                    >
                      <Trash2 size={17} />
                    </button>
                  </div>
                );
              })}
            </div>
          )}

          {categoryError && (
            <p className="field-error" role="alert">
              {categoryError}
            </p>
          )}

          <form className="add-category-form" onSubmit={addCategory}>
            <input
              className="input"
              type="text"
              value={newCategoryName}
              onChange={(e) => {
                setNewCategoryName(e.target.value);
                setCategoryError(null);
              }}
              placeholder="Add a category, e.g. Pets"
              maxLength={24}
              aria-label="New category name"
            />
            <button type="submit" className="btn btn-primary btn-md" disabled={categoryBusy === 'add' || !newCategoryName.trim()}>
              {categoryBusy === 'add' ? <LoaderCircle size={17} className="spin" aria-hidden /> : <Plus size={18} aria-hidden />}
              Add
            </button>
          </form>
        </section>

        <section className="settings-card">
          <div className="settings-head">
            <span className="settings-icon" style={{ background: '#D8CCF0' }} aria-hidden>
              <Download size={20} />
            </span>
            <div>
              <h2>Your data</h2>
              <p>Take a copy any time, or close your account for good.</p>
            </div>
          </div>
          <div className="data-actions">
            <button type="button" className="setting-action" onClick={() => void exportDiary()} disabled={exporting}>
              <span className="action-icon" aria-hidden>
                {exporting ? <LoaderCircle size={19} className="spin" /> : <Download size={19} />}
              </span>
              <span className="setting-action-text">
                <strong>Export diary</strong>
                <small>Download a CSV of every confirmed entry</small>
              </span>
              <ChevronRight size={19} aria-hidden />
            </button>
            <button type="button" className="setting-action" onClick={() => void handleLogout()}>
              <span className="action-icon" aria-hidden>
                <LogOut size={19} />
              </span>
              <span className="setting-action-text">
                <strong>Log out</strong>
                <small>Your diary stays safe for your next login</small>
              </span>
              <ChevronRight size={19} aria-hidden />
            </button>
            <button
              type="button"
              className="setting-action setting-action-danger"
              onClick={() => {
                setDeleteOpen(true);
                setDeletePassword('');
                setDeleteError(null);
              }}
            >
              <span className="action-icon" aria-hidden>
                <Trash2 size={19} />
              </span>
              <span className="setting-action-text">
                <strong>Delete account &amp; data</strong>
                <small>Removes entries, bank records, categories and login</small>
              </span>
              <ChevronRight size={19} aria-hidden />
            </button>
          </div>
        </section>
      </div>

      <p className="profile-privacy">
        <ShieldCheck size={17} aria-hidden />
        <span>
          Your data is separate from every other user. Voice clips are never stored, account numbers are masked, and deletion is
          immediate and permanent.
        </span>
      </p>

      <Dialog
        open={deletingCategory !== null}
        title={deletingCategory ? `Delete “${deletingCategory.name}”?` : 'Delete category?'}
        confirmLabel="Delete category"
        cancelLabel="Keep it"
        danger
        loading={Boolean(deletingCategory && categoryBusy === `delete-${deletingCategory.id}`)}
        onConfirm={() => void confirmDeleteCategory()}
        onCancel={() => {
          if (!categoryBusy) setDeletingCategory(null);
        }}
      >
        {deletingCategory && (
          <p>
            {(deletingCategory.usage_count ?? 0) > 0
              ? `${deletingCategory.usage_count} ${deletingCategory.usage_count === 1 ? 'entry uses' : 'entries use'} this category. ${deletingCategory.usage_count === 1 ? 'It' : 'They'} will move to your Other category (or the next category on your list).`
              : 'No entries use this category yet.'}{' '}
            This cannot be undone.
          </p>
        )}
      </Dialog>

      <Dialog
        open={deleteOpen}
        title="Delete your account and all data?"
        confirmLabel={deleteBusy ? 'Deleting…' : 'Delete everything'}
        cancelLabel="Keep my account"
        danger
        loading={deleteBusy}
        confirmDisabled={!deletePassword}
        onConfirm={() => void confirmDeleteAccount()}
        onCancel={() => {
          if (!deleteBusy) {
            setDeleteOpen(false);
            setDeletePassword('');
            setDeleteError(null);
          }
        }}
      >
        <p>
          This permanently removes your profile, diary entries, categories, budgets and all uploaded bank records. It cannot be undone.
        </p>
        <p className="dialog-hint">Want a copy first? Cancel and choose “Export diary”.</p>
        <label className="field">
          <span className="field-label">Confirm with your password</span>
          <input
            className="input"
            type="password"
            autoComplete="current-password"
            value={deletePassword}
            onChange={(e) => {
              setDeletePassword(e.target.value);
              setDeleteError(null);
            }}
            placeholder="Your password"
            disabled={deleteBusy}
          />
        </label>
        {deleteError && (
          <p className="field-error" role="alert">
            {deleteError}
          </p>
        )}
      </Dialog>
    </div>
  );
}
