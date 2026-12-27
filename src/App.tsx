import { Navigate, Outlet, Route, Routes } from 'react-router-dom';
import { LoaderCircle } from 'lucide-react';
import { AppShell } from './components/AppShell';
import { BrandMark } from './components/Brand';
import { useAuth } from './context/AuthContext';
import Confirm from './pages/Confirm';
import Diary from './pages/Diary';
import Home from './pages/Home';
import Insights from './pages/Insights';
import Missed from './pages/Missed';
import Onboarding from './pages/Onboarding';
import Profile from './pages/Profile';
import Record from './pages/Record';
import Upload from './pages/Upload';

function Splash() {
  return (
    <div className="app-frame splash-frame">
      <BrandMark />
      <LoaderCircle size={24} className="spin splash-spinner" aria-label="Loading" />
    </div>
  );
}

function RequireAuth() {
  const { user, loading } = useAuth();
  if (loading) return <Splash />;
  if (!user) return <Navigate to="/welcome" replace />;
  return <Outlet />;
}

function WelcomeGate() {
  const { user, loading } = useAuth();
  if (loading) return <Splash />;
  if (user) return <Navigate to="/" replace />;
  return <Onboarding />;
}

/** Keeps full-screen pages (record, confirm, upload) inside the 430px app column. */
function FrameOutlet() {
  return (
    <div className="app-frame">
      <Outlet />
    </div>
  );
}

export default function App() {
  return (
    <Routes>
      <Route path="/welcome" element={<WelcomeGate />} />
      <Route element={<RequireAuth />}>
        <Route element={<AppShell />}>
          <Route index element={<Home />} />
          <Route path="diary" element={<Diary />} />
          <Route path="missed" element={<Missed />} />
          <Route path="insights" element={<Insights />} />
          <Route path="profile" element={<Profile />} />
        </Route>
        <Route element={<FrameOutlet />}>
          <Route path="record" element={<Record />} />
          <Route path="confirm" element={<Confirm />} />
          <Route path="upload" element={<Upload />} />
        </Route>
      </Route>
      <Route path="*" element={<Navigate to="/" replace />} />
    </Routes>
  );
}
