import { useLocation, useNavigate, Outlet, Navigate } from '@tanstack/react-router';
import { useEffect, useMemo, useRef, useState, lazy, Suspense } from 'react';
import Sidebar from './components/Sidebar';
import UpdateCenter from './components/UpdateCenter';
import { AuthProvider, useAuth } from './context/AuthContext';
import Maintenance from './pages/Maintenance';
import api from './services/api';
import BombproofErrorBoundary from './components/ui/BombproofErrorBoundary';
import { AnalyticsProvider } from './context/AnalyticsProvider';
import { ThemeProvider, useTheme } from './context/ThemeContext';
import { Toaster, ToastBar, toast } from 'react-hot-toast';
import NotificationCenter from './components/NotificationCenter';
import AdminLoginApprovalPopup from './components/auth/AdminLoginApprovalPopup';
import ShortcutsModal from './components/ui/ShortcutsModal';
import { SylvaDropdown, SylvaIconButton } from './components/sylva';
import { useSylvaPageMotion } from './motion/sylvaMotion';
import AppLoadingOverlay from './components/AppLoadingOverlay';
import {
  Bot,
  Settings,
  Sun,
  Moon,
  User as UserIcon,
  Search,
  Plus,
  Menu,
  Radar,
  Users,
  Sparkles,
  Shield,
  Keyboard,
  LogOut,
  HeartPulse,
  Laptop,
} from 'lucide-react';

const CommandPalette = lazy(() => import('./components/CommandPalette'));
const AISidePanel = lazy(() => import('./components/ai/AISidePanel'));
const ProcessLoadModal = lazy(() => import('./components/telemetry/ProcessLoadModal'));

const PAGE_NAMES = {
  '/': 'Overview',
  '/campaigns': 'Campaigns',
  '/test-campaigns': 'Campaigns Sandbox',
  '/recruiters': 'Recruiters',
  '/candidates': 'Candidates',
  '/analytics': 'Analytics & Reports',
  '/search': 'Intelligence Search',
  '/directory': 'Directory',
  '/states': 'States Directory',
  '/companies': 'Companies Directory',
  '/profile': 'Profile',
  '/settings': 'Settings',
  '/admin': 'Admin Console',
  '/sentinel': 'Data Quality (SENTINEL)',
  '/mailintel': 'MailIntel',
  '/review-queue': 'Review Queue',
  '/admin/users': 'User Management',
  '/admin/visitor-analytics': 'Visitor Analytics',
  '/admin/devices': 'Trusted Devices',
  '/activity': 'Activity Logs',
  '/admin/jobs': 'Background Jobs',
  '/admin/audit-logs': 'Audit Logs',
  '/admin/health': 'System Health',
  '/admin/settings': 'Admin Settings',
  '/admin/intelligence-center': 'Database Intelligence',
  '/download-scout': 'Desktop Scout',
  '/extension': 'Extension Hub',
  '/extension-hub': 'Extension Hub',
  '/scout/contributors': 'Scout Contributors',
  '/admin/scout-contributors': 'Scout Contributors',
  '/admin/staging': 'Staging Pipeline',
  '/admin/teams-harvest': 'Teams Live Stream',
  '/admin/web-harvest': 'Web Harvesting',
  '/mcp': 'MCP Gateway',
};

function resolveActiveSpace(pathname, isAdmin) {
  if (
    isAdmin &&
    (pathname.startsWith('/admin') ||
      pathname === '/sentinel' ||
      pathname === '/review-queue' ||
      pathname === '/activity')
  ) {
    return { id: 'operations', label: 'Ops Console' };
  }
  if (
    pathname.startsWith('/campaigns') ||
    pathname.startsWith('/test-campaigns') ||
    pathname.startsWith('/mailintel')
  ) {
    return { id: 'outreach', label: 'Outreach Studio' };
  }
  return { id: 'recruiting', label: 'Recruiter Hub' };
}

function ThemeSwitcher() {
  const { theme, toggleTheme } = useTheme();
  return (
    <SylvaIconButton
      label={theme === 'dark' ? 'Switch to light mode' : 'Switch to dark mode'}
      icon={theme === 'dark' ? Sun : Moon}
      onClick={toggleTheme}
    />
  );
}

function WelcomeTransitionHost() {
  const [state, setState] = useState({ visible: false, progress: null, label: 'Welcome Back', statusText: 'Verifying credentials & preparing your workspace...' });

  useEffect(() => {
    let hideTimer;
    const onStart = (e) => {
      if (hideTimer) clearTimeout(hideTimer);
      const name = e?.detail?.name;
      setState({
        visible: true,
        progress: null,
        label: name ? `Welcome Back, ${name}` : 'Welcome Back',
        statusText: e?.detail?.statusText || 'Verifying credentials & preparing your workspace...',
      });
    };
    const onComplete = (e) => {
      const name = e?.detail?.name;
      setState({
        visible: true,
        progress: 100,
        label: name ? `Welcome Back, ${name}` : 'Welcome Back',
        statusText: 'Welcome to TalentOps — Loading your dashboard...',
      });
      if (hideTimer) clearTimeout(hideTimer);
      hideTimer = setTimeout(() => setState((prev) => ({ ...prev, visible: false })), 750);
    };
    const onCancel = () => {
      if (hideTimer) clearTimeout(hideTimer);
      setState((prev) => ({ ...prev, visible: false }));
    };

    window.addEventListener('talentops:welcome-transition', onStart);
    window.addEventListener('talentops:welcome-complete', onComplete);
    window.addEventListener('talentops:welcome-cancel', onCancel);
    return () => {
      window.removeEventListener('talentops:welcome-transition', onStart);
      window.removeEventListener('talentops:welcome-complete', onComplete);
      window.removeEventListener('talentops:welcome-cancel', onCancel);
      if (hideTimer) clearTimeout(hideTimer);
    };
  }, []);

  return (
    <AppLoadingOverlay
      isVisible={state.visible}
      progress={state.progress}
      welcomeLabel={state.label}
      statusText={state.statusText}
    />
  );
}

export default function AppShellWrapper() {
  return (
    <ThemeProvider>
      <AnalyticsProvider>
        <AuthProvider>
          <WelcomeTransitionHost />
          <AppShell />
        </AuthProvider>
      </AnalyticsProvider>
    </ThemeProvider>
  );
}

function AppShell() {
  const location = useLocation();
  const navigate = useNavigate();
  const isAuthPage = [
    '/login',
    '/register',
    '/forgot-password',
    '/reset-password',
    '/verify-email',
  ].includes(location.pathname);

  const { user, isAdmin, loading, logout } = useAuth();
  const { theme, toggleTheme } = useTheme();
  const pageWrapRef = useRef(null);

  const pageName = useMemo(() => {
    if (PAGE_NAMES[location.pathname]) return PAGE_NAMES[location.pathname];
    if (location.pathname.startsWith('/candidates/')) return 'Candidate Profile';
    if (location.pathname.startsWith('/recruiters/')) return 'Recruiter Profile';
    if (location.pathname.startsWith('/companies/')) return 'Company Profile';
    if (location.pathname.startsWith('/admin/')) return 'Administration';
    return 'Overview';
  }, [location.pathname]);

  const activeSpace = useMemo(
    () => resolveActiveSpace(location.pathname, isAdmin),
    [location.pathname, isAdmin]
  );

  const [sidebarCollapsed, setSidebarCollapsed] = useState(() => {
    try {
      return localStorage.getItem('talentops_sidebar_collapsed') === 'true';
    } catch {
      return false;
    }
  });
  const [mobileNavOpen, setMobileNavOpen] = useState(false);
  const [shortcutsOpen, setShortcutsOpen] = useState(false);

  const [aiPanelOpen, setAiPanelOpen] = useState(false);
  const [dbConnected, setDbConnected] = useState(true);
  const [dbRecordCount, setDbRecordCount] = useState('446k+');
  const [processModalOpen, setProcessModalOpen] = useState(false);

  // Persist sidebar collapsed state
  useEffect(() => {
    try {
      localStorage.setItem('talentops_sidebar_collapsed', String(sidebarCollapsed));
    } catch {
      // Ignore storage quota issues
    }
  }, [sidebarCollapsed]);

  // Global keyboard shortcut Cmd/Ctrl + B and custom shell events
  useEffect(() => {
    const onKeyDown = (e) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'b') {
        const tag = document.activeElement?.tagName;
        if (tag === 'INPUT' || tag === 'TEXTAREA' || document.activeElement?.isContentEditable) return;
        e.preventDefault();
        setSidebarCollapsed((prev) => !prev);
      }
    };
    const onToggleSidebar = () => setSidebarCollapsed((prev) => !prev);
    const onToggleCopilot = () => setAiPanelOpen((prev) => !prev);
    const onToggleShortcuts = () => setShortcutsOpen((prev) => !prev);

    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('talentops:toggle-sidebar', onToggleSidebar);
    window.addEventListener('talentops:open-copilot', onToggleCopilot);
    window.addEventListener('talentops:toggle-shortcuts', onToggleShortcuts);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('talentops:toggle-sidebar', onToggleSidebar);
      window.removeEventListener('talentops:open-copilot', onToggleCopilot);
      window.removeEventListener('talentops:toggle-shortcuts', onToggleShortcuts);
    };
  }, []);

  useEffect(() => {
    const controller = new AbortController();
    Promise.all([
      api.get('/version', { signal: controller.signal }).catch(() => null),
      api.get('/health', { signal: controller.signal }).catch(() => null),
    ]).then(([, healthRes]) => {
      if (
        healthRes?.data?.status === 'healthy' ||
        healthRes?.data?.components?.database?.status === 'healthy'
      ) {
        setDbConnected(true);
        const records = healthRes?.data?.components?.recruiter_store?.records;
        if (records) setDbRecordCount(`${Math.round(records / 1000)}k+`);
      }
    });
    return () => controller.abort();
  }, []);

  // Scroll to top & run subtle Sylva GSAP page entrance on route change
  useEffect(() => {
    window.scrollTo({ top: 0 });
    setMobileNavOpen(false);
  }, [location.pathname]);

  useSylvaPageMotion(pageWrapRef, [location.pathname]);

  const quickCreateItems = useMemo(() => {
    const items = [
      { header: 'Quick create & jump' },
      { id: 'qc-campaign', label: 'Outreach Campaign', icon: Radar, onClick: () => navigate({ to: '/campaigns' }) },
      { id: 'qc-recruiter', label: 'Recruiter Directory', icon: Users, onClick: () => navigate({ to: '/recruiters' }) },
      { id: 'qc-search', label: 'AI Talent Search', icon: Sparkles, onClick: () => navigate({ to: '/search' }) },
      { id: 'qc-scout', label: 'Desktop Scout', icon: Laptop, onClick: () => navigate({ to: '/download-scout' }) },
    ];
    if (isAdmin) {
      items.push({ divider: true });
      items.push({ id: 'qc-sentinel', label: 'SENTINEL Data Quality', icon: HeartPulse, onClick: () => navigate({ to: '/sentinel' }) });
    }
    return items;
  }, [isAdmin, navigate]);

  const profileMenuItems = useMemo(() => {
    const list = [
      { header: user?.email || 'Workspace account' },
      { id: 'pm-profile', label: 'My Profile', icon: UserIcon, onClick: () => navigate({ to: '/profile' }) },
      { id: 'pm-settings', label: 'System Settings', icon: Settings, onClick: () => navigate({ to: '/settings' }) },
      {
        id: 'pm-theme',
        label: theme === 'dark' ? 'Switch to Light Mode' : 'Switch to Dark Mode',
        icon: theme === 'dark' ? Sun : Moon,
        onClick: toggleTheme,
      },
      {
        id: 'pm-keys',
        label: 'Keyboard Shortcuts',
        icon: Keyboard,
        shortcut: '?',
        onClick: () => setShortcutsOpen(true),
      },
    ];
    if (isAdmin) {
      list.push({ divider: true });
      list.push({ id: 'pm-admin', label: 'Admin Console', icon: Shield, onClick: () => navigate({ to: '/admin' }) });
    }
    list.push({ divider: true });
    list.push({
      id: 'pm-logout',
      label: 'Sign Out',
      icon: LogOut,
      danger: true,
      onClick: () => logout(),
    });
    return list;
  }, [user, theme, toggleTheme, isAdmin, navigate, logout]);

  if (loading) {
    return (
      <div
        style={{
          position: 'relative',
          display: 'flex',
          flexDirection: 'column',
          height: '100dvh',
          width: '100vw',
          alignItems: 'center',
          justifyContent: 'center',
          background: 'var(--bg)',
          color: 'var(--text)',
        }}
      >
        <div className="sylva-backdrop">
          <div className="sylva-backdrop__mesh" />
        </div>
        <div style={{ position: 'relative', zIndex: 1, display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 14 }}>
          <div
            style={{
              width: 38,
              height: 38,
              border: '3px solid var(--line-2)',
              borderTopColor: 'var(--accent)',
              borderRadius: '50%',
              animation: 'spin 0.8s linear infinite',
            }}
          />
          <p style={{ fontSize: 13.5, color: 'var(--muted)', fontWeight: 600, margin: 0 }}>
            Preparing TalentOps workspace...
          </p>
        </div>
      </div>
    );
  }

  const isPublicDownloadPage = location.pathname === '/download-scout';

  if (!user && !isAuthPage && !isPublicDownloadPage) {
    const redirectUrl = window.location.pathname + window.location.search;
    return <Navigate to="/login" search={{ redirect: redirectUrl }} replace />;
  }

  if (user && isAuthPage) {
    return <Navigate to="/" replace />;
  }

  const isLockdown = import.meta.env.VITE_DEVELOPMENT_LOCKDOWN === 'true';
  if (isLockdown && user && !isAdmin && !isAuthPage && !isPublicDownloadPage) {
    return (
      <BombproofErrorBoundary>
        <div className="sylva-backdrop">
          <div className="sylva-backdrop__mesh" />
        </div>
        <div style={{ position: 'relative', zIndex: 1 }}>
          <Maintenance />
        </div>
      </BombproofErrorBoundary>
    );
  }

  if (isAuthPage) {
    return (
      <>
        <div className="sylva-backdrop">
          <div className="sylva-backdrop__mesh" />
        </div>
        <div style={{ position: 'relative', zIndex: 1 }}>
          <BombproofErrorBoundary componentName="Authentication Portal">
            <Outlet />
          </BombproofErrorBoundary>
        </div>
      </>
    );
  }

  if (!user && isPublicDownloadPage) {
    return (
      <div className="sylva-app" style={{ minHeight: '100dvh', flexDirection: 'column' }}>
        <div className="sylva-backdrop">
          <div className="sylva-backdrop__mesh" />
        </div>
        <header
          style={{
            position: 'sticky',
            top: 0,
            zIndex: 40,
            padding: '12px 18px',
            display: 'flex',
            justifyContent: 'space-between',
            alignItems: 'center',
            flexWrap: 'wrap',
            gap: 10,
            background: 'var(--glass)',
            borderBottom: '1px solid var(--rim)',
            backdropFilter: 'blur(20px)',
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: 10, minWidth: 0 }}>
            <span className="sylva-brand__tile">
              <img src="/talentops-logo.png" alt="TalentOps" style={{ width: 22, height: 22, borderRadius: 6 }} />
            </span>
            <div style={{ minWidth: 0 }}>
              <div className="sylva-brand__word">TalentOps</div>
              <div className="sylva-brand__tag" style={{ whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>Desktop Scout Official Setup</div>
            </div>
          </div>
          <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexShrink: 0, marginLeft: 'auto' }}>
            <ThemeSwitcher />
            <button
              type="button"
              className="sylva-btn sylva-btn--glass sylva-btn--sm"
              onClick={() => navigate({ to: '/login' })}
            >
              Sign In
            </button>
            <button
              type="button"
              className="sylva-btn sylva-btn--primary sylva-btn--sm"
              onClick={() => navigate({ to: '/register' })}
            >
              Create Account
            </button>
          </div>
        </header>
        <main style={{ flex: 1, position: 'relative', zIndex: 1, padding: '16px clamp(12px, 3vw, 24px) 48px', width: '100%', boxSizing: 'border-box' }}>
          <BombproofErrorBoundary componentName="TalentOps Scout Setup Portal">
            <Outlet />
          </BombproofErrorBoundary>
        </main>
      </div>
    );
  }

  return (
    <>
      <div className="sylva-backdrop" aria-hidden="true">
        <div className="sylva-backdrop__mesh" />
      </div>

      <Suspense fallback={null}>
        <CommandPalette />
        <AISidePanel
          isOpen={aiPanelOpen}
          onToggle={() => setAiPanelOpen(!aiPanelOpen)}
          currentContext={{ name: pageName, path: location.pathname, search: location.search }}
        />
        {processModalOpen && (
          <ProcessLoadModal
            isOpen={processModalOpen}
            onClose={() => setProcessModalOpen(false)}
            dbRecordCount={dbRecordCount}
          />
        )}
      </Suspense>

      <ShortcutsModal isOpen={shortcutsOpen} onClose={() => setShortcutsOpen(false)} />
      <AdminLoginApprovalPopup />
      <Toaster
        position="top-right"
        toastOptions={{
          style: {
            background: 'var(--float)',
            color: 'var(--text)',
            border: '1px solid var(--line-2)',
            boxShadow: 'var(--shadow-pop)',
            fontSize: '13.5px',
            borderRadius: '16px',
            padding: '10px 14px',
          },
        }}
      >
        {(t) => (
          <ToastBar toast={t}>
            {({ icon, message }) => (
              <div style={{ display: 'flex', alignItems: 'center', gap: 8, width: '100%' }}>
                {icon}
                <div style={{ flex: 1 }}>{message}</div>
                {t.type !== 'loading' && (
                  <button
                    type="button"
                    aria-label="Close notification"
                    onClick={() => toast.dismiss(t.id)}
                    style={{
                      background: 'transparent',
                      border: 'none',
                      color: 'var(--text-muted, #9ca3af)',
                      cursor: 'pointer',
                      fontSize: 16,
                      lineHeight: 1,
                      padding: '2px 4px',
                      marginLeft: 4,
                      borderRadius: 4,
                    }}
                    title="Dismiss"
                  >
                    &times;
                  </button>
                )}
              </div>
            )}
          </ToastBar>
        )}
      </Toaster>
      <UpdateCenter />

      <div className="sylva-app" data-sidebar={sidebarCollapsed ? 'collapsed' : 'expanded'}>
        <Sidebar
          collapsed={sidebarCollapsed}
          onToggleCollapse={() => setSidebarCollapsed((c) => !c)}
          mobileOpen={mobileNavOpen}
          onCloseMobile={() => setMobileNavOpen(false)}
          activeSpace={activeSpace.id}
        />

        <div className="sylva-main">
          <header className="sylva-topbar">
            <div className="sylva-topbar__left">
              <button
                type="button"
                className="sylva-mobile-menu"
                aria-label="Open navigation menu"
                onClick={() => setMobileNavOpen(true)}
              >
                <Menu size={18} />
              </button>

              {sidebarCollapsed && (
                <button
                  type="button"
                  className="sylva-stack-pill"
                  onClick={() => setSidebarCollapsed(false)}
                  title="Expand sidebar (⌘B)"
                >
                  <span className="sylva-stack-tiles" aria-hidden="true">
                    <span className="sylva-space-tile--sky">
                      <Sparkles size={12} />
                    </span>
                    <span className="sylva-space-tile--lime">
                      <Radar size={12} />
                    </span>
                    {isAdmin && (
                      <span className="sylva-space-tile--coral">
                        <Shield size={12} />
                      </span>
                    )}
                  </span>
                </button>
              )}

              <nav className="sylva-crumb" aria-label="Breadcrumb">
                <span className="sylva-crumb__space">{activeSpace.label}</span>
                <span className="sylva-crumb__sep">/</span>
                <span className="sylva-crumb__page">{pageName}</span>
              </nav>
            </div>

            <div className="sylva-topbar__right">
              <div id="header-actions" style={{ display: 'flex', alignItems: 'center', gap: 8 }} />

              <button
                type="button"
                className="sylva-search-trigger"
                aria-label="Open global search and command palette"
                onClick={() => window.dispatchEvent(new CustomEvent('talentops:open-command-palette'))}
              >
                <Search size={15} style={{ flexShrink: 0 }} />
                <span className="sylva-search-trigger__text">Search recruiters, companies…</span>
                <kbd className="sylva-kbd sylva-search-trigger__kbd">⌘K</kbd>
              </button>

              <SylvaDropdown
                items={quickCreateItems}
                trigger={
                  <button
                    type="button"
                    className="sylva-pill-btn sylva-pill-btn--accent"
                    aria-label="Quick actions"
                  >
                    <Plus size={15} strokeWidth={2.4} />
                    <span>Quick</span>
                  </button>
                }
              />

              <button
                type="button"
                className="sylva-pill-btn"
                onClick={() => setProcessModalOpen(true)}
                aria-label="System health and execution metrics"
                title="System health & engine metrics"
              >
                <span
                  aria-hidden="true"
                  style={{
                    width: 7,
                    height: 7,
                    borderRadius: '50%',
                    background: dbConnected ? 'var(--good)' : 'var(--bad)',
                    boxShadow: dbConnected ? '0 0 8px var(--good)' : '0 0 8px var(--bad)',
                  }}
                />
                <span>{dbRecordCount}</span>
              </button>

              <SylvaIconButton
                label="TalentOps Copilot"
                icon={Bot}
                active={aiPanelOpen}
                onClick={() => setAiPanelOpen(!aiPanelOpen)}
              />

              <NotificationCenter />
              <ThemeSwitcher />

              <SylvaDropdown
                items={profileMenuItems}
                trigger={
                  <button
                    type="button"
                    aria-label="Account menu"
                    className="sylva-circle-btn"
                    style={{ padding: 0, overflow: 'hidden' }}
                  >
                    {user?.avatar_url ? (
                      <img
                        src={user.avatar_url}
                        alt="Profile"
                        style={{ width: '100%', height: '100%', objectFit: 'cover' }}
                      />
                    ) : (
                      <UserIcon size={18} />
                    )}
                  </button>
                }
              />
            </div>
          </header>

          <div className="sylva-content">
            <main ref={pageWrapRef} key={location.pathname} className="sylva-page-body sylva-swap">
              <BombproofErrorBoundary componentName={pageName || 'Application Body'}>
                <Outlet />
              </BombproofErrorBoundary>
            </main>

            <footer className="sylva-footer">
              <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                <strong style={{ color: 'var(--text)' }}>TalentOps</strong>
                <span>·</span>
                <span>Recruiter intelligence workspace</span>
              </div>

              <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
                <span className={`sylva-badge ${dbConnected ? 'sylva-badge--lime' : 'sylva-badge--coral'}`} style={{ padding: '2px 9px' }}>
                  <span
                    aria-hidden="true"
                    style={{
                      width: 6,
                      height: 6,
                      borderRadius: '50%',
                      background: dbConnected ? 'var(--good)' : 'var(--bad)',
                    }}
                  />
                  {dbConnected ? 'Database Connected' : 'Database Reconnecting...'}
                </span>
                <span>© {new Date().getFullYear()} TalentOps</span>
              </div>
            </footer>
          </div>
        </div>
      </div>
    </>
  );
}
