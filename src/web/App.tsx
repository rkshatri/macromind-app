import { lazy, Suspense, useEffect } from 'react';
import { BrowserRouter, Navigate, NavLink, Outlet, Route, Routes, useLocation } from 'react-router-dom';
import { FeedbackProvider, useFeedback } from './components/FeedbackSheet';
import { Icon, type IconName } from './components/Icon';
import { Logo } from './components/Logo';
import { PageSkeleton } from './components/Skeleton';
import { friendlyError } from './api';
import { MeProvider, useMe } from './hooks/useMe';
import { ToastProvider } from './hooks/useToast';
import { Landing } from './pages/Landing';
import { Privacy } from './pages/Privacy';

const Onboarding = lazy(() => import('./pages/Onboarding'));
const Today = lazy(() => import('./pages/Today'));
const Foods = lazy(() => import('./pages/Foods'));
const ProgressPage = lazy(() => import('./pages/Progress'));
const Settings = lazy(() => import('./pages/Settings'));

const NAV: { to: string; label: string; icon: IconName }[] = [
  { to: '/today', label: 'Today', icon: 'today' },
  { to: '/foods', label: 'Foods', icon: 'foods' },
  { to: '/progress', label: 'Progress', icon: 'progress' },
  { to: '/settings', label: 'Settings', icon: 'settings' },
];

function ScrollToTop() {
  const { pathname } = useLocation();
  useEffect(() => {
    window.scrollTo(0, 0);
  }, [pathname]);
  return null;
}

export function SessionError() {
  const { error, restart } = useMe();
  return (
    <main className="center-screen" id="main">
      <div className="card stack empty-state">
        <Logo />
        <h1 className="h2">We couldn’t start your session</h1>
        <p className="muted">{friendlyError(error)}</p>
        <button type="button" className="btn btn-primary" onClick={() => void restart()}>
          Try again
        </button>
      </div>
    </main>
  );
}

/** Routes inside the app require a session and a finished onboarding. */
function RequireOnboarded() {
  const { me, status } = useMe();
  if (status === 'error') return <SessionError />;
  if (status === 'loading' || !me) return <ShellFrame><PageSkeleton /></ShellFrame>;
  if (!me.onboarded) return <Navigate to="/start" replace />;
  return (
    <ShellFrame>
      <Suspense fallback={<PageSkeleton />}>
        <Outlet />
      </Suspense>
    </ShellFrame>
  );
}

function RequireSession() {
  const { me, status } = useMe();
  if (status === 'error') return <SessionError />;
  if (status === 'loading' || !me)
    return (
      <main className="wizard" id="main">
        <PageSkeleton />
      </main>
    );
  return (
    <Suspense fallback={<PageSkeleton />}>
      <Outlet />
    </Suspense>
  );
}

function ShellFrame({ children }: { children: React.ReactNode }) {
  const feedback = useFeedback();
  return (
    <div className="shell">
      <a href="#main" className="skip-link">
        Skip to content
      </a>
      <aside className="sidebar" aria-label="Main">
        <NavLink to="/today" className="sidebar-logo" aria-label="MacroMind home">
          <Logo />
        </NavLink>
        <nav className="sidebar-nav">
          {NAV.map((n) => (
            <NavLink key={n.to} to={n.to} className="side-link">
              <Icon name={n.icon} />
              <span>{n.label}</span>
            </NavLink>
          ))}
        </nav>
        <button type="button" className="side-link side-feedback" onClick={feedback.open}>
          <Icon name="message" />
          <span>Send feedback</span>
        </button>
      </aside>
      <main className="main" id="main" tabIndex={-1}>
        {children}
      </main>
      <nav className="tabbar" aria-label="Main">
        {NAV.map((n) => (
          <NavLink key={n.to} to={n.to} className="tab">
            <Icon name={n.icon} size={22} />
            <span>{n.label}</span>
          </NavLink>
        ))}
      </nav>
    </div>
  );
}

function Home() {
  const { me, status } = useMe();
  if (status === 'ready' && me?.onboarded) return <Navigate to="/today" replace />;
  return <Landing />;
}

function NotFound() {
  return (
    <main className="center-screen" id="main">
      <div className="card stack empty-state">
        <h1 className="h2">This page wandered off</h1>
        <p className="muted">The link may be old, or mistyped.</p>
        <NavLink to="/" className="btn btn-primary">
          Go home
        </NavLink>
      </div>
    </main>
  );
}

export function App() {
  return (
    <BrowserRouter>
      <ScrollToTop />
      <ToastProvider>
        <MeProvider>
          <FeedbackProvider>
            <Routes>
              <Route path="/" element={<Home />} />
              <Route path="/privacy" element={<Privacy />} />
              <Route element={<RequireSession />}>
                <Route path="/start" element={<Onboarding />} />
              </Route>
              <Route element={<RequireOnboarded />}>
                <Route path="/today" element={<Today />} />
                <Route path="/foods" element={<Foods />} />
                <Route path="/progress" element={<ProgressPage />} />
                <Route path="/settings" element={<Settings />} />
              </Route>
              <Route path="*" element={<NotFound />} />
            </Routes>
          </FeedbackProvider>
        </MeProvider>
      </ToastProvider>
    </BrowserRouter>
  );
}
