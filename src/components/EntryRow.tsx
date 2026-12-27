import type { Category, Entry } from '../types';
import { resolveCategoryMeta } from '../utils/categories';
import { formatINR, paymentLabel, relativeDayLabelShort } from '../utils/format';
import { CategoryIcon } from './CategoryIcon';

interface EntryRowProps {
  entry: Entry;
  categories?: Category[];
  showDate?: boolean;
  showConfirmed?: boolean;
}

export function EntryRow({ entry, categories, showDate = true, showConfirmed = true }: EntryRowProps) {
  const meta = resolveCategoryMeta(entry.category, categories);
  return (
    <article className="entry-row">
      <span className="cat-bubble" style={{ background: meta.color }} aria-hidden>
        <CategoryIcon icon={meta.icon} size={19} />
      </span>
      <div className="entry-main">
        <p className="entry-merchant">{entry.merchant}</p>
        <p className="entry-meta">
          {entry.category} · {paymentLabel(entry.payment_method)}
          {showDate ? ` · ${relativeDayLabelShort(entry.date)}` : ''}
        </p>
      </div>
      <div className="entry-right">
        <span className="entry-amount">{formatINR(entry.amount)}</span>
        {showConfirmed && (
          <span className="entry-confirmed">
            <span className="confirmed-dot" aria-hidden /> Confirmed
          </span>
        )}
      </div>
    </article>
  );
}
