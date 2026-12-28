import { useCallback, useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  ArrowRight,
  ChevronLeft,
  ChevronRight,
  CircleAlert,
  Mic,
  RefreshCw,
  Target,
  TrendingUp,
} from 'lucide-react';
import { api, errorMessage } from '../api';
import { CategoryIcon } from '../components/CategoryIcon';
import type { Entry, InsightsCategory, InsightsData } from '../types';
import {
  currentMonthIST,
  formatDateShort,
  formatINR,
  formatINRShort,
  monthLabel,
  shiftMonth,
} from '../utils/format';

export default function Insights() {
  const navigate = useNavigate();
  const [month, setMonth] = useState<string>(() => currentMonthIST());
  const [data, setData] = useState<InsightsData | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async (targetMonth: string) => {
    setLoading(true);
    setError(null);
    try {
      const res = await api<InsightsData>(`/api/insights?month=${encodeURIComponent(targetMonth)}`);
      setData(res);
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load(month);
  }, [month, load]);

  const currentMonth = currentMonthIST();
  const canGoNext = month < currentMonth;

  return (
    <div className="page insights-page">
      <header className="page-head">
        <div>
          <p className="eyebrow">Patterns, not spreadsheets</p>
          <h1>Insights</h1>
        </div>
        <span className="head-ornament head-ornament-green" aria-hidden>
          <TrendingUp size={21} />
        </span>
      </header>

      <div className="month-switcher" aria-label="Choose month">
        <button
          type="button"
          className="icon-btn"
          onClick={() => setMonth((m) => shiftMonth(m, -1))}
          aria-label="Previous month"
        >
          <ChevronLeft size={21} />
        </button>
        <div className="month-switcher-label">
          <strong>{monthLabel(month)}</strong>
          <small>{month === currentMonth ? 'This month so far' : 'Full month'}</small>
        </div>
        <button
          type="button"
          className="icon-btn"
          onClick={() => setMonth((m) => shiftMonth(m, 1))}
          aria-label="Next month"
          disabled={!canGoNext}
        >
          <ChevronRight size={21} />
        </button>
      </div>

      {loading && !data ? (
        <div className="insights-skeleton" aria-label="Loading insights">
          <div className="skeleton skeleton-hero" />
          <div className="skeleton skeleton-card" />
          <div className="skeleton skeleton-row" />
        </div>
      ) : error && !data ? (
        <div className="error-card">
          <CircleAlert size={24} aria-hidden />
          <h2>We could not read your insights.</h2>
          <p>{error}</p>
          <button type="button" className="btn btn-primary" onClick={() => void load(month)}>
            <RefreshCw size={17} aria-hidden /> Try again
          </button>
        </div>
      ) : data ? (
        <div className={`insights-content ${loading ? 'is-refreshing' : ''}`}>
          {error && (
            <div className="inline-error" role="alert">
              <CircleAlert size={18} aria-hidden />
              <span>{error}</span>
            </div>
          )}

          <section className="insight-total-card" aria-label="Monthly total and budget">
            <div className="insight-total-top">
              <div>
                <p className="insight-label">Total spent in {monthLabel(data.month)}</p>
                <p className="insight-total">{formatINR(data.total)}</p>
              </div>
              <span className="insight-sticker" aria-hidden>
                <TrendingUp size={24} />
              </span>
            </div>
            <p className="insight-count">
              {data.count === 0
                ? 'No confirmed entries this month.'
                : `${data.count} confirmed ${data.count === 1 ? 'entry' : 'entries'} in your diary.`}
            </p>

            <MonthCompare data={data} />

            <div className="budget-block">
              {data.budget.isSet ? (
                <>
                  <div className="budget-head">
                    <span className="budget-title">
                      <Target size={16} aria-hidden /> Monthly budget {formatINR(data.budget.monthly)}
                    </span>
                    <strong className={data.budget.over ? 'over' : ''}>{Math.round(data.budget.progressPercent)}%</strong>
                  </div>
                  <div
                    className={`budget-track ${data.budget.over ? 'is-over' : ''}`}
                    role="progressbar"
                    aria-label="Budget used"
                    aria-valuemin={0}
                    aria-valuemax={100}
                    aria-valuenow={Math.min(100, Math.round(data.budget.progressPercent))}
                  >
                    <span style={{ width: `${Math.min(100, data.budget.progressPercent)}%` }} />
                  </div>
                  <div className="budget-foot">
                    {data.budget.over ? (
                      <span className="budget-over-text">
                        Over budget by {formatINR(Math.abs(data.budget.remaining))}
                      </span>
                    ) : (
                      <span>
                        <strong>{formatINR(data.budget.remaining)}</strong> left this month
                      </span>
                    )}
                    <button type="button" className="text-link small-link" onClick={() => navigate('/profile')}>
                      Change budget
                    </button>
                  </div>
                </>
              ) : (
                <div className="budget-empty">
                  <span className="budget-empty-icon" aria-hidden>
                    <Target size={19} />
                  </span>
                  <div>
                    <strong>No monthly budget yet.</strong>
                    <p>Set one and watch this bar fill up as you spend.</p>
                  </div>
                  <button type="button" className="btn btn-ink btn-sm" onClick={() => navigate('/profile')}>
                    Set budget
                  </button>
                </div>
              )}
            </div>
          </section>

          <section className="insight-card chart-card" aria-label="Spending by category">
            <div className="section-head">
              <h2>Where it went</h2>
              {data.byCategory.length > 0 && <span className="count-chip">{data.byCategory.length} categories</span>}
            </div>

            {data.byCategory.length === 0 ? (
              <div className="chart-empty">
                <span className="empty-bubble empty-bubble-peach" aria-hidden>
                  <Mic size={24} />
                </span>
                <h3>No spends to slice yet.</h3>
                <p>Add an expense in {monthLabel(data.month)} and your category chart will grow here.</p>
                <button type="button" className="btn btn-primary" onClick={() => navigate('/record')}>
                  <Mic size={18} aria-hidden /> Add an expense
                </button>
              </div>
            ) : (
              <div className="chart-layout">
                <DonutChart byCategory={data.byCategory} total={data.total} />
                <ul className="legend-list">
                  {data.byCategory.map((cat) => (
                    <li key={cat.category}>
                      <span className="legend-dot" style={{ background: cat.color }} aria-hidden>
                        <CategoryIcon icon={cat.icon} size={14} />
                      </span>
                      <span className="legend-name">
                        <strong>{cat.category}</strong>
                        <small>{cat.percent}% · {cat.count} {cat.count === 1 ? 'entry' : 'entries'}</small>
                      </span>
                      <span className="legend-amount">{formatINR(cat.total)}</span>
                    </li>
                  ))}
                </ul>
              </div>
            )}
          </section>

          {data.topSpends.length > 0 && (
            <section className="insight-card top-spends-card" aria-label="Top spends">
              <div className="section-head">
                <h2>Top spends</h2>
                <span className="count-chip count-chip-pink">Biggest first</span>
              </div>
              <ol className="top-spend-list">
                {data.topSpends.map((entry, index) => (
                  <TopSpendRow key={entry.id} entry={entry} rank={index + 1} color={colorFor(entry.category, data.byCategory)} icon={iconFor(entry.category, data.byCategory)} />
                ))}
              </ol>
            </section>
          )}

          <p className="insights-note">
            Insights count confirmed diary entries only. Ignored bank debits and credits are never included.
          </p>

          <button type="button" className="btn btn-cream btn-lg btn-full insights-cta" onClick={() => navigate('/diary')}>
            Browse the diary <ArrowRight size={18} aria-hidden />
          </button>
        </div>
      ) : null}
    </div>
  );
}

function colorFor(category: string, list: InsightsCategory[]): string {
  return list.find((c) => c.category === category)?.color || '#D9C7A6';
}

function iconFor(category: string, list: InsightsCategory[]): string {
  return list.find((c) => c.category === category)?.icon || 'shapes';
}

function MonthCompare({ data }: { data: InsightsData }) {
  const prev = data.previousMonthTotal;
  if (data.total === 0 && prev === 0) return null;
  let text: string;
  if (prev === 0) {
    text = 'No spends recorded last month.';
  } else {
    const diff = data.total - prev;
    const pct = Math.round((Math.abs(diff) / prev) * 100);
    if (pct === 0) {
      text = `About the same as last month (${formatINR(prev)}).`;
    } else {
      text = `${formatINR(Math.abs(diff))} ${diff > 0 ? 'more' : 'less'} than last month (${pct}%). Last month: ${formatINR(prev)}.`;
    }
  }
  return (
    <p className="insight-compare" role="note">
      {text}
    </p>
  );
}

function DonutChart({ byCategory, total }: { byCategory: InsightsCategory[]; total: number }) {
  const radius = 58;
  const circumference = 2 * Math.PI * radius;
  const sum = byCategory.reduce((s, c) => s + c.total, 0) || 1;
  let offset = 0;

  return (
    <div className="donut-wrap">
      <svg viewBox="0 0 160 160" className="donut-svg" role="img" aria-label="Spending by category chart">
        <circle cx="80" cy="80" r={radius} fill="none" stroke="#F1E5D2" strokeWidth="22" />
        {byCategory.map((cat) => {
          const length = (cat.total / sum) * circumference;
          const drawn = byCategory.length > 1 ? Math.max(1.5, length - 3) : length;
          const dashOffset = -offset;
          offset += length;
          return (
            <circle
              key={cat.category}
              cx="80"
              cy="80"
              r={radius}
              fill="none"
              stroke={cat.color}
              strokeWidth="22"
              strokeDasharray={`${drawn} ${circumference - drawn}`}
              strokeDashoffset={dashOffset}
              transform="rotate(-90 80 80)"
            />
          );
        })}
        <text x="80" y="73" textAnchor="middle" className="donut-label">
          Total
        </text>
        <text x="80" y="96" textAnchor="middle" className="donut-value">
          {formatINRShort(total)}
        </text>
      </svg>
    </div>
  );
}

function TopSpendRow({ entry, rank, color, icon }: { entry: Entry; rank: number; color: string; icon: string }) {
  return (
    <li className="top-spend-row">
      <span className={`top-rank ${rank === 1 ? 'is-first' : ''}`}>{rank}</span>
      <span className="cat-bubble cat-bubble-small" style={{ background: color }} aria-hidden>
        <CategoryIcon icon={icon} size={17} />
      </span>
      <span className="top-spend-main">
        <strong>{entry.merchant}</strong>
        <small>
          {entry.category} · {formatDateShort(entry.date)}
        </small>
      </span>
      <span className="top-spend-amount">{formatINR(entry.amount)}</span>
    </li>
  );
}
