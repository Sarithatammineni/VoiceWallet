import { NavLink } from 'react-router-dom';
import { Home, NotebookText, Receipt, ChartPie, UserRound, type LucideIcon } from 'lucide-react';

const ITEMS: { to: string; label: string; icon: LucideIcon; end?: boolean; badge?: boolean }[] = [
  { to: '/', label: 'Home', icon: Home, end: true },
  { to: '/diary', label: 'Diary', icon: NotebookText },
  { to: '/missed', label: 'Missed', icon: Receipt, badge: true },
  { to: '/insights', label: 'Insights', icon: ChartPie },
  { to: '/profile', label: 'Profile', icon: UserRound },
];

export function BottomNav({ missedCount = 0 }: { missedCount?: number }) {
  return (
    <nav className="bottom-nav" aria-label="Main navigation">
      {ITEMS.map((item) => {
        const Icon = item.icon;
        return (
          <NavLink
            key={item.to}
            to={item.to}
            end={item.end}
            className={({ isActive }) => `nav-item ${isActive ? 'is-active' : ''}`}
          >
            <span className="nav-icon-wrap">
              <Icon size={22} strokeWidth={2.1} aria-hidden />
              {item.badge && missedCount > 0 && (
                <span className="nav-badge" aria-label={`${missedCount} missed expenses`}>
                  {missedCount > 99 ? '99+' : missedCount}
                </span>
              )}
            </span>
            <span className="nav-label">{item.label}</span>
          </NavLink>
        );
      })}
    </nav>
  );
}
