import { useCallback, useEffect, useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { ArrowRight, CalendarDays, Check, Coffee, RefreshCw } from 'lucide-react';
import { api, errorMessage } from '../api';
import { HeroDoodle } from '../components/Art';
import { EntryRow } from '../components/EntryRow';
import { MicButton } from '../components/MicButton';
import { useAuth } from '../context/AuthContext';
import type { Category, Summary } from '../types';
import { firstName, formatDateLong, formatINR, greetingIST } from '../utils/format';

export default function Home() {
  const navigate = useNavigate();
  const { user } = useAuth();
  const [summary, setSummary] = useState<Summary | null>(null);
  const [categories, setCategories] = useState<Category[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const greeting = useMemo(() => greetingIST(), []);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [summaryRes, catsRes] = await Promise.all([
        api<Summary>('/api/summary'),
        api<{ categories: Category[] }>('/api/categories'),
      ]);
      setSummary(summaryRes);
      setCategories(catsRes.categories);
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const missedTotal = summary?.missedCounts.total || 0;

  return (
    <div className="page home-page">
      <header className="home-head">
        <div>
          <p className="eyebrow">
            {greeting}, {firstName(user?.name || 'there')}
          </p>
          <h1>Money, noted.</h1>
        </div>
        <button type="button" className="avatar-btn" onClick={() => navigate('/profile')} aria-label="Open profile">
          {(user?.name || 'S').trim().charAt(0).toUpperCase()}
          <span className="avatar-dot" aria-hidden />
        </button>
      </header>

      {loading && !summary ? (
        <div className="home-skeleton" aria-label="Loading home">
          <div className="skeleton skeleton-hero" />
          <div className="skeleton skeleton-alert" />
          <div className="skeleton skeleton-mic" />
          <div className="skeleton skeleton-row" />
          <div className="skeleton skeleton-row" />
        </div>
      ) : error && !summary ? (
        <div className="error-card">
          <h2>We could not open your diary.</h2>
          <p>{error}</p>
          <button type="button" className="btn btn-primary" onClick={() => void load()}>
            <RefreshCw size={17} aria-hidden /> Try again
          </button>
        </div>
      ) : summary ? (
        <>
          <section className="hero-card" aria-label="Today's spending">
            <div className="hero-top">
              <span className="hero-date">
                <CalendarDays size={15} aria-hidden /> {formatDateLong(summary.today)}
              </span>
              <HeroDoodle />
            </div>
            <p className="hero-label">Spent today</p>
            <p className="hero-amount">{formatINR(summary.todayTotal)}</p>
            <div className="hero-bottom">
              <span className="hero-chip">
                <Check size={14} strokeWidth={3} aria-hidden />
                {summary.todayCount === 0
                  ? 'Nothing yet'
                  : `${summary.todayCount} ${summary.todayCount === 1 ? 'entry' : 'entries'}`}
              </span>
              <span className="hero-month">This month {formatINR(summary.monthTotal)}</span>
            </div>
          </section>

          {missedTotal > 0 && (
            <button type="button" className="missed-alert" onClick={() => navigate('/missed')}>
              <span className="missed-alert-icon" aria-hidden>
                <span className="bank-card-shape" />
                <span className="bank-card-line" />
              </span>
              <span className="missed-alert-text">
                <strong>
                  {missedTotal} bank {missedTotal === 1 ? 'debit needs' : 'debits need'} a home
                </strong>
                <small>
                  {summary.missedCounts.uncertain > 0
                    ? `${summary.missedCounts.uncertain} may match your diary. Take a look.`
                    : 'Tap to review your missed expenses'}
                </small>
              </span>
              <ArrowRight size={20} aria-hidden />
            </button>
          )}

          <section className="mic-zone" aria-label="Add an expense by voice">
            <div className="mic-blob-wrap">
              <span className="mic-orbit mic-orbit-one" aria-hidden />
              <span className="mic-orbit mic-orbit-two" aria-hidden />
              <span className="mic-spark spark-one" aria-hidden />
              <span className="mic-spark spark-two" aria-hidden />
              <MicButton onClick={() => navigate('/record')} />
            </div>
            <div className="mic-copy">
              <h2>Tap and tell</h2>
              <p>Try “120 on auto and 80 on chai”</p>
            </div>
          </section>

          <section className="section recent-section">
            <div className="section-head">
              <h2>Recent entries</h2>
              {summary.recentEntries.length > 0 && (
                <button type="button" className="text-link" onClick={() => navigate('/diary')}>
                  See all <ArrowRight size={16} aria-hidden />
                </button>
              )}
            </div>
            {summary.recentEntries.length === 0 ? (
              <div className="empty-card-small">
                <span className="empty-bubble empty-bubble-peach" aria-hidden>
                  <Coffee size={24} />
                </span>
                <div>
                  <strong>No entries yet</strong>
                  <p>Your first spend will land here, all confirmed by you.</p>
                </div>
              </div>
            ) : (
              <div className="entry-list">
                {summary.recentEntries.map((entry) => (
                  <EntryRow key={entry.id} entry={entry} categories={categories} />
                ))}
              </div>
            )}
          </section>
        </>
      ) : null}
    </div>
  );
}
