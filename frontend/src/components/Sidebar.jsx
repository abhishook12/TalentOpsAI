import { useState, useEffect, useMemo } from 'react';
import { Link as NavLink, useLocation, useNavigate } from '@tanstack/react-router';
import api, { clearStoredToken } from '../services/api';
import {
  LayoutDashboard,
  Activity,
  Users,
  Map,
  BarChart2,
  Search,
  Eye,
  Radar,
  LogOut,
  ShieldCheck,
  Settings,
  UserCircle,
  HeartPulse,
  UserCog,
  Server,
  Shield,
  Mail,
  Layers,
  Laptop,
  Globe,
  MessageSquare,
  PanelLeftClose,
  PanelLeftOpen,
  Sun,
  Moon,
  Sparkles,
} from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { useTheme } from '../context/ThemeContext';
import { SylvaSwitch } from './sylva';

export default function Sidebar({
  collapsed = false,
  onToggleCollapse,
  mobileOpen = false,
  onCloseMobile,
  activeSpace = 'recruiting',
}) {
  const location = useLocation();
  const navigate = useNavigate();
  const { isAdmin, user } = useAuth();
  const { theme, toggleTheme } = useTheme();
  const [pendingDevicesCount, setPendingDevicesCount] = useState(0);
  const [hoveredTip, setHoveredTip] = useState(null);

  useEffect(() => {
    if (!isAdmin) return undefined;
    const fetchPending = async () => {
      try {
        const res = await api.get('/admin/devices/pending/count');
        const raw = res?.data;
        const resolvedCount =
          typeof raw === 'number'
            ? raw
            : typeof raw?.count === 'number'
            ? raw.count
            : typeof raw?.data?.count === 'number'
            ? raw.data.count
            : 0;
        setPendingDevicesCount(resolvedCount);
      } catch {
        setPendingDevicesCount(0);
      }
    };
    fetchPending();
    const interval = setInterval(() => {
      if (typeof document !== 'undefined' && document.hidden) return;
      fetchPending();
    }, 60000);
    return () => clearInterval(interval);
  }, [isAdmin]);

  useEffect(() => {
    if (!mobileOpen) return undefined;
    const onKey = (e) => {
      if (e.key === 'Escape') onCloseMobile && onCloseMobile();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [mobileOpen, onCloseMobile]);

  const logoutSoon = () => {
    localStorage.removeItem('auth_session');
    sessionStorage.removeItem('auth_session');
    clearStoredToken();
    window.location.reload();
  };

  const workspaces = useMemo(() => {
    const base = [
      {
        id: 'recruiting',
        name: 'Recruiter Hub',
        sub: 'Search · Directory · IQ',
        route: '/',
        tone: 'sky',
        icon: Sparkles,
      },
      {
        id: 'outreach',
        name: 'Outreach Studio',
        sub: 'Campaigns · MailIntel',
        route: '/campaigns',
        tone: 'lime',
        icon: Radar,
      },
    ];
    if (isAdmin) {
      base.push({
        id: 'operations',
        name: 'Ops Console',
        sub: 'Fleet · Sentinel · Harvest',
        route: '/admin',
        tone: 'coral',
        icon: Shield,
      });
    }
    return base;
  }, [isAdmin]);

  const userNav = useMemo(
    () => [
      { isGroupHeader: true, label: 'Workspace' },
      { to: '/', label: 'Dashboard', icon: LayoutDashboard },
      { to: '/candidates', label: 'Candidates', icon: Users },
      { to: '/recruiters', label: 'Recruiters', icon: Users },
      { to: '/campaigns', label: 'Campaigns', icon: Radar, aliases: ['/test-campaigns'] },
      { to: '/directory', label: 'Directory', icon: Map, aliases: ['/states', '/companies'] },
      { to: '/analytics', label: 'Analytics', icon: BarChart2 },
      { to: '/search', label: 'Search', icon: Search },
      {
        to: '/download-scout',
        label: 'Desktop Scout',
        icon: Laptop,
        badge: 'v2.14.7',
        badgeVariant: 'version',
      },
      { isGroupHeader: true, label: 'Account' },
      { to: '/profile', label: 'Profile', icon: UserCircle },
      { to: '/settings', label: 'Settings', icon: Settings },
    ],
    []
  );

  const adminNav = useMemo(
    () => [
      { isGroupHeader: true, label: 'Administration' },
      { to: '/admin', label: 'Overview', icon: LayoutDashboard, exactOnly: true },
      {
        to: '/admin/teams-harvest',
        label: 'Teams Live Stream',
        icon: MessageSquare,
        badge: 'LIVE',
        badgeVariant: 'teams',
      },
      { to: '/admin/scout-contributors', label: 'Scout Contributors', icon: Users },
      { to: '/admin/staging', label: 'Staging Pipeline', icon: Layers },
      {
        to: '/admin/web-harvest',
        label: 'Web Harvesting',
        icon: Globe,
        badge: '24/7',
        badgeVariant: 'webharvest',
      },
      { to: '/sentinel', label: 'Data Quality', icon: HeartPulse },
      { to: '/review-queue', label: 'Review Queue', icon: Search },
      { to: '/mailintel', label: 'Mail Intel', icon: Mail },
      { to: '/admin/users', label: 'User Management', icon: UserCog },
      { to: '/admin/visitor-analytics', label: 'Visitor Analytics', icon: Eye },
      {
        to: '/admin/devices',
        label: 'Trusted Devices',
        icon: ShieldCheck,
        badge: pendingDevicesCount > 0 ? pendingDevicesCount : null,
        badgeVariant: 'pending',
      },
      { to: '/activity', label: 'Activity Logs', icon: Activity },
      { to: '/admin/jobs', label: 'Background Jobs', icon: Server },
      { to: '/admin/audit-logs', label: 'Audit Logs', icon: Shield },
      { to: '/admin/health', label: 'System Health', icon: HeartPulse },
      { to: '/admin/settings', label: 'Admin Settings', icon: Settings },
    ],
    [pendingDevicesCount]
  );

  const nav = isAdmin ? [...userNav, ...adminNav] : userNav;

  const isRouteActive = (item) => {
    const { to, aliases = [], exactOnly = false } = item;
    if (to === '/' || exactOnly) return location.pathname === to;
    return (
      location.pathname === to ||
      location.pathname.startsWith(`${to}/`) ||
      aliases.some(
        (alias) => location.pathname === alias || location.pathname.startsWith(`${alias}/`)
      )
    );
  };

  const showTip = (e, label, shortcut = null) => {
    const rect = e.currentTarget.getBoundingClientRect();
    setHoveredTip({ label, shortcut, top: rect.top + rect.height / 2 });
  };

  const hideTip = () => setHoveredTip(null);

  return (
    <>
      {mobileOpen && (
        <div
          className="sylva-scrim"
          style={{ zIndex: 39 }}
          onClick={onCloseMobile}
          aria-hidden="true"
        />
      )}

      {/* COLLAPSED VERTICAL CAPSULE DOCK (Desktop > 820px when collapsed) */}
      {collapsed && (
        <aside className="sylva-dock" aria-label="Compact navigation dock">
          <button
            type="button"
            className="sylva-dock__btn"
            aria-label="Expand sidebar"
            onClick={() => onToggleCollapse && onToggleCollapse()}
            onMouseEnter={(e) => showTip(e, 'Expand sidebar', '⌘B')}
            onMouseLeave={hideTip}
            onFocus={(e) => showTip(e, 'Expand sidebar', '⌘B')}
            onBlur={hideTip}
          >
            <PanelLeftOpen size={18} strokeWidth={2} />
          </button>

          <div className="sylva-dock__sep" />

          <div className="sylva-dock__scroll">
            {nav.map((item, index) => {
              if (item.isGroupHeader) {
                return index === 0 ? null : <div key={`sep-${index}`} className="sylva-dock__sep" />;
              }
              const Icon = item.icon;
              const active = isRouteActive(item);
              const hasAlertDot =
                item.badgeVariant === 'pending' ||
                item.badge === 'LIVE' ||
                (typeof item.badge === 'number' && item.badge > 0);
              return (
                <NavLink
                  key={item.to}
                  to={item.to}
                  className={`sylva-dock__btn ${active ? 'is-active' : ''}`}
                  aria-label={item.label}
                  onMouseEnter={(e) =>
                    showTip(e, item.badge ? `${item.label} · ${item.badge}` : item.label)
                  }
                  onMouseLeave={hideTip}
                  onFocus={(e) =>
                    showTip(e, item.badge ? `${item.label} · ${item.badge}` : item.label)
                  }
                  onBlur={hideTip}
                >
                  <Icon size={18} strokeWidth={active ? 2.2 : 1.85} />
                  {hasAlertDot && <span className="sylva-dock__dot" aria-hidden="true" />}
                </NavLink>
              );
            })}
          </div>

          <div className="sylva-dock__sep" />

          <button
            type="button"
            className="sylva-dock__btn"
            aria-label={theme === 'dark' ? 'Switch to light mode' : 'Switch to dark mode'}
            onClick={toggleTheme}
            onMouseEnter={(e) =>
              showTip(e, theme === 'dark' ? 'Light mode' : 'Dark mode')
            }
            onMouseLeave={hideTip}
            onFocus={(e) => showTip(e, theme === 'dark' ? 'Light mode' : 'Dark mode')}
            onBlur={hideTip}
          >
            {theme === 'dark' ? <Sun size={18} /> : <Moon size={18} />}
          </button>

          <NavLink
            to="/profile"
            className="sylva-dock__btn"
            aria-label="Profile"
            onMouseEnter={(e) => showTip(e, user ? `${user.first_name || ''} ${user.last_name || ''}`.trim() || 'Profile' : 'Profile')}
            onMouseLeave={hideTip}
          >
            {user?.avatar_url ? (
              <img
                src={user.avatar_url}
                alt="User"
                style={{ width: 30, height: 30, borderRadius: '50%', objectFit: 'cover' }}
              />
            ) : (
              <span style={{ fontWeight: 700, fontSize: 13 }}>
                {user?.first_name?.[0] || 'U'}
              </span>
            )}
          </NavLink>

          <button
            type="button"
            className="sylva-dock__btn"
            aria-label="Sign out"
            onClick={logoutSoon}
            onMouseEnter={(e) => showTip(e, 'Sign Out')}
            onMouseLeave={hideTip}
          >
            <LogOut size={17} />
          </button>

          {hoveredTip && (
            <div
              className="sylva-dock__tip"
              style={{ top: hoveredTip.top, transform: 'translateY(-50%)' }}
              role="tooltip"
            >
              <span>{hoveredTip.label}</span>
              {hoveredTip.shortcut && <kbd className="sylva-kbd">{hoveredTip.shortcut}</kbd>}
            </div>
          )}
        </aside>
      )}

      {/* EXPANDED SIDEBAR (Desktop when open; Slide-out overlay drawer on <= 820px) */}
      {(!collapsed || mobileOpen) && (
        <aside
          className={`sylva-side ${mobileOpen ? 'is-mobile-open' : ''}`}
          aria-label="Primary navigation"
        >
          <div className="sylva-side__head">
            <NavLink
              to="/"
              className="sylva-brand"
              title="TalentOps Home"
              onClick={() => onCloseMobile && onCloseMobile()}
            >
              <span className="sylva-brand__tile">
                <img
                  src="/talentops-logo.png"
                  alt="TalentOps"
                  style={{ width: 24, height: 24, borderRadius: 6, objectFit: 'contain' }}
                />
              </span>
              <span style={{ minWidth: 0 }}>
                <div className="sylva-brand__word">TalentOps</div>
                <div className="sylva-brand__tag">
                  {isAdmin ? 'Admin Studio' : 'Intelligence OS'}
                </div>
              </span>
            </NavLink>

            <button
              type="button"
              className="sylva-side__toggle"
              aria-label={mobileOpen ? 'Close menu' : 'Collapse sidebar'}
              title={mobileOpen ? 'Close menu' : 'Collapse sidebar (⌘B)'}
              onClick={() => {
                if (mobileOpen && onCloseMobile) onCloseMobile();
                else if (onToggleCollapse) onToggleCollapse();
              }}
            >
              <PanelLeftClose size={16} strokeWidth={2} />
            </button>
          </div>

          <div className="sylva-spaces">
            <div className="sylva-eyebrow">Workspaces</div>
            {workspaces.map((ws) => {
              const Icon = ws.icon;
              const isCurrent = activeSpace === ws.id;
              return (
                <button
                  key={ws.id}
                  type="button"
                  onClick={() => {
                    navigate({ to: ws.route });
                    onCloseMobile && onCloseMobile();
                  }}
                  className={`sylva-space-btn ${isCurrent ? 'is-active' : ''}`}
                >
                  <span className={`sylva-space-tile sylva-space-tile--${ws.tone}`}>
                    <Icon size={17} strokeWidth={2.1} />
                  </span>
                  <span className="sylva-space-meta">
                    <span className="sylva-space-name">{ws.name}</span>
                    <span className="sylva-space-sub" style={{ display: 'block' }}>
                      {ws.sub}
                    </span>
                  </span>
                </button>
              );
            })}
          </div>

          <nav className="sylva-side__nav">
            {nav.map((item, index) => {
              if (item.isGroupHeader) {
                return (
                  <div key={`header-${index}`} className="sylva-nav-group">
                    {item.label}
                  </div>
                );
              }

              const Icon = item.icon;
              const active = isRouteActive(item);
              const badgeTone =
                item.badgeVariant === 'pending' ||
                item.badgeVariant === 'danger' ||
                (typeof item.badge === 'number' && item.badge > 0)
                  ? 'coral'
                  : item.badgeVariant === 'teams' || item.badgeVariant === 'webharvest'
                  ? 'accent'
                  : 'neutral';

              return (
                <NavLink
                  key={item.to}
                  to={item.to}
                  onClick={() => onCloseMobile && onCloseMobile()}
                  className={`sylva-nav-item ${active ? 'is-active' : ''}`}
                >
                  <Icon
                    size={17}
                    strokeWidth={active ? 2.2 : 1.85}
                    className="sylva-nav-item__icon"
                  />
                  <span className="sylva-nav-item__label">{item.label}</span>
                  {item.badge && (
                    <span className={`sylva-nav-item__badge sylva-nav-item__badge--${badgeTone}`}>
                      {item.badge}
                    </span>
                  )}
                  {active && !item.badge && <span className="sylva-nav-item__dot" aria-hidden="true" />}
                </NavLink>
              );
            })}
          </nav>

          <div className="sylva-side__foot">
            <button
              type="button"
              className="sylva-theme-row"
              onClick={toggleTheme}
              aria-label="Toggle Dark Mode"
            >
              <span style={{ display: 'inline-flex', alignItems: 'center', gap: 9 }}>
                {theme === 'dark' ? <Moon size={16} /> : <Sun size={16} />}
                <span>Dark mode</span>
              </span>
              <span
                className="sylva-switch"
                role="presentation"
                aria-checked={theme === 'dark'}
              >
                <span className="sylva-switch__thumb" />
              </span>
            </button>

            {user && (
              <div className="sylva-profile-card">
                <NavLink
                  to="/profile"
                  onClick={() => onCloseMobile && onCloseMobile()}
                  style={{ display: 'flex', alignItems: 'center', gap: 10, minWidth: 0, flex: 1, textDecoration: 'none' }}
                  title="View & Edit Profile"
                >
                  {user.avatar_url ? (
                    <img src={user.avatar_url} alt="User Avatar" className="sylva-avatar" />
                  ) : (
                    <div className="sylva-avatar">{user.first_name?.[0] || 'U'}</div>
                  )}
                  <div style={{ minWidth: 0, flex: 1 }}>
                    <div
                      style={{
                        fontSize: 13.5,
                        fontWeight: 650,
                        color: 'var(--text)',
                        whiteSpace: 'nowrap',
                        overflow: 'hidden',
                        textOverflow: 'ellipsis',
                      }}
                    >
                      {user.first_name} {user.last_name}
                    </div>
                    <div
                      style={{
                        fontSize: 11.5,
                        color: 'var(--faint)',
                        whiteSpace: 'nowrap',
                        overflow: 'hidden',
                        textOverflow: 'ellipsis',
                      }}
                    >
                      {user.email}
                    </div>
                  </div>
                </NavLink>
                <button
                  type="button"
                  onClick={logoutSoon}
                  title="Sign Out"
                  aria-label="Sign Out"
                  style={{
                    width: 32,
                    height: 32,
                    borderRadius: '50%',
                    display: 'grid',
                    placeItems: 'center',
                    background: 'transparent',
                    color: 'var(--muted)',
                    cursor: 'pointer',
                    flexShrink: 0,
                  }}
                >
                  <LogOut size={15} />
                </button>
              </div>
            )}
          </div>
        </aside>
      )}
    </>
  );
}
