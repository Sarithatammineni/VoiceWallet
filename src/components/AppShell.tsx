import { useEffect, useState } from 'react';
import { Outlet, useLocation } from 'react-router-dom';
import { api } from '../api';
import { BottomNav } from './BottomNav';

export function AppShell() {
  const location = useLocation();
  const [missedCount, setMissedCount] = useState(0);
  const [tick, setTick] = useState(0);

  useEffect(() => {
    const onData = () => setTick((t) => t + 1);
    window.addEventListener('spendsay:data', onData);
    return () => window.removeEventListener('spendsay:data', onData);
  }, []);

  useEffect(() => {
    let alive = true;
    api<{ counts: { total: number } }>('/api/transactions/missed')
      .then((data) => {
        if (alive) setMissedCount(data.counts.total);
      })
      .catch(() => {
        // The badge is optional; pages show their own errors.
      });
    return () => {
      alive = false;
    };
  }, [location.pathname, tick]);

  return (
    <div className="app-frame">
      <main className="app-main">
        <Outlet />
      </main>
      <BottomNav missedCount={missedCount} />
    </div>
  );
}
