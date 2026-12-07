import { useState, useEffect, useRef, useMemo } from 'react';
import { useNavigate } from '@tanstack/react-router';
import {
  Search,
  Monitor,
  Settings,
  Users,
  Briefcase,
  BarChart,
  Database,
  Activity,
  Building2,
  Bot,
  Sun,
  Moon,
  PanelLeft,
  Keyboard,
  Laptop,
  Loader2,
  ArrowRight,
  Mail,
} from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { useTheme } from '../context/ThemeContext';
import api from '../services/api';

export default function CommandPalette() {
  const [isOpen, setIsOpen] = useState(false);
  const [query, setQuery] = useState('');
  const [selectedIndex, setSelectedIndex] = useState(0);
  const [liveRecruiters, setLiveRecruiters] = useState([]);
  const [liveCompanies, setLiveCompanies] = useState([]);
  const [searchingLive, setSearchingLive] = useState(false);

  const navigate = useNavigate();
  const inputRef = useRef(null);
  const { isAdmin } = useAuth();
  const { theme, toggleTheme } = useTheme();

  const staticCommands = useMemo(
    () => [
      { id: 'search_candidates', title: 'Search Recruiters & Candidates', group: 'Navigate', icon: Search, route: '/search' },
      { id: 'dashboard', title: 'Dashboard Overview', group: 'Navigate', icon: BarChart, route: '/' },
      { id: 'recruiters', title: 'Recruiters Directory', group: 'Navigate', icon: Users, route: '/recruiters' },
      { id: 'companies', title: 'Companies & States Directory', group: 'Navigate', icon: Briefcase, route: '/directory' },
      { id: 'campaigns', title: 'Email Outreach & Campaigns', group: 'Navigate', icon: Activity, route: '/campaigns' },
      { id: 'analytics', title: 'Analytics & Reports', group: 'Navigate', icon: BarChart, route: '/analytics' },
      { id: 'mailintel', title: 'MailIntel Deliverability', group: 'Navigate', icon: Mail, route: '/mailintel' },
      { id: 'download_scout', title: 'Desktop Scout & Fleet Setup', group: 'Navigate', icon: Laptop, route: '/download-scout' },
      { id: 'settings', title: 'System Settings', group: 'Navigate', icon: Settings, route: '/settings' },
      { id: 'profile', title: 'My Profile', group: 'Navigate', icon: Users, route: '/profile' },
      { id: 'data_quality', title: 'Data Quality Center (SENTINEL)', group: 'Operations', icon: Database, route: '/sentinel', adminOnly: true },
      { id: 'admin_dashboard', title: 'Admin Terminal', group: 'Operations', icon: Monitor, route: '/admin', adminOnly: true },
      { id: 'admin_users', title: 'User Management', group: 'Operations', icon: Users, route: '/admin/users', adminOnly: true },
      { id: 'admin_staging', title: 'Staging Pipeline', group: 'Operations', icon: Database, route: '/admin/staging', adminOnly: true },
      { id: 'admin_visitors', title: 'Visitor Analytics', group: 'Operations', icon: Activity, route: '/admin/visitor-analytics', adminOnly: true },
      {
        id: 'act_toggle_theme',
        title: theme === 'dark' ? 'Switch to Light Mode' : 'Switch to Dark Mode',
        group: 'Quick Actions',
        icon: theme === 'dark' ? Sun : Moon,
        run: () => toggleTheme(),
      },
      {
        id: 'act_toggle_sidebar',
        title: 'Toggle Sidebar / Compact Dock',
        group: 'Quick Actions',
        icon: PanelLeft,
        shortcut: '⌘B',
        run: () => window.dispatchEvent(new CustomEvent('talentops:toggle-sidebar')),
      },
      {
        id: 'act_open_copilot',
        title: 'Toggle TalentOps AI Copilot',
        group: 'Quick Actions',
        icon: Bot,
        run: () => window.dispatchEvent(new CustomEvent('talentops:open-copilot')),
      },
      {
        id: 'act_shortcuts',
        title: 'View Keyboard Shortcuts',
        group: 'Quick Actions',
        icon: Keyboard,
        shortcut: '?',
        run: () => window.dispatchEvent(new CustomEvent('talentops:toggle-shortcuts')),
      },
    ],
    [theme, toggleTheme]
  );

  const visibleCommands = useMemo(
    () => staticCommands.filter((a) => !a.adminOnly || isAdmin),
    [staticCommands, isAdmin]
  );

  // Live backend search for recruiters & companies when typing >= 2 characters
  useEffect(() => {
    if (!isOpen) return undefined;
    const q = query.trim();
    if (q.length < 2) {
      setLiveRecruiters([]);
      setLiveCompanies([]);
      setSearchingLive(false);
      return undefined;
    }

    const controller = new AbortController();
    setSearchingLive(true);

    const timer = setTimeout(async () => {
      try {
        const [recRes, compRes] = await Promise.all([
          api.get('/recruiters/search', { params: { q, limit: 5, fast: true }, signal: controller.signal }).catch(() => ({ data: [] })),
          api.get('/analytics/companies-search', { params: { q, limit: 4, min_recruiters: 1 }, signal: controller.signal }).catch(() => ({ data: [] })),
        ]);
        const recs = Array.isArray(recRes?.data) ? recRes.data : [];
        const rawComps = Array.isArray(compRes?.data) ? compRes.data : compRes?.data?.rows || [];
        setLiveRecruiters(recs.slice(0, 5));
        setLiveCompanies(rawComps.slice(0, 4));
      } catch {
        // Silent cancel on typing
      } finally {
        setSearchingLive(false);
      }
    }, 140);

    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [query, isOpen]);

  const items = useMemo(() => {
    const q = query.trim().toLowerCase();
    const list = [];

    if (q.length >= 2) {
      liveRecruiters.forEach((r) => {
        const id = r.recruiter_id || r.id;
        list.push({
          id: `live-rec-${id}`,
          group: 'Recruiters (Live Database)',
          title: r.recruiter_name || r.name || 'Unnamed Recruiter',
          subtitle: [r.title, r.company_name, r.email].filter(Boolean).join(' · '),
          icon: Users,
          route: id ? `/recruiters/${id}` : '/recruiters',
          badge: 'Profile',
        });
      });

      liveCompanies.forEach((c, idx) => {
        list.push({
          id: `live-comp-${c.company_id || idx}`,
          group: 'Companies (Live Directory)',
          title: c.company_name,
          subtitle: `${(c.recruiter_count || 0).toLocaleString()} contacts`,
          icon: Building2,
          route: '/directory',
          badge: 'Company',
        });
      });
    }

    const matchedStatic = visibleCommands.filter(
      (cmd) =>
        !q ||
        cmd.title.toLowerCase().includes(q) ||
        (cmd.group || '').toLowerCase().includes(q)
    );
    matchedStatic.forEach((c) => list.push(c));

    return list;
  }, [query, liveRecruiters, liveCompanies, visibleCommands]);

  useEffect(() => {
    const handleKeyDown = (e) => {
      const tag = document.activeElement?.tagName;
      const editable = document.activeElement?.isContentEditable;
      const inInput = tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || editable;

      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
        if (inInput && !isOpen) return;
        e.preventDefault();
        setIsOpen((prev) => !prev);
      } else if (e.key === '/' && !inInput && !isOpen) {
        e.preventDefault();
        setIsOpen(true);
      } else if (e.key === 'Escape' && isOpen) {
        setIsOpen(false);
      }
    };
    const handleOpenEvent = () => setIsOpen(true);

    window.addEventListener('keydown', handleKeyDown);
    window.addEventListener('talentops:open-command-palette', handleOpenEvent);
    return () => {
      window.removeEventListener('keydown', handleKeyDown);
      window.removeEventListener('talentops:open-command-palette', handleOpenEvent);
    };
  }, [isOpen]);

  useEffect(() => {
    if (isOpen) {
      setQuery('');
      setSelectedIndex(0);
      setLiveRecruiters([]);
      setLiveCompanies([]);
      const t = setTimeout(() => inputRef.current?.focus(), 40);
      return () => clearTimeout(t);
    }
    return undefined;
  }, [isOpen]);

  useEffect(() => {
    setSelectedIndex(0);
  }, [query, items.length]);

  const handleExecute = (item) => {
    setIsOpen(false);
    if (item.run) {
      item.run();
      return;
    }
    if (item.route) {
      navigate({ to: item.route });
    }
  };

  const handleInputKeyDown = (e) => {
    if (items.length === 0) return;
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      setSelectedIndex((prev) => (prev + 1) % items.length);
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      setSelectedIndex((prev) => (prev - 1 + items.length) % items.length);
    } else if (e.key === 'Enter') {
      e.preventDefault();
      if (items[selectedIndex]) {
        handleExecute(items[selectedIndex]);
      } else if (query.trim()) {
        setIsOpen(false);
        navigate({ to: '/search' });
      }
    }
  };

  if (!isOpen) return null;

  // Group items preserving order
  const groups = [];
  const seen = new Map();
  items.forEach((item, globalIdx) => {
    const g = item.group || 'Commands';
    if (!seen.has(g)) {
      const entry = { label: g, rows: [] };
      seen.set(g, entry);
      groups.push(entry);
    }
    seen.get(g).rows.push({ item, globalIdx });
  });

  return (
    <>
      <div className="sylva-scrim" onClick={() => setIsOpen(false)} aria-hidden="true" />
      <div
        role="dialog"
        aria-modal="true"
        aria-label="Global Command Palette"
        className="sylva-finder"
        onClick={(e) => e.stopPropagation()}
      >
        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            gap: 10,
            padding: '10px 16px',
            borderBottom: '1px solid var(--line)',
            height: 56,
          }}
        >
          <Search size={18} style={{ color: 'var(--muted)', flexShrink: 0 }} />
          <input
            ref={inputRef}
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            onKeyDown={handleInputKeyDown}
            placeholder="Search recruiters, companies, or jump to a view..."
            aria-label="Command palette search"
            style={{
              background: 'transparent',
              border: 'none',
              outline: 'none',
              boxShadow: 'none',
              minHeight: 'unset',
              padding: 0,
              color: 'var(--text)',
              fontSize: 15.5,
              fontWeight: 500,
              width: '100%',
            }}
          />
          {searchingLive && <Loader2 size={16} className="animate-spin" style={{ color: 'var(--brand)', flexShrink: 0 }} />}
          <span className="sylva-kbd">ESC</span>
        </div>

        <div style={{ padding: '8px 10px', maxHeight: 380, overflowY: 'auto' }}>
          {items.length === 0 ? (
            <div style={{ padding: '32px 16px', textAlign: 'center', color: 'var(--faint)', fontSize: 13.5 }}>
              No commands or live records matching "{query}".
            </div>
          ) : (
            groups.map((grp) => (
              <div key={grp.label} style={{ marginBottom: 8 }}>
                <div className="sylva-eyebrow" style={{ padding: '6px 10px 4px' }}>
                  {grp.label}
                </div>
                {grp.rows.map(({ item, globalIdx }) => {
                  const Icon = item.icon || ArrowRight;
                  const active = globalIdx === selectedIndex;
                  return (
                    <button
                      key={item.id}
                      type="button"
                      onMouseEnter={() => setSelectedIndex(globalIdx)}
                      onClick={() => handleExecute(item)}
                      style={{
                        width: '100%',
                        display: 'flex',
                        alignItems: 'center',
                        gap: 11,
                        padding: '9px 12px',
                        borderRadius: 13,
                        background: active ? 'var(--well-2)' : 'transparent',
                        color: active ? 'var(--text)' : 'var(--muted)',
                        cursor: 'pointer',
                        textAlign: 'left',
                        transition: 'background 0.12s var(--ease)',
                      }}
                    >
                      <Icon
                        size={16}
                        style={{ color: active ? 'var(--brand)' : 'var(--faint)', flexShrink: 0 }}
                      />
                      <div style={{ flex: 1, minWidth: 0 }}>
                        <div
                          style={{
                            fontSize: 13.5,
                            fontWeight: active ? 650 : 500,
                            color: 'var(--text)',
                            whiteSpace: 'nowrap',
                            overflow: 'hidden',
                            textOverflow: 'ellipsis',
                          }}
                        >
                          {item.title}
                        </div>
                        {item.subtitle && (
                          <div
                            style={{
                              fontSize: 12,
                              color: 'var(--faint)',
                              whiteSpace: 'nowrap',
                              overflow: 'hidden',
                              textOverflow: 'ellipsis',
                            }}
                          >
                            {item.subtitle}
                          </div>
                        )}
                      </div>
                      {item.badge && <span className="sylva-badge sylva-badge--lime">{item.badge}</span>}
                      {item.shortcut && <span className="sylva-kbd">{item.shortcut}</span>}
                    </button>
                  );
                })}
              </div>
            ))
          )}
        </div>

        <div
          style={{
            padding: '10px 16px',
            borderTop: '1px solid var(--line)',
            background: 'var(--well)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            fontSize: 11.5,
            color: 'var(--faint)',
          }}
        >
          <span>↑ ↓ to move · Enter to open · Esc to close</span>
          <span>{items.length} results</span>
        </div>
      </div>
    </>
  );
}
