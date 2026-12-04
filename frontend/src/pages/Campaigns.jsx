import React, { useState, useEffect, useRef, useMemo, useCallback, memo } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import { useQuery } from '@tanstack/react-query';
import {
  Send, ArrowLeft, Plus, Mail, Activity, AlertCircle, FileText,
  CheckCircle2, Loader2, ChevronRight, Play, Eye, Download, Search,
  Pause, MoreHorizontal, Copy, Trash2, Archive, Save, Clock, RefreshCw, X,
  ChevronDown, ChevronUp, Zap, ShieldCheck, Sparkles, Building2, Check,
  RotateCcw, Users, ArrowUpDown, ArrowUp, ArrowDown
} from 'lucide-react';
import toast from 'react-hot-toast';
import api from '../services/api';
import { useSessionState } from '../hooks/useSessionState';
import { detectDominantCompany } from '../utils/domain';

import BridgeStatus from '../components/BridgeStatus';
const SignatureManager = React.lazy(() => import('../components/SignatureManager'));
const DragDropRecipientBuilder = React.lazy(() => import('../components/campaigns/DragDropRecipientBuilder'));
import CampaignProgress from '../components/CampaignProgress';
import CampaignLogs from '../components/CampaignLogs';

const loadEditor = () => import('../components/RichTextComposer');
const warmEditor = () => { loadEditor().catch(() => undefined); };
const RichTextComposer = React.lazy(loadEditor);
const TemplateLibraryModal = React.lazy(() => import('../components/campaigns/TemplateLibraryModal'));
const ConnectionWizard = React.lazy(() => import('../components/ConnectionWizard'));
const PreflightSafetyModal = React.lazy(() => import('../components/campaigns/PreflightSafetyModal'));
const SequenceGeneratorModal = React.lazy(() => import('../components/campaigns/SequenceGeneratorModal'));
const DomainHealthModal = React.lazy(() => import('../components/campaigns/DomainHealthModal'));

import { setLastEmail, saveTemplate } from '../lib/emailTemplates';

// ─────────────────────────────────────────────────────────────────────────────
// Workspace mode: 'compose' | 'sending'
// View: 'list' | 'workspace'
// ─────────────────────────────────────────────────────────────────────────────

class CampaignErrorBoundary extends React.Component {
  constructor(props) {
    super(props);
    this.state = { hasError: false, error: null, retryCount: 0 };
    this._autoRetryTimer = null;
  }
  static getDerivedStateFromError(error) {
    return { hasError: true, error };
  }
  componentDidCatch(error, errorInfo) {
    console.error('Campaign workspace error:', error, errorInfo);
    // Auto-recover after 400ms for transient errors (lazy-load race conditions, suspense boundary mismatches)
    // This eliminates the "first click fails, second click works" pattern
    if (this.state.retryCount < 2) {
      this._autoRetryTimer = setTimeout(() => {
        this.setState(prev => ({
          hasError: false,
          error: null,
          retryCount: prev.retryCount + 1
        }));
      }, 400);
    }
  }
  componentWillUnmount() {
    if (this._autoRetryTimer) clearTimeout(this._autoRetryTimer);
  }
  render() {
    if (this.state.hasError && this.state.retryCount >= 2) {
      // Only show the error UI after 2 failed auto-retries (true persistent error)
      return (
        <div style={{ padding: '40px', textAlign: 'center' }}>
          <AlertCircle style={{ width: 48, height: 48, color: 'var(--bad)', margin: '0 auto 16px' }} />
          <h2 style={{ fontSize: '1.25rem', fontWeight: 600, marginBottom: 8 }}>Something went wrong</h2>
          <p style={{ color: '#888', marginBottom: 24 }}>The campaign workspace encountered an error.</p>
          <button
            onClick={() => { this.setState({ hasError: false, error: null, retryCount: 0 }); this.props.onReset?.(); }}
            style={{ padding: '10px 24px', background: 'var(--accent)', color: 'var(--on-accent)', border: '1px solid var(--brand-border)', borderRadius: 999, cursor: 'pointer', fontWeight: 600 }}
          >
            Return to Campaign List
          </button>
        </div>
      );
    }
    // During auto-retry (hasError but retryCount < 2), render children again so recovery happens invisibly
    return this.props.children;
  }
}

const CampaignRow = memo(function CampaignRow({
  campaign: c,
  isSelected,
  onToggleSelection,
  onOpen,
  onResend,
  onReuseTemplate,
  onToggleStatus,
  onDuplicate,
  onArchive,
  onDelete
}) {
  const [showMenu, setShowMenu] = useState(false);
  const menuRef = useRef(null);

  useEffect(() => {
    const handleClickOutside = (e) => {
      if (menuRef.current && !menuRef.current.contains(e.target)) {
        setShowMenu(false);
      }
    };
    if (showMenu) document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, [showMenu]);

  const isFailed = (c.stats?.failed || 0) > 0;

  return (
    <tr className={`transition-colors ${isSelected ? 'bg-[var(--brand-bg)]' : 'hover:bg-[var(--hover-bg)]'}`}>
      <td className="px-4 py-3.5"><input type="checkbox" checked={isSelected} onChange={() => onToggleSelection(c.campaign_id)} className="w-3.5 h-3.5 rounded" /></td>
      
      {/* Campaign Name + Subject + Sample Recipients */}
      <td className="px-4 py-3.5">
        <div className="flex items-center gap-2">
          <button 
            type="button" 
            onClick={() => onOpen(c.campaign_id)}
            className="font-bold text-left text-[var(--text-primary)] hover:text-[var(--brand)] transition-colors cursor-pointer text-sm"
          >
            {c.name}
          </button>
          {c.dominant_company && c.dominant_company !== c.name && (
            <span className="sylva-badge sylva-badge--sky" style={{ fontSize: 10, padding: '2px 8px' }}>
              {c.dominant_company}
            </span>
          )}
          {isFailed && <span className="text-[10px] px-1.5 py-0.5 bg-red-500/20 text-red-400 font-bold rounded-full">{c.stats.failed} failed</span>}
        </div>

        {/* Email subject preview */}
        {c.subject && (
          <div className="text-xs text-[var(--text-secondary)] mt-1 flex items-center gap-1.5 truncate max-w-md" title={c.subject}>
            <Mail size={12} className="shrink-0 text-[var(--text-muted)]" />
            <span className="truncate italic">"{c.subject}"</span>
          </div>
        )}

        {/* Sample recipient chips */}
        {c.sample_recipients && c.sample_recipients.length > 0 && (
          <div className="flex items-center gap-1.5 mt-1.5 flex-wrap">
            <Users size={11} className="text-[var(--text-muted)] shrink-0" />
            {c.sample_recipients.map((rec, idx) => (
              <span key={idx} className="text-[10px] px-1.5 py-0.5 rounded bg-[var(--well)] text-[var(--text-muted)] border border-[var(--card-border)] font-mono truncate max-w-[150px]">
                {rec.email}
              </span>
            ))}
            {(c.stats?.total || 0) > c.sample_recipients.length && (
              <span className="text-[10px] text-[var(--text-muted)] font-medium">
                +{c.stats.total - c.sample_recipients.length} more
              </span>
            )}
          </div>
        )}
      </td>

      <td className="px-4 py-3.5">
        <StatusBadge status={c.status} />
      </td>

      <td className="px-4 py-3.5 text-xs text-[var(--text-muted)] whitespace-nowrap">
        {new Date(c.created_at).toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' })}
      </td>

      <td className="px-4 py-3.5 w-48">
        {c.status === 'draft' ? (
          <span className="text-xs text-[var(--text-muted)]">Not sent</span>
        ) : (
          <div className="flex flex-col gap-1.5">
            <div className="flex justify-between text-xs font-bold">
              <span className="text-[var(--text-primary)]">{c.stats?.sent || 0}/{c.stats?.total || 0}</span>
              <span className={isFailed ? 'text-red-400' : 'text-[var(--text-primary)]'}>{c.stats?.progress_percent || 0}%</span>
            </div>
            <div className="h-1 bg-[var(--card-border)] rounded-full overflow-hidden">
              <div className={`h-full rounded-full transition-all ${isFailed ? 'bg-red-500' : 'bg-[var(--text-primary)]'}`} style={{ width: `${c.stats?.progress_percent || 0}%` }} />
            </div>
          </div>
        )}
      </td>

      {/* Prominent Action Buttons: Resend, Open, More */}
      <td className="px-4 py-3.5 text-right whitespace-nowrap">
        <div className="flex items-center justify-end gap-1.5">
          {/* Primary Resend Button */}
          <button
            type="button"
            onClick={() => onResend(c.campaign_id)}
            className="sylva-btn sylva-btn--glass sylva-btn--sm" style={{ minHeight: 28, padding: '4px 10px', fontSize: 12, color: 'var(--brand)', borderColor: 'var(--brand-border)' }}
            title="Reopen last email and reuse all recipients in the composer ready to send again"
          >
            <RotateCcw size={12} />
            <span>Resend</span>
          </button>

          {/* Open Button */}
          <button
            type="button"
            onClick={() => onOpen(c.campaign_id)}
            className="flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs font-medium bg-[var(--well)] text-[var(--text-primary)] border border-[var(--card-border)] hover:bg-[var(--hover-bg)] transition-colors cursor-pointer"
            title="Open campaign details & delivery monitor"
          >
            <Eye size={12} />
            <span>Open</span>
          </button>

          {/* Toggle Pause/Play for active/paused */}
          {(c.status === 'active' || c.status === 'paused') && (
            <button
              onClick={() => onToggleStatus(c.campaign_id, c.status)}
              className="p-1.5 text-[var(--text-muted)] hover:text-[var(--text-primary)] border border-[var(--card-border)] rounded hover:bg-[var(--bg-elevated)] transition-colors"
              title={c.status === 'active' ? 'Pause Campaign' : 'Resume Campaign'}
            >
              {c.status === 'active' ? <Pause size={13} /> : <Play size={13} />}
            </button>
          )}

          {/* More Actions Dropdown */}
          <div className="relative inline-block" ref={menuRef}>
            <button
              type="button"
              onClick={() => setShowMenu(prev => !prev)}
              className="p-1.5 text-[var(--text-muted)] hover:text-[var(--text-primary)] border border-[var(--card-border)] rounded hover:bg-[var(--bg-elevated)] transition-colors cursor-pointer"
              title="More options"
            >
              <MoreHorizontal size={14} />
            </button>

            {showMenu && (
              <div 
                className="absolute right-0 top-full mt-1.5 w-52 rounded-xl border border-[var(--card-border)] bg-[var(--float)] shadow-2xl p-1 z-50 text-left"
                style={{ backdropFilter: 'blur(16px)' }}
              >
                <button
                  type="button"
                  onClick={() => { setShowMenu(false); onReuseTemplate(c.campaign_id); }}
                  className="w-full flex items-center gap-2.5 px-3 py-2 text-xs font-medium text-[var(--text-primary)] hover:bg-[var(--hover-bg)] rounded-lg transition-colors text-left"
                >
                  <FileText size={13} className="text-[var(--brand)]" />
                  <span>Reuse Template (New Batch)</span>
                </button>
                <button
                  type="button"
                  onClick={() => { setShowMenu(false); onDuplicate(c.campaign_id); }}
                  className="w-full flex items-center gap-2.5 px-3 py-2 text-xs font-medium text-[var(--text-primary)] hover:bg-[var(--hover-bg)] rounded-lg transition-colors text-left"
                >
                  <Copy size={13} className="text-[var(--brand)]" />
                  <span>Duplicate Campaign</span>
                </button>
                <div className="my-1 border-t border-white/5" />
                <button
                  type="button"
                  onClick={() => { setShowMenu(false); onArchive(c.campaign_id); }}
                  className="w-full flex items-center gap-2.5 px-3 py-2 text-xs font-medium text-[var(--text-secondary)] hover:bg-[var(--hover-bg)] hover:text-[var(--text-primary)] rounded-lg transition-colors text-left"
                >
                  <Archive size={13} />
                  <span>Archive</span>
                </button>
                <button
                  type="button"
                  onClick={() => { setShowMenu(false); onDelete(c.campaign_id); }}
                  className="w-full flex items-center gap-2.5 px-3 py-2 text-xs font-medium text-red-400 hover:bg-red-500/10 rounded-lg transition-colors text-left"
                >
                  <Trash2 size={13} />
                  <span>Delete</span>
                </button>
              </div>
            )}
          </div>
        </div>
      </td>
    </tr>
  );
});

async function submitLaunch(payload) {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(JSON.stringify(payload)));
  const fingerprint = Array.from(new Uint8Array(digest), byte => byte.toString(16).padStart(2, '0')).join('');
  const saved = sessionStorage.getItem('campaignLaunchKey') || '';
  const [previous, key] = saved.split(':');
  const launchKey = previous === fingerprint && key ? key : crypto.randomUUID();
  sessionStorage.setItem('campaignLaunchKey', fingerprint + ':' + launchKey);
  return api.post('/campaigns/launch', { ...payload, launch_key: launchKey });
}

export default function Campaigns() {
  // ── View State ──────────────────────────────────────────────────────────────
  // NOTE: Always start from 'list' on mount — never restore 'workspace' from sessionStorage
  // This prevents the "first click fails" error caused by lazy-loaded chunks not being
  // ready when the component cold-mounts directly into workspace view.
  const [view, setView] = useSessionState('camp_view', 'list');
  const [workspaceMode, setWorkspaceMode] = useSessionState('camp_wsMode', 'compose'); // 'compose' | 'sending'
  React.useEffect(() => {
    // If sessionStorage has workspace view from a previous session, reset to list
    // so we never cold-start into workspace without proper initialization
    const currentView = sessionStorage.getItem('camp_view');
    if (currentView === '"workspace"' || currentView === 'workspace') {
      sessionStorage.setItem('camp_view', '"list"');
      setView('list');
    }
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // ── List State ───────────────────────────────────────────────────────────────
  const [searchQuery, setSearchQuery] = useSessionState('camp_search', '');
  const [debouncedSearchQuery, setDebouncedSearchQuery] = useState('');
  const [statusFilter, setStatusFilter] = useSessionState('camp_statusFilter', 'all');
  const [showTest, setShowTest] = useState(false);
  const [page, setPage] = useSessionState('camp_page', 1);
  const [limit, setLimit] = useState(20);
  const [selectedIds, setSelectedIds] = useState(new Set());
  const searchInputRef = useRef(null);

  // ── Sort State & Persistence ───────────────────────────────────────────────
  const [sortBy, setSortBy] = useSessionState('camp_sortBy', 'created_at');
  const [sortOrder, setSortOrder] = useSessionState('camp_sortOrder', 'desc');
  const [sortDropdownOpen, setSortDropdownOpen] = useState(false);
  const sortDropdownRef = useRef(null);

  useEffect(() => {
    function handleClickOutside(event) {
      if (sortDropdownRef.current && !sortDropdownRef.current.contains(event.target)) {
        setSortDropdownOpen(false);
      }
    }
    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, []);

  const sortOptions = useMemo(() => [
    { id: 'created_at-desc', field: 'created_at', order: 'desc', label: 'Created: Newest to Oldest' },
    { id: 'created_at-asc', field: 'created_at', order: 'asc', label: 'Created: Oldest to Newest' },
    { id: 'name-asc', field: 'name', order: 'asc', label: 'Campaign Name: A → Z' },
    { id: 'name-desc', field: 'name', order: 'desc', label: 'Campaign Name: Z → A' },
    { id: 'status-asc', field: 'status', order: 'asc', label: 'Status: Active First' },
    { id: 'status-desc', field: 'status', order: 'desc', label: 'Status: Draft First' },
    { id: 'delivery-desc', field: 'delivery', order: 'desc', label: 'Delivery: Highest % First' },
    { id: 'delivery-asc', field: 'delivery', order: 'asc', label: 'Delivery: Lowest % First' },
    { id: 'recipients-desc', field: 'recipients', order: 'desc', label: 'Recipients: Most First' },
    { id: 'recipients-asc', field: 'recipients', order: 'asc', label: 'Recipients: Fewest First' },
  ], []);

  const currentSortLabel = useMemo(() => {
    const match = sortOptions.find(o => o.field === sortBy && o.order === sortOrder);
    return match ? match.label : 'Created: Newest';
  }, [sortOptions, sortBy, sortOrder]);

  const handleHeaderSort = useCallback((field) => {
    if (sortBy === field) {
      setSortOrder(prev => prev === 'asc' ? 'desc' : 'asc');
    } else {
      setSortBy(field);
      setSortOrder(field === 'name' ? 'asc' : 'desc');
    }
    setPage(1);
  }, [sortBy, setSortBy, setSortOrder, setPage]);

  // ── Campaign Core State ───────────────────────────────────────────────────────
  const [activeCampaignId, setActiveCampaignId] = useSessionState('camp_activeId', null);
  const [campaignName, setCampaignName] = useState('New Campaign');
  const [senderAccountId, setSenderAccountId] = useState(null);
  const [sendError, setSendError] = useState(null);
  const [fromEmail, setFromEmail] = useState('');
  // ── CC / BCC Outlook-Style Chip Entry & Clean Memory ────────────────────────
  const DEFAULT_INITIAL_CC = 'yatin@technovion.com';

  const extractValidEmail = useCallback((rawToken) => {
    const trimmed = String(rawToken || '').trim();
    if (!trimmed) return null;
    const angleMatch = trimmed.match(/<([^>]+)>/);
    const candidate = (angleMatch ? angleMatch[1] : trimmed).trim().toLowerCase();
    if (!/^[^\s@]+@[^\s@]+\.[a-z]{2,12}$/i.test(candidate)) return null;
    // Reject obvious mid-typing repeated-letter TLD typos like .coma / .comaa
    if (/\.com[a-z]+$/i.test(candidate)) return null;
    return candidate;
  }, []);

  const parseEmailList = useCallback((rawStr) => {
    const seen = new Set();
    const out = [];
    for (const part of String(rawStr || '').split(/[,;\s]+/)) {
      const clean = extractValidEmail(part);
      if (clean && !seen.has(clean)) {
        seen.add(clean);
        out.push(clean);
      }
    }
    return out;
  }, [extractValidEmail]);

  const [showCc, setShowCc] = useState(() => {
    try {
      return localStorage.getItem('talentops_show_cc') !== 'false';
    } catch {
      return true;
    }
  });

  const [cc, setCc] = useState(() => {
    try {
      const saved = localStorage.getItem('talentops_saved_cc');
      if (saved === null) return DEFAULT_INITIAL_CC;
      const cleaned = saved
        .split(/[,;\s]+/)
        .map((t) => {
          const m = t.trim().match(/<([^>]+)>/);
          return (m ? m[1] : t).trim().toLowerCase();
        })
        .filter((e) => /^[^\s@]+@[^\s@]+\.[a-z]{2,12}$/i.test(e) && !/\.com[a-z]+$/i.test(e));
      return Array.from(new Set(cleaned)).join(', ');
    } catch {
      return DEFAULT_INITIAL_CC;
    }
  });
  const [ccInput, setCcInput] = useState('');

  const [ccHistory, setCcHistory] = useState(() => {
    try {
      const parsed = JSON.parse(localStorage.getItem('talentops_cc_history') || 'null');
      if (Array.isArray(parsed)) {
        const cleaned = Array.from(new Set(
          parsed
            .map((e) => String(e || '').trim().toLowerCase())
            .filter((e) => /^[^\s@]+@[^\s@]+\.[a-z]{2,12}$/i.test(e) && !/\.com[a-z]+$/i.test(e))
        ));
        localStorage.setItem('talentops_cc_history', JSON.stringify(cleaned.length ? cleaned : [DEFAULT_INITIAL_CC]));
        if (cleaned.length > 0) return cleaned;
      }
      return [DEFAULT_INITIAL_CC];
    } catch {
      return [DEFAULT_INITIAL_CC];
    }
  });

  const ccEmails = useMemo(() => parseEmailList(cc), [cc, parseEmailList]);

  const setCcList = useCallback((emails, rememberNew = false) => {
    const unique = Array.from(new Set(emails.map((e) => e.toLowerCase())));
    const serialized = unique.join(', ');
    setCc(serialized);
    try {
      localStorage.setItem('talentops_saved_cc', serialized);
      if (rememberNew && unique.length > 0) {
        setCcHistory((prev) => {
          const merged = Array.from(new Set([...unique, ...prev])).slice(0, 8);
          localStorage.setItem('talentops_cc_history', JSON.stringify(merged));
          return merged;
        });
      }
    } catch (e) {
      console.warn('Could not persist CC memory:', e);
    }
  }, []);

  const commitCcTokens = useCallback((rawText) => {
    const parts = String(rawText || '').split(/[,;\s]+/).filter(Boolean);
    if (parts.length === 0) return false;
    const validToAdd = [];
    const invalidParts = [];
    for (const part of parts) {
      const clean = extractValidEmail(part);
      if (clean) validToAdd.push(clean);
      else invalidParts.push(part);
    }
    if (validToAdd.length > 0) {
      setCcList([...ccEmails, ...validToAdd], true);
      setCcInput(invalidParts.join(' '));
      return true;
    }
    return false;
  }, [ccEmails, extractValidEmail, setCcList]);

  const removeCcEmail = useCallback((emailToRemove) => {
    setCcList(ccEmails.filter((e) => e !== emailToRemove.toLowerCase()), false);
  }, [ccEmails, setCcList]);

  const [bcc, setBcc] = useState('');
  const [bccInput, setBccInput] = useState('');
  const [showBcc, setShowBcc] = useState(false);
  const bccEmails = useMemo(() => parseEmailList(bcc), [bcc, parseEmailList]);

  const commitBccTokens = useCallback((rawText) => {
    const parts = String(rawText || '').split(/[,;\s]+/).filter(Boolean);
    if (parts.length === 0) return false;
    const validToAdd = [];
    const invalidParts = [];
    for (const part of parts) {
      const clean = extractValidEmail(part);
      if (clean) validToAdd.push(clean);
      else invalidParts.push(part);
    }
    if (validToAdd.length > 0) {
      const unique = Array.from(new Set([...bccEmails, ...validToAdd]));
      setBcc(unique.join(', '));
      setBccInput(invalidParts.join(' '));
      return true;
    }
    return false;
  }, [bccEmails, extractValidEmail]);

  const removeBccEmail = useCallback((emailToRemove) => {
    setBcc(bccEmails.filter((e) => e !== emailToRemove.toLowerCase()).join(', '));
  }, [bccEmails]);
  const [subject, setSubject] = useState('');
  const [body, setBody] = useState('');
  const [signatureId, setSignatureId] = useState(null);
  const [validatedRecipients, setValidatedRecipients] = useState({ recipients: [], valid_count: 0 });
  const [isUserEditedName, setIsUserEditedName] = useState(false);

  // ── Auto-Detected Dominant Company ────────────────────────────────────────────
  const dominantCompany = useMemo(() => {
    return detectDominantCompany(validatedRecipients.recipients);
  }, [validatedRecipients.recipients]);

  useEffect(() => {
    if (dominantCompany && dominantCompany.companyName) {
      if (!isUserEditedName || !campaignName || campaignName.trim() === '' || campaignName === 'New Campaign' || campaignName === 'Draft') {
        setCampaignName(dominantCompany.companyName);
      }
    }
  }, [dominantCompany, isUserEditedName, campaignName]);

  // ── Accounts State ────────────────────────────────────────────────────────────
  const [accounts, setAccounts] = useState([]);
  const [showConnectionWizard, setShowConnectionWizard] = useState(false);
  const selectedAccount = useMemo(() => {
    return accounts.find(a => a.account_id === senderAccountId) || null;
  }, [accounts, senderAccountId]);

  // ── Readiness / Preflight State ──────────────────────────────────────────────
  const [preflightData, setPreflightData] = useState(null);
  const [preflightLoading, setPreflightLoading] = useState(false);
  const [showSafetyModal, setShowSafetyModal] = useState(false);
  const [safetyPreflightData, setSafetyPreflightData] = useState(null);
  const [checks, setChecks] = useState({
    sender: 'idle',
    recipients: 'idle',
    template: 'idle',
    bridge: 'idle',
  });

  // ── Modals ────────────────────────────────────────────────────────────────────
  const [showTemplateLibrary, setShowTemplateLibrary] = useState(false);
  const [showSequenceGenerator, setShowSequenceGenerator] = useState(false);
  const [showDomainHealth, setShowDomainHealth] = useState(false);

  // ── Autosave State ────────────────────────────────────────────────────────────
  const [lastSaved, setLastSaved] = useState(null);
  const [isSaving, setIsSaving] = useState(false);
  const savePromiseRef = useRef(null);

  // ── Send State ────────────────────────────────────────────────────────────────
  const [isSending, setIsSending] = useState(false);

  // ── Recipients panel collapsed on mobile ─────────────────────────────────────
  const [recipientsCollapsed, setRecipientsCollapsed] = useState(false);

  // ── Background preflight debounce ref ────────────────────────────────────────
  const preflightTimerRef = useRef(null);
  const validationTimerRef = useRef(null);

  // ── Powerhouse Outreach State: A/B Testing & Smart Timezone ──────────────────
  const [isABTest, setIsABTest] = useState(false);
  const [subjectB, setSubjectB] = useState('');
  const smartTimezone = true;

  const detectedVariables = useMemo(() => {
    const pattern = /\{\{\s*([a-zA-Z0-9_]+)\s*\}\}/g;
    const found = new Set();
    const allText = subject + ' ' + (isABTest ? subjectB : '') + ' ' + body;
    for (const match of allText.matchAll(pattern)) {
      found.add(match[1]);
    }
    return Array.from(found);
  }, [subject, subjectB, isABTest, body]);

  // ─────────────────────────────────────────────────────────────────────────────
  // List query
  // ─────────────────────────────────────────────────────────────────────────────
  useEffect(() => {
    const t = setTimeout(() => setDebouncedSearchQuery(searchQuery), 300);
    return () => clearTimeout(t);
  }, [searchQuery]);

  const getInitialCampaigns = useCallback(() => {
    try {
      const raw = sessionStorage.getItem('camp_cached_list');
      if (raw) return JSON.parse(raw);
    } catch {}
    return undefined;
  }, []);

  const { data: queryData, isLoading: loading, error: campaignsError, refetch } = useQuery({
    queryKey: ['campaigns', debouncedSearchQuery, statusFilter, showTest, page, limit, sortBy, sortOrder],
    queryFn: async () => {
      const params = new URLSearchParams({ page: page.toString(), limit: limit.toString() });
      if (debouncedSearchQuery) params.append('search', debouncedSearchQuery);
      if (statusFilter && statusFilter !== 'all') params.append('status', statusFilter);
      if (!showTest) params.append('is_test', 'false');
      if (sortBy) params.append('sort_by', sortBy);
      if (sortOrder) params.append('sort_order', sortOrder);
      const res = await api.get(`/campaigns?${params.toString()}`);
      if (res?.data && !debouncedSearchQuery && statusFilter === 'all' && page === 1 && sortBy === 'created_at' && sortOrder === 'desc') {
        try { sessionStorage.setItem('camp_cached_list', JSON.stringify(res.data)); } catch {}
      }
      return res.data;
    },
    initialData: (!debouncedSearchQuery && statusFilter === 'all' && page === 1 && sortBy === 'created_at' && sortOrder === 'desc') ? getInitialCampaigns : undefined,
    enabled: view === 'list',
    refetchInterval: view === 'list' ? 30000 : false,
    staleTime: 30000,
    refetchOnWindowFocus: true,
    retry: 1,
  });

  const rawCampaigns = useMemo(() => Array.isArray(queryData) ? queryData : queryData?.items || [], [queryData]);
  const totalPages = useMemo(() => queryData?.pages || 1, [queryData]);

  const sortedCampaigns = useMemo(() => {
    if (!rawCampaigns || rawCampaigns.length === 0) return [];
    const list = [...rawCampaigns];
    return list.sort((a, b) => {
      let valA, valB;
      if (sortBy === 'name') {
        valA = (a.name || '').toLowerCase();
        valB = (b.name || '').toLowerCase();
        return sortOrder === 'asc' ? valA.localeCompare(valB) : valB.localeCompare(valA);
      } else if (sortBy === 'status') {
        valA = (a.status || '').toLowerCase();
        valB = (b.status || '').toLowerCase();
        return sortOrder === 'asc' ? valA.localeCompare(valB) : valB.localeCompare(valA);
      } else if (sortBy === 'delivery') {
        valA = Number(a.stats?.progress_percent ?? (a.stats?.total ? (a.stats.sent / a.stats.total * 100) : 0));
        valB = Number(b.stats?.progress_percent ?? (b.stats?.total ? (b.stats.sent / b.stats.total * 100) : 0));
        return sortOrder === 'asc' ? valA - valB : valB - valA;
      } else if (sortBy === 'recipients') {
        valA = Number(a.stats?.total || 0);
        valB = Number(b.stats?.total || 0);
        return sortOrder === 'asc' ? valA - valB : valB - valA;
      } else { // created_at
        valA = new Date(a.created_at || 0).getTime();
        valB = new Date(b.created_at || 0).getTime();
        return sortOrder === 'asc' ? valA - valB : valB - valA;
      }
    });
  }, [rawCampaigns, sortBy, sortOrder]);

  const kpis = useMemo(() => {
    let active = 0, sent = 0, failures = 0;
    const counts = { all: 0, draft: 0, active: 0, paused: 0, completed: 0, failed: 0 };
    rawCampaigns.forEach(c => {
      if (c.status === 'active') active++;
      sent += (c.stats?.sent || 0);
      failures += (c.stats?.failed || 0);
      counts.all++;
      if (counts[c.status] !== undefined) counts[c.status]++;
    });
    return { total: rawCampaigns.length, active, sent, failures, counts };
  }, [rawCampaigns]);

  // ─────────────────────────────────────────────────────────────────────────────
  // Fetch accounts
  // ─────────────────────────────────────────────────────────────────────────────
  const fetchAccounts = useCallback(async () => {
    try {
      const res = await api.get('/accounts');
      const items = res.data.items || [];
      setAccounts(items);
      if (items.length > 0) {
        setSenderAccountId(prev => {
          if (prev && items.some(a => a.account_id === prev)) return prev;
          // Automatically pick a healthy connected non-shadow account first
          const isHealthy = (a) => a.status === 'connected' && a.health_status !== 'error' && !a.is_shadow_alias;
          const preferred =
            items.find(a => a.is_default && isHealthy(a)) ||
            items.find(a => isHealthy(a)) ||
            items.find(a => a.is_default) ||
            items.find(a => !a.is_shadow_alias) ||
            items[0];
          if (preferred) {
            setFromEmail(preferred.email_address);
            return preferred.account_id;
          }
          return prev;
        });
      }
    } catch {
      console.error('Failed to load accounts');
    }
  }, []);

  useEffect(() => {
    if (view === 'workspace') fetchAccounts();
  }, [view, fetchAccounts]);

  // ─────────────────────────────────────────────────────────────────────────────
  // Autosave (debounced 1.2s, only when campaign exists)
  // ─────────────────────────────────────────────────────────────────────────────
  const saveDraft = useCallback(async () => {
    if (savePromiseRef.current) return savePromiseRef.current;
    const doSave = async () => {
      setIsSaving(true);
      try {
        let cid = activeCampaignId;
        if (cid) {
          await api.put(`/campaigns/${cid}`, {
            name: campaignName,
            from_email: fromEmail,
            signature_id: signatureId,
            sender_account_id: senderAccountId,
            cc: cc.trim() || null,
            bcc: bcc.trim() || null,
          });
        } else {
          const res = await api.post('/campaigns', {
            name: campaignName,
            from_email: fromEmail,
            status: 'draft',
            signature_id: signatureId,
            sender_account_id: senderAccountId,
            cc: cc.trim() || null,
            bcc: bcc.trim() || null,
          });
          cid = res.data.campaign_id;
          setActiveCampaignId(cid);
        }
        if (subject || body) {
          await api.post(`/campaigns/${cid}/templates`, { name: subject || 'Draft', subject: subject || '', body: body || '' });
        }
        setLastSaved(new Date());
        return cid;
      } catch {
        console.error('Draft save failed');
        return null;
      } finally {
        setIsSaving(false);
        savePromiseRef.current = null;
      }
    };
    savePromiseRef.current = doSave();
    return savePromiseRef.current;
  }, [activeCampaignId, campaignName, fromEmail, signatureId, senderAccountId, subject, body, cc, bcc, setActiveCampaignId]);

  useEffect(() => {
    if (view !== 'workspace' || workspaceMode !== 'compose') return;
    const timer = setTimeout(() => {
      if (activeCampaignId) {
        saveDraft();
        if (subject || body) setLastEmail(subject, body);
      }
    }, 1200);
    return () => clearTimeout(timer);
  }, [subject, body, cc, bcc, signatureId, senderAccountId, campaignName, view, workspaceMode, activeCampaignId, saveDraft]);

  // ─────────────────────────────────────────────────────────────────────────────
  // Live readiness checks (frontend-side, immediate)
  // ─────────────────────────────────────────────────────────────────────────────
  useEffect(() => {
    setChecks(prev => ({
      ...prev,
      sender: senderAccountId ? 'ok' : 'idle',
    }));
  }, [senderAccountId]);

  useEffect(() => {
    const count = validatedRecipients.valid_count || 0;
    setChecks(prev => ({
      ...prev,
      recipients: count > 0 ? 'ok' : 'idle',
    }));
  }, [validatedRecipients]);

  useEffect(() => {
    const hasContent = subject.trim().length > 0 && body.trim().length > 3;
    setChecks(prev => ({
      ...prev,
      template: hasContent ? 'ok' : 'idle',
    }));
  }, [subject, body]);

  // ─────────────────────────────────────────────────────────────────────────────
  // Background preflight — fires 2s after any critical state change
  // ─────────────────────────────────────────────────────────────────────────────
  const runPreflight = useCallback(async (campaignId) => {
    if (!campaignId) return;
    const validRecipients = validatedRecipients.recipients.filter(r => r.status === 'valid');
    if (!subject.trim() || !body.trim() || validRecipients.length === 0) return;

    setPreflightLoading(true);
    setChecks(prev => ({ ...prev, bridge: 'checking' }));
    try {
      const res = await api.post(`/campaigns/${campaignId}/prepare-preview`, {
        name: campaignName,
        from_email: fromEmail,
        signature_id: signatureId,
        subject: subject,
        body: body,
        recipients: validRecipients,
      });
      setPreflightData(res.data);
      setChecks(prev => ({
        ...prev,
        bridge: res.data.bridge_healthy ? 'ok' : 'warn',
      }));
      setLastSaved(new Date());
    } catch (e) {
      setPreflightData({ ready: false, errors: [{ code: 'API_ERROR', message: e.response?.data?.detail || 'Server error' }] });
    } finally {
      setPreflightLoading(false);
    }
  }, [validatedRecipients, subject, body, campaignName, fromEmail, signatureId]);

  // Trigger preflight when conditions are met
  useEffect(() => {
    if (view !== 'workspace' || workspaceMode !== 'compose') return;
    if (!senderAccountId || validatedRecipients.valid_count === 0 || !subject.trim() || !body.trim()) return;

    clearTimeout(preflightTimerRef.current);
    setPreflightData(null);

    preflightTimerRef.current = setTimeout(async () => {
      // Ensure campaign exists first
      let cid = activeCampaignId;
      if (!cid) {
        const saved = await saveDraft();
        cid = saved;
      }
      if (cid) runPreflight(cid);
    }, 2000);

    return () => clearTimeout(preflightTimerRef.current);
  }, [senderAccountId, validatedRecipients, subject, body, view, workspaceMode, activeCampaignId, runPreflight, saveDraft]);

  // Background recipient validation (debounced 800ms after recipients change)
  const lastValidatedCountRef = useRef(0);
  useEffect(() => {
    if (view !== 'workspace') return;
    const currentCount = validatedRecipients.recipients.length;
    // Only validate if new recipients were added
    if (currentCount <= lastValidatedCountRef.current || currentCount === 0) {
      lastValidatedCountRef.current = currentCount;
      return;
    }
    clearTimeout(validationTimerRef.current);
    validationTimerRef.current = setTimeout(async () => {
      // Only send newly-added emails for validation
      const newEmails = validatedRecipients.recipients
        .slice(lastValidatedCountRef.current)
        .map(r => r.email);
      if (newEmails.length === 0) return;
      try {
        const res = await api.post('/campaigns/validate-recipients', { emails: newEmails });
        const statusMap = new Map();
        (res.data.recipients || []).forEach(r => statusMap.set(r.email, r.status));
        const updated = validatedRecipients.recipients.map(r =>
          statusMap.has(r.email) ? { ...r, status: statusMap.get(r.email) } : r
        );
        setValidatedRecipients({ recipients: updated, valid_count: updated.filter(r => r.status === 'valid').length });
      } catch { /* silent */ }
      lastValidatedCountRef.current = currentCount;
    }, 800);
    return () => clearTimeout(validationTimerRef.current);
  }, [validatedRecipients.recipients, view]);

  // ─────────────────────────────────────────────────────────────────────────────
  // Workspace open/close helpers
  // ─────────────────────────────────────────────────────────────────────────────
  const startNewCampaign = useCallback((initialTemplate = null) => {
    const doStart = () => {
      sessionStorage.removeItem('campaignLaunchKey');
      setActiveCampaignId(null);
      setIsUserEditedName(false);
      setCampaignName(initialTemplate?.name || 'New Campaign');
      setSubject(initialTemplate?.subject || '');
      setBody(initialTemplate?.html_body || initialTemplate?.text_body || initialTemplate?.body || '');
      setSignatureId(null);
      setSenderAccountId(null);
      setFromEmail('');
      // Auto-populate remembered CC from memory and keep CC tab open
      try {
        const rememberedCc = localStorage.getItem('talentops_saved_cc');
        setCc(rememberedCc !== null ? rememberedCc : DEFAULT_INITIAL_CC);
      } catch {
        setCc(DEFAULT_INITIAL_CC);
      }
      setShowCc(true);
      setValidatedRecipients({ recipients: [], valid_count: 0 });
      setPreflightData(null);
      setChecks({ sender: 'idle', recipients: 'idle', template: (initialTemplate?.subject || initialTemplate?.body) ? 'ok' : 'idle', bridge: 'idle' });
      setWorkspaceMode('compose');
      setLastSaved(null);
      setView('workspace');
    };

    doStart();
  }, [setActiveCampaignId, setView, setWorkspaceMode, DEFAULT_INITIAL_CC]);

  const loadCampaign = useCallback(async (id) => {
    try {
      const res = await api.get(`/campaigns/${id}?include_recruiters=true`);
      const c = res.data;
      setActiveCampaignId(c.campaign_id);
      setCampaignName(c.name);
      setIsUserEditedName(Boolean(c.name && c.name !== 'New Campaign' && c.name.trim() !== ''));
      setFromEmail(c.from_email || '');
      setSenderAccountId(c.sender_account_id || null);
      setSignatureId(c.signature_id || null);
      const campMeta = c.metadata || {};
      if (campMeta.cc) {
        setCc(campMeta.cc);
      } else {
        try {
          const rememberedCc = localStorage.getItem('talentops_saved_cc');
          setCc(rememberedCc !== null ? rememberedCc : DEFAULT_INITIAL_CC);
        } catch {
          setCc(DEFAULT_INITIAL_CC);
        }
      }
      setShowCc(true); // Always keep CC tab open
      if (campMeta.bcc) {
        setBcc(campMeta.bcc);
        setShowBcc(true);
      } else {
        setBcc('');
        setShowBcc(false);
      }
      if (c.templates?.length > 0) {
        setSubject(c.templates[0].subject || '');
        setBody(c.templates[0].body || '');
      } else {
        setSubject(''); setBody('');
      }
      if (c.campaign_recruiters) {
        const loaded = c.campaign_recruiters.map(cr => ({ email: cr.recruiter_email, name: cr.recruiter_name || '', recruiter_id: cr.recruiter_id, status: 'valid' }));
        setValidatedRecipients({ recipients: loaded, valid_count: loaded.length });
      }
      setPreflightData(null);
      setChecks({ sender: c.sender_account_id ? 'ok' : 'idle', recipients: 'idle', template: 'idle', bridge: 'idle' });
      setWorkspaceMode(c.status === 'queued' || c.status === 'active' || c.status === 'paused' || c.status === 'completed' ? 'sending' : 'compose');
      setView('workspace');
    } catch {
      toast.error('Failed to load campaign');
    }
  }, [setActiveCampaignId, setView, setWorkspaceMode]);

  const resendCampaign = useCallback(async (id) => {
    try {
      const res = await api.get(`/campaigns/${id}?include_recruiters=true`);
      const c = res.data;
      // Start a brand-new campaign cycle so past sending ledger is preserved
      sessionStorage.removeItem('campaignLaunchKey');
      setActiveCampaignId(null);
      setCampaignName(c.name ? `${c.name} (Resend)` : 'New Campaign');
      setIsUserEditedName(false);
      setFromEmail(c.from_email || '');
      setSenderAccountId(c.sender_account_id || null);
      setSignatureId(c.signature_id || null);
      
      const campMeta = c.metadata || {};
      if (campMeta.cc) {
        setCc(campMeta.cc);
      } else {
        try {
          const rememberedCc = localStorage.getItem('talentops_saved_cc');
          setCc(rememberedCc !== null ? rememberedCc : DEFAULT_INITIAL_CC);
        } catch {
          setCc(DEFAULT_INITIAL_CC);
        }
      }
      setShowCc(true);
      
      if (campMeta.bcc) {
        setBcc(campMeta.bcc);
        setShowBcc(true);
      } else {
        setBcc('');
        setShowBcc(false);
      }

      if (c.templates?.length > 0) {
        setSubject(c.templates[0].subject || '');
        setBody(c.templates[0].body || '');
      } else {
        setSubject(''); setBody('');
      }

      const validRecs = (c.campaign_recruiters || [])
        .map(cr => ({
          email: cr.recruiter_email,
          name: cr.recruiter_name || '',
          recruiter_id: cr.recruiter_id,
          status: 'valid'
        }))
        .filter(r => r.email && !r.email.includes('@noemail') && !r.email.includes('@unknown'));

      setValidatedRecipients({ recipients: validRecs, valid_count: validRecs.length });
      setPreflightData(null);
      setChecks({
        sender: c.sender_account_id ? 'ok' : 'idle',
        recipients: validRecs.length > 0 ? 'ok' : 'idle',
        template: (c.templates?.[0]?.subject || c.templates?.[0]?.body) ? 'ok' : 'idle',
        bridge: 'idle'
      });

      // ALWAYS open into 'compose' mode so the user can immediately review & send!
      setWorkspaceMode('compose');
      setView('workspace');
      toast.success(`Reopened "${c.name}" with ${validRecs.length} recipients ready to send!`, {
        icon: '⚡',
        duration: 4000
      });
    } catch (e) {
      console.error('Failed to reopen campaign:', e);
      toast.error('Failed to reopen campaign for resend');
    }
  }, [setActiveCampaignId, setView, setWorkspaceMode, DEFAULT_INITIAL_CC]);

  const reuseTemplateOnly = useCallback(async (id) => {
    try {
      const res = await api.get(`/campaigns/${id}?include_recruiters=false`);
      const c = res.data;
      sessionStorage.removeItem('campaignLaunchKey');
      setActiveCampaignId(null);
      setCampaignName('New Campaign');
      setIsUserEditedName(false);
      setFromEmail(c.from_email || '');
      setSenderAccountId(c.sender_account_id || null);
      setSignatureId(c.signature_id || null);

      const campMeta = c.metadata || {};
      if (campMeta.cc) setCc(campMeta.cc);
      setShowCc(true);

      if (c.templates?.length > 0) {
        setSubject(c.templates[0].subject || '');
        setBody(c.templates[0].body || '');
      }

      // Empty recipients so they can paste a fresh list
      setValidatedRecipients({ recipients: [], valid_count: 0 });
      setPreflightData(null);
      setWorkspaceMode('compose');
      setView('workspace');
      toast.success('Email template loaded! Paste your new recipients on the right.', { icon: '📋' });
    } catch {
      toast.error('Failed to load template');
    }
  }, [setActiveCampaignId, setView, setWorkspaceMode]);

  // ─────────────────────────────────────────────────────────────────────────────
  // Send campaign & Pre-Flight Deliverability Gate
  // ─────────────────────────────────────────────────────────────────────────────
  const handleSend = useCallback(async () => {
    if (isSending) return;
    setSendError(null);

    const hasConnectedAccount = Boolean(
      senderAccountId &&
      selectedAccount &&
      !selectedAccount.is_shadow_alias &&
      !['needs_reauth', 'expired', 'disconnected'].includes(selectedAccount.status)
    );
    if (!hasConnectedAccount) {
      toast.error('Mail is not connected. Please connect a Gmail or Outlook account before sending.');
      return;
    }
    if (!subject.trim()) {
      toast.error('Subject line is missing. Please enter a subject line before sending.');
      return;
    }
    if (!body.trim() || body.trim().length <= 3) {
      toast.error('Email message body cannot be empty.');
      return;
    }

    setIsSending(true);
    try {
      const validRecipients = validatedRecipients.recipients.filter(r =>
        r.status === 'valid' &&
        r.email &&
        r.email.trim() &&
        !r.email.includes('@noemail') &&
        !r.email.includes('@unknown')
      );
      if (validRecipients.length === 0) {
        toast.error('No recipients have a deliverable email address. Add recipients with a verified email.');
        setIsSending(false);
        return;
      }

      const pendingCc = extractValidEmail(ccInput);
      const finalCc = pendingCc ? Array.from(new Set([...ccEmails, pendingCc])).join(', ') : cc.trim();
      const pendingBcc = extractValidEmail(bccInput);
      const finalBcc = pendingBcc ? Array.from(new Set([...bccEmails, pendingBcc])).join(', ') : bcc.trim();

      // Single ultra-fast fire-and-forget launch call (<100ms)
      const res = await submitLaunch({
        campaign_id: activeCampaignId || null,
        name: campaignName || 'New Campaign',
        from_email: fromEmail,
        sender_account_id: senderAccountId,
        signature_id: signatureId,
        cc: finalCc || undefined,
        bcc: finalBcc || undefined,
        subject: subject,
        body: body,
        recipients: validRecipients,
        ab_test: (isABTest && subjectB.trim()) ? {
          enabled: true,
          variant_b_subject: subjectB,
          variant_b_body: body,
          test_sample_percent: 20
        } : null,
        smart_timezone: smartTimezone,
        exclude_risky: true
      });

      const launchedCid = res.data.campaign_id;
      if (launchedCid) {
        setActiveCampaignId(launchedCid);
        sessionStorage.removeItem('campaignLaunchKey');
      }
      
      // Instantly transition to the live sending workspace screen!
      setWorkspaceMode('sending');
      toast.success('Campaign queued.');
    } catch (e) {
      const errDetail = e.response?.data?.detail || 'Failed to launch campaign';
      setShowSafetyModal(false);
      if (errDetail.includes('attention')) {
        setSendError(errDetail);
      }
      toast.error(errDetail);
    } finally {
      setIsSending(false);
    }
  }, [activeCampaignId, isSending, validatedRecipients, campaignName, fromEmail, senderAccountId, selectedAccount, signatureId, cc, ccEmails, ccInput, bcc, bccEmails, bccInput, extractValidEmail, subject, subjectB, isABTest, smartTimezone, body, setActiveCampaignId, setWorkspaceMode]);

  const handleConfirmLaunch = useCallback(async ({ excludeRisky }) => {
    if (isSending) return;
    setIsSending(true);
    try {
      const validRecipients = validatedRecipients.recipients.filter(r =>
        r.status === 'valid' &&
        r.email &&
        r.email.trim() &&
        !r.email.includes('@noemail') &&
        !r.email.includes('@unknown')
      );
      const res = await submitLaunch({
        campaign_id: activeCampaignId || null,
        name: campaignName || 'New Campaign',
        from_email: fromEmail,
        sender_account_id: senderAccountId,
        signature_id: signatureId,
        cc: cc.trim() || undefined,
        bcc: bcc.trim() || undefined,
        subject: subject,
        body: body,
        recipients: validRecipients,
        ab_test: (isABTest && subjectB.trim()) ? {
          enabled: true,
          variant_b_subject: subjectB,
          variant_b_body: body,
          test_sample_percent: 20
        } : null,
        smart_timezone: smartTimezone,
        exclude_risky: !!excludeRisky
      });

      const launchedCid = res.data.campaign_id;
      if (launchedCid) {
        setActiveCampaignId(launchedCid);
        sessionStorage.removeItem('campaignLaunchKey');
      }

      setShowSafetyModal(false);
      setWorkspaceMode('sending');
      toast.success('Campaign queued.');
    } catch (e) {
      const errDetail = e.response?.data?.detail || 'Failed to launch campaign';
      setShowSafetyModal(false);
      if (errDetail.includes('attention')) {
        setSendError(errDetail);
      }
      toast.error(errDetail);
    } finally {
      setIsSending(false);
    }
  }, [activeCampaignId, isSending, validatedRecipients, campaignName, fromEmail, senderAccountId, selectedAccount, signatureId, cc, ccEmails, ccInput, bcc, bccEmails, bccInput, extractValidEmail, subject, subjectB, isABTest, smartTimezone, body, setActiveCampaignId, setWorkspaceMode]);

  const notifiedCampaignsRef = useRef(new Set());
  const handleProgressStatusChange = useCallback((newStatus, oldStatus) => {
    if (newStatus === 'completed' && oldStatus && oldStatus !== 'completed') {
      const campId = activeCampaignId || 'current';
      if (!notifiedCampaignsRef.current.has(campId)) {
        notifiedCampaignsRef.current.add(campId);
        toast.success('Campaign completely delivered!', {
          id: `campaign-completed-toast-${campId}`,
          duration: 4000
        });
      }
    }
  }, [activeCampaignId]);

  // ─────────────────────────────────────────────────────────────────────────────
  // List actions
  // ─────────────────────────────────────────────────────────────────────────────
  const toggleSelection = useCallback((id) => {
    setSelectedIds(prev => { const n = new Set(prev); n.has(id) ? n.delete(id) : n.add(id); return n; });
  }, []);

  const toggleAll = useCallback(() => {
    setSelectedIds(prev => prev.size === sortedCampaigns.length ? new Set() : new Set(sortedCampaigns.map(c => c.campaign_id)));
  }, [sortedCampaigns]);

  const handleBulkAction = useCallback(async (action) => {
    if (selectedIds.size === 0) return;
    if (!window.confirm(`Are you sure you want to ${action} ${selectedIds.size} campaigns?`)) return;
    try {
      await Promise.all(Array.from(selectedIds).map(id => {
        if (action === 'delete') return api.delete(`/campaigns/${id}`);
        if (action === 'archive') return api.put(`/campaigns/${id}/archive`);
        if (action === 'duplicate') return api.post(`/campaigns/${id}/duplicate`);
        return Promise.resolve();
      }));
      toast.success(`Bulk ${action} successful`);
      setSelectedIds(new Set());
      refetch();
    } catch { toast.error(`Some actions failed`); }
  }, [selectedIds, refetch]);

  const deleteCampaign = async (id) => {
    if (!window.confirm('Delete this campaign?')) return;
    try { await api.delete(`/campaigns/${id}`); toast.success('Deleted'); refetch(); }
    catch { toast.error('Failed to delete'); }
  };
  const archiveCampaign = async (id) => {
    try { await api.put(`/campaigns/${id}/archive`); toast.success('Archived'); refetch(); }
    catch { toast.error('Failed to archive'); }
  };
  const toggleCampaignStatus = async (id, status) => {
    try {
      const action = status === 'active' ? 'pause' : 'resume';
      await api.post(`/campaigns/${id}/${action}`);
      toast.success(`Campaign ${action}d`);
      refetch();
    } catch { toast.error('Failed to change status'); }
  };
  const duplicateCampaign = async (id) => {
    try { await api.post(`/campaigns/${id}/duplicate`); toast.success('Duplicated'); refetch(); }
    catch { toast.error('Failed to duplicate'); }
  };
  const exportCSV = () => {
    const headers = ['ID', 'Name', 'Status', 'Created', 'Sent', 'Failed', 'Progress'];
    const rows = sortedCampaigns.map(c => [c.campaign_id, `"${c.name}"`, c.status, new Date(c.created_at).toLocaleDateString(), c.stats?.sent || 0, c.stats?.failed || 0, `${c.stats?.progress_percent || 0}%`]);
    const csv = [headers.join(','), ...rows.map(r => r.join(','))].join('\n');
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([csv], { type: 'text/csv' }));
    a.download = `campaigns_${Date.now()}.csv`;
    document.body.appendChild(a); a.click(); document.body.removeChild(a);
  };

  const handleTemplateImport = (template) => {
    setSubject(template.subject);
    setBody(template.html_body || template.text_body || '');
  };

  const handleSaveAsTemplate = () => {
    if (!subject || !body) { toast.error('Subject and body cannot be empty'); return; }
    saveTemplate({ name: campaignName + ' Template', subject, body });
    toast.success('Saved to Template Library');
  };

  // Send button readiness
  const localIsReady = Boolean(senderAccountId && validatedRecipients.valid_count > 0 && subject.trim().length > 0 && body.trim().length > 3);
  const sendLabel = isSending ? 'Starting...' : 'Send Campaign';

  // ─────────────────────────────────────────────────────────────────────────────
  // RENDER: List View
  // ─────────────────────────────────────────────────────────────────────────────
  if (view === 'list') {
    return (
      <div className="h-full bg-[var(--bg-page)] text-[var(--text-primary)] p-4 sm:p-6 flex flex-col gap-6 overflow-auto custom-scrollbar">

        {/* Header */}
        <div className="flex items-start justify-between flex-wrap gap-4">
          <div>
            <h1 style={{ fontSize: 28, fontWeight: 900, letterSpacing: '-0.02em', margin: 0 }}>Campaigns</h1>
            <p style={{ color: 'var(--text-secondary)', marginTop: 4, fontSize: 14 }}>Outbound email campaigns & delivery monitoring.</p>
          </div>
          <div className="flex items-center gap-3">
            <button onClick={() => setShowDomainHealth(true)} className="sylva-btn sylva-btn--glass sylva-btn--sm">
              <Activity size={14} /> Domain Health
            </button>
            <button onClick={() => setShowSequenceGenerator(true)} className="sylva-btn sylva-btn--glass sylva-btn--sm" style={{ color: 'var(--brand)', borderColor: 'var(--brand-border)' }}>
              <Zap size={14} /> Sequence
            </button>
            <button onClick={() => setShowTemplateLibrary(true)} className="sylva-btn sylva-btn--glass sylva-btn--sm">
              <Clock size={14} /> Templates
            </button>
            <button onFocus={warmEditor} onPointerEnter={warmEditor} onClick={() => startNewCampaign()} className="flex items-center gap-2 px-4 py-2 text-sm font-bold rounded-lg bg-[var(--text-primary)] text-[var(--main-bg)] hover:opacity-90 transition-opacity">
              <Plus size={16} /> New Campaign
            </button>
          </div>
        </div>

        {/* KPI Strip */}
        <div className="grid grid-cols-3 gap-4">
          {[
            { label: 'ACTIVE', value: kpis.active, color: 'var(--text-primary)' },
            { label: 'SENT', value: kpis.sent, color: 'var(--good)' },
            { label: 'FAILED', value: kpis.failures, color: kpis.failures > 0 ? 'var(--bad)' : 'var(--text-muted)' },
          ].map(k => (
            <div key={k.label} className="sylva-card" style={{ padding: '16px 20px' }}>
              <div style={{ fontSize: 10, fontWeight: 800, textTransform: 'uppercase', letterSpacing: '0.06em', color: 'var(--text-muted)' }}>{k.label}</div>
              <div style={{ fontSize: 36, fontWeight: 900, lineHeight: 1.1, marginTop: 6, color: k.color }}>{k.value}</div>
            </div>
          ))}
        </div>

        {/* ── Prominent Campaign Search Bar ── */}
        <div className="sylva-card p-4 flex flex-col gap-3">
          <div className="relative flex items-center">
            <Search className="absolute left-4 top-1/2 -translate-y-1/2 text-[var(--brand)] shrink-0" size={18} />
            <input
              ref={searchInputRef}
              type="text"
              placeholder="Search old campaigns by company (e.g. Entegee), recipient email, email subject, or campaign title..."
              value={searchQuery}
              onChange={e => {
                setSearchQuery(e.target.value);
                setPage(1);
              }}
              className="w-full bg-[var(--well)] border border-[var(--card-border)] focus:border-[var(--brand)] focus:ring-2 focus:ring-[var(--brand-bg)] rounded-xl pr-28 py-3 text-sm text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:outline-none transition-all"
              style={{ paddingLeft: 44 }}
            />
            {searchQuery && (
              <div className="absolute right-3.5 top-1/2 -translate-y-1/2 flex items-center gap-2">
                <span className="sylva-badge sylva-badge--lime">
                  {rawCampaigns.length} found
                </span>
                <button
                  type="button"
                  onClick={() => {
                    setSearchQuery('');
                    setPage(1);
                  }}
                  className="p-1 text-[var(--text-muted)] hover:text-[var(--text-primary)] hover:bg-[var(--hover-bg)] rounded-md transition-colors"
                  title="Clear search"
                >
                  <X size={15} />
                </button>
              </div>
            )}
          </div>

          {/* Quick Search Chips */}
          <div className="flex items-center gap-2 flex-wrap text-xs text-[var(--text-muted)]">
            <span className="font-bold text-[10px] uppercase tracking-wider text-[var(--text-muted)] flex items-center gap-1 shrink-0">
              <Sparkles size={11} className="text-[var(--brand)]" /> Quick Search:
            </span>
            {['Entegee', 'Elite Technical', 'Refactor Talent', 'Akkodis', 'Drafts'].map((chip) => {
              const isActive = searchQuery.toLowerCase() === chip.toLowerCase() || (chip === 'Drafts' && statusFilter === 'draft' && !searchQuery);
              return (
                <button
                  key={chip}
                  type="button"
                  onClick={() => {
                    if (chip === 'Drafts') {
                      setStatusFilter(statusFilter === 'draft' ? 'all' : 'draft');
                      setSearchQuery('');
                    } else {
                      setSearchQuery(searchQuery === chip ? '' : chip);
                      setStatusFilter('all');
                    }
                    setPage(1);
                  }}
                  className={`px-3 py-1 rounded-full text-xs font-semibold border transition-all cursor-pointer ${
                    isActive
                      ? 'bg-[var(--brand-bg)] text-[var(--brand)] border-[var(--brand-border)]'
                      : 'bg-[var(--well)] text-[var(--text-secondary)] hover:text-[var(--text-primary)] border-[var(--card-border)] hover:border-[var(--card-border-strong)]'
                  }`}
                >
                  {chip}
                </button>
              );
            })}
            {searchQuery && (
              <button
                type="button"
                onClick={() => {
                  setSearchQuery('');
                  setStatusFilter('all');
                  setPage(1);
                }}
                className="ml-auto text-xs text-red-400 hover:text-red-300 font-medium hover:underline cursor-pointer"
              >
                Reset Search
              </button>
            )}
          </div>
        </div>

        {/* Toolbar */}
        <div className="sylva-card" style={{ overflow: 'hidden' }}>
          <div style={{ padding: '12px 16px', borderBottom: '1px solid var(--card-border)', display: 'flex', flexWrap: 'wrap', gap: 12, alignItems: 'center', justifyContent: 'space-between' }}>
            {/* Status tabs */}
            <div className="flex items-center gap-1.5 overflow-x-auto custom-scrollbar hide-scrollbar">
              {['all', 'active', 'draft', 'paused', 'completed', 'failed'].map(s => (
                <button key={s} onClick={() => { setStatusFilter(s); setPage(1); }}
                  className={`flex items-center gap-1.5 px-3 py-1.5 rounded-full text-xs font-bold whitespace-nowrap transition-all ${statusFilter === s ? 'bg-[var(--accent)] text-[var(--on-accent)]' : 'bg-[var(--well)] text-[var(--text-primary)] hover:bg-[var(--well-2)]'}`}>
                  {s.charAt(0).toUpperCase() + s.slice(1)}
                  <span className={`px-1.5 py-0.5 rounded-full text-[10px] font-black ${statusFilter === s ? 'bg-black/15 text-[var(--on-accent)]' : 'bg-[var(--card-bg)] text-[var(--text-muted)]'}`}>{kpis.counts[s] ?? 0}</span>
                </button>
              ))}
            </div>
            {/* Controls */}
            <div className="flex items-center gap-2">
              <select value={limit} onChange={e => { setLimit(Number(e.target.value)); setPage(1); }} className="bg-[var(--well)] border border-[var(--card-border)] rounded-xl px-2.5 py-2 text-sm text-[var(--text-primary)] focus:outline-none">
                {[10, 20, 50].map(n => <option key={n} value={n}>{n}/page</option>)}
              </select>

              {/* Sort Dropdown Button */}
              <div className="relative" ref={sortDropdownRef}>
                <button
                  type="button"
                  onClick={() => setSortDropdownOpen(v => !v)}
                  className={`flex items-center gap-1.5 px-3 py-2 border rounded-lg text-sm font-medium transition-colors ${
                    sortDropdownOpen
                      ? 'bg-[var(--brand-bg)] border-[var(--brand-border)] text-[var(--brand)]'
                      : 'border-[var(--card-border)] text-[var(--text-primary)] hover:bg-[var(--hover-bg)]'
                  }`}
                  title="Sort Campaigns"
                >
                  <ArrowUpDown size={13} className="text-[var(--text-muted)]" />
                  <span className="text-xs font-semibold">{currentSortLabel.split(':')[0]}</span>
                  <ChevronDown size={13} className={`text-[var(--text-muted)] transition-transform duration-200 ${sortDropdownOpen ? 'rotate-180' : ''}`} />
                </button>

                <AnimatePresence>
                  {sortDropdownOpen && (
                    <motion.div
                      initial={{ opacity: 0, y: 4, scale: 0.98 }}
                      animate={{ opacity: 1, y: 0, scale: 1 }}
                      exit={{ opacity: 0, y: 4, scale: 0.98 }}
                      transition={{ duration: 0.12 }}
                      className="absolute right-0 mt-1.5 w-64 rounded-2xl border border-[var(--card-border)] bg-[var(--float)] shadow-2xl p-1.5 z-50 divide-y divide-[var(--card-border)]" style={{ boxShadow: 'var(--shadow-pop)' }}
                    >
                      <div className="px-2.5 py-1.5 text-[10px] font-black uppercase tracking-wider text-[var(--text-muted)]">
                        Sort Campaigns By
                      </div>
                      <div className="py-1 flex flex-col gap-0.5">
                        {sortOptions.map(opt => {
                          const isSelected = sortBy === opt.field && sortOrder === opt.order;
                          return (
                            <button
                              key={opt.id}
                              type="button"
                              onClick={() => {
                                setSortBy(opt.field);
                                setSortOrder(opt.order);
                                setPage(1);
                                setSortDropdownOpen(false);
                              }}
                              className={`flex items-center justify-between w-full px-2.5 py-1.5 rounded-lg text-xs font-medium transition-colors text-left ${
                                isSelected ? 'bg-[var(--brand-bg)] text-[var(--brand)] font-bold' : 'text-[var(--text-secondary)] hover:bg-[var(--hover-bg)] hover:text-[var(--text-primary)]'
                              }`}
                            >
                              <span>{opt.label}</span>
                              {isSelected && <Check size={12} className="text-[var(--brand)] shrink-0 ml-1.5" />}
                            </button>
                          );
                        })}
                      </div>
                    </motion.div>
                  )}
                </AnimatePresence>
              </div>

              <button type="button" onClick={exportCSV} className="sylva-btn sylva-btn--glass sylva-btn--sm">
                <Download size={13} /> Export
              </button>
              <button
                type="button"
                aria-label="Refresh campaigns"
                title="Refresh campaigns"
                onClick={() => refetch()}
                className="p-2 border border-[var(--card-border)] rounded-full text-[var(--text-muted)] hover:text-[var(--text-primary)] hover:bg-[var(--hover-bg)] transition-colors"
              >
                <RefreshCw size={14} />
              </button>
            </div>
          </div>

          {/* Bulk action bar */}
          <AnimatePresence>
            {selectedIds.size > 0 && (
              <motion.div initial={{ height: 0, opacity: 0 }} animate={{ height: 'auto', opacity: 1 }} exit={{ height: 0, opacity: 0 }}
                style={{ background: 'var(--table-header-bg)', borderBottom: '1px solid var(--card-border)', padding: '8px 16px', display: 'flex', alignItems: 'center', gap: 16 }}>
                <span style={{ fontSize: 12, fontWeight: 700, color: 'var(--text-primary)' }}>{selectedIds.size} selected</span>
                <button onClick={() => handleBulkAction('duplicate')} className="flex items-center gap-1 text-xs font-medium text-[var(--text-secondary)] hover:text-[var(--text-primary)]"><Copy size={13} /> Duplicate</button>
                <button onClick={() => handleBulkAction('archive')} className="flex items-center gap-1 text-xs font-medium text-[var(--text-secondary)] hover:text-[var(--text-primary)]"><Archive size={13} /> Archive</button>
                <button onClick={() => handleBulkAction('delete')} className="flex items-center gap-1 text-xs font-medium text-red-400 hover:text-red-300"><Trash2 size={13} /> Delete</button>
                <button onClick={() => setSelectedIds(new Set())} className="ml-auto text-[var(--text-muted)] hover:text-[var(--text-primary)]"><X size={14} /></button>
              </motion.div>
            )}
          </AnimatePresence>

          {/* Table */}
          {campaignsError && (
            <div style={{ padding: '16px 20px', background: 'color-mix(in oklab, var(--coral) 14%, transparent)', border: '1px solid color-mix(in oklab, var(--coral) 34%, transparent)', borderRadius: 12, color: 'var(--bad)', fontSize: 13, display: 'flex', alignItems: 'center', gap: 8, margin: '0 0 16px' }}>
              <AlertCircle style={{ width: 16, height: 16, flexShrink: 0 }} />
              <span>Failed to load campaigns. Please try again.</span>
              <button onClick={() => refetch()} style={{ marginLeft: 'auto', background: 'color-mix(in oklab, var(--coral) 20%, transparent)', border: '1px solid color-mix(in oklab, var(--coral) 38%, transparent)', color: 'var(--bad)', borderRadius: 8, padding: '4px 12px', cursor: 'pointer', fontSize: 12, fontWeight: 600 }}>Retry</button>
            </div>
          )}
          {loading && !queryData ? (
            <div className="flex justify-center items-center py-16"><Loader2 className="w-6 h-6 animate-spin text-[var(--text-muted)]" /></div>
          ) : sortedCampaigns.length === 0 ? (
            <div className="flex flex-col items-center justify-center py-16 gap-3">
              <Activity size={32} className="text-[var(--text-muted)] opacity-30" />
              <p className="text-[var(--text-muted)] text-sm">No campaigns found.</p>
              <button onFocus={warmEditor} onPointerEnter={warmEditor} onClick={() => startNewCampaign()} className="text-sm font-medium text-[var(--text-primary)] hover:underline">Create your first campaign</button>
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-sm border-collapse">
                <thead style={{ background: 'var(--table-header-bg)', fontSize: 10, fontWeight: 800, textTransform: 'uppercase', letterSpacing: '0.06em', color: 'var(--text-muted)', borderBottom: '1px solid var(--card-border)' }}>
                  <tr>
                    <th className="px-4 py-3 w-10"><input type="checkbox" checked={selectedIds.size > 0 && selectedIds.size === sortedCampaigns.length} ref={el => { if (el) el.indeterminate = selectedIds.size > 0 && selectedIds.size < sortedCampaigns.length; }} onChange={toggleAll} className="w-3.5 h-3.5 rounded" /></th>
                    <th
                      className="px-4 py-3 cursor-pointer select-none hover:text-[var(--text-primary)] transition-colors group"
                      onClick={() => handleHeaderSort('name')}
                      title="Sort by Campaign Name"
                    >
                      <div className="flex items-center gap-1.5">
                        <span>Campaign</span>
                        {sortBy === 'name' ? (
                          sortOrder === 'asc' ? <ArrowUp size={11} className="text-[var(--brand)]" /> : <ArrowDown size={11} className="text-[var(--brand)]" />
                        ) : (
                          <ArrowUpDown size={11} className="opacity-30 group-hover:opacity-75 transition-opacity" />
                        )}
                      </div>
                    </th>
                    <th
                      className="px-4 py-3 cursor-pointer select-none hover:text-[var(--text-primary)] transition-colors group"
                      onClick={() => handleHeaderSort('status')}
                      title="Sort by Status"
                    >
                      <div className="flex items-center gap-1.5">
                        <span>Status</span>
                        {sortBy === 'status' ? (
                          sortOrder === 'asc' ? <ArrowUp size={11} className="text-[var(--brand)]" /> : <ArrowDown size={11} className="text-[var(--brand)]" />
                        ) : (
                          <ArrowUpDown size={11} className="opacity-30 group-hover:opacity-75 transition-opacity" />
                        )}
                      </div>
                    </th>
                    <th
                      className="px-4 py-3 cursor-pointer select-none hover:text-[var(--text-primary)] transition-colors group"
                      onClick={() => handleHeaderSort('created_at')}
                      title="Sort by Created Date"
                    >
                      <div className="flex items-center gap-1.5">
                        <span>Created</span>
                        {sortBy === 'created_at' ? (
                          sortOrder === 'asc' ? <ArrowUp size={11} className="text-[var(--brand)]" /> : <ArrowDown size={11} className="text-[var(--brand)]" />
                        ) : (
                          <ArrowUpDown size={11} className="opacity-30 group-hover:opacity-75 transition-opacity" />
                        )}
                      </div>
                    </th>
                    <th
                      className="px-4 py-3 cursor-pointer select-none hover:text-[var(--text-primary)] transition-colors group"
                      onClick={() => handleHeaderSort('delivery')}
                      title="Sort by Delivery Rate"
                    >
                      <div className="flex items-center gap-1.5">
                        <span>Delivery</span>
                        {sortBy === 'delivery' ? (
                          sortOrder === 'asc' ? <ArrowUp size={11} className="text-[var(--brand)]" /> : <ArrowDown size={11} className="text-[var(--brand)]" />
                        ) : (
                          <ArrowUpDown size={11} className="opacity-30 group-hover:opacity-75 transition-opacity" />
                        )}
                      </div>
                    </th>
                    <th className="px-4 py-3 text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-white/5">
                  {sortedCampaigns.map(c => (
                    <CampaignRow
                      key={c.campaign_id}
                      campaign={c}
                      isSelected={selectedIds.has(c.campaign_id)}
                      onToggleSelection={toggleSelection}
                      onOpen={loadCampaign}
                      onResend={resendCampaign}
                      onReuseTemplate={reuseTemplateOnly}
                      onToggleStatus={toggleCampaignStatus}
                      onDuplicate={duplicateCampaign}
                      onArchive={archiveCampaign}
                      onDelete={deleteCampaign}
                    />
                  ))}
                </tbody>
              </table>
            </div>
          )}

          {/* Pagination */}
          <div style={{ padding: '10px 16px', borderTop: '1px solid var(--card-border)', display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
            <span style={{ fontSize: 12, color: 'var(--text-muted)', fontWeight: 600 }}>Page {page} of {totalPages}</span>
            <div className="flex gap-2">
              <button disabled={page === 1} onClick={() => setPage(p => Math.max(1, p - 1))} className="sylva-btn sylva-btn--glass sylva-btn--sm">Prev</button>
              <button disabled={page >= totalPages} onClick={() => setPage(p => Math.min(totalPages, p + 1))} className="sylva-btn sylva-btn--glass sylva-btn--sm">Next</button>
            </div>
          </div>
        </div>

        {/* Modals */}
        <React.Suspense fallback={null}>
          {showTemplateLibrary && (
            <TemplateLibraryModal isOpen onClose={() => setShowTemplateLibrary(false)} onImport={(t) => { startNewCampaign(t); setShowTemplateLibrary(false); }} />
          )}
          {showSequenceGenerator && (
            <SequenceGeneratorModal
              isOpen
              onClose={() => setShowSequenceGenerator(false)}
              onApplyTouch={(touch) => {
                startNewCampaign({ subject: touch.subject, body: touch.body });
                setShowSequenceGenerator(false);
              }}
            />
          )}
          {showDomainHealth && (
            <DomainHealthModal
              isOpen
              onClose={() => setShowDomainHealth(false)}
              initialDomain={fromEmail || 'talentops.ai'}
            />
          )}
        </React.Suspense>
      </div>
    );
  }

  // ─────────────────────────────────────────────────────────────────────────────
  // RENDER: Campaign Workspace (Single Page)
  // ─────────────────────────────────────────────────────────────────────────────
  return (
    <CampaignErrorBoundary onReset={() => setView('list')}>
      <div className="h-full bg-[var(--bg-page)] text-[var(--text-primary)] flex flex-col overflow-hidden">

      {/* ── Workspace Header ── */}
      <div style={{ padding: '8px 16px', borderBottom: '1px solid var(--card-border)', background: 'var(--panel-bg)', display: 'flex', alignItems: 'center', gap: 12, flexShrink: 0 }}>
        <button onClick={() => setView('list')} className="sylva-circle-btn" style={{ width: 32, height: 32 }} aria-label="Back to campaigns list">
          <ArrowLeft size={18} />
        </button>

        <div className="flex items-center gap-2">
          <input
            type="text"
            value={campaignName}
            onChange={e => {
              setCampaignName(e.target.value);
              setIsUserEditedName(true);
            }}
            className="bg-transparent text-base font-semibold text-[var(--text-primary)] border-none focus:outline-none focus:ring-1 focus:ring-[var(--brand)] rounded px-1.5 py-0.5"
            style={{ minWidth: 160, maxWidth: 280 }}
            placeholder="Campaign Name"
          />

          {dominantCompany && (
            <button
              type="button"
              onClick={() => {
                setCampaignName(dominantCompany.companyName);
                setIsUserEditedName(false);
                toast.success(`Campaign named '${dominantCompany.companyName}'`);
              }}
              className="flex items-center gap-1.5 px-2.5 py-1 rounded text-xs font-medium transition-all border cursor-pointer shrink-0"
              style={{
                background: campaignName === dominantCompany.companyName ? 'var(--brand-bg)' : 'var(--well)',
                borderColor: campaignName === dominantCompany.companyName ? 'rgba(228, 25, 55, 0.35)' : 'var(--card-border)',
                color: campaignName === dominantCompany.companyName ? 'var(--brand)' : 'var(--text-secondary)',
              }}
              title={`Dominant Company: ${dominantCompany.count} of ${dominantCompany.total} recipients (${dominantCompany.percentage}%) from ${dominantCompany.companyName}. Click to re-apply.`}
            >
              <Building2 size={12} />
              <span>{dominantCompany.companyName}</span>
              <span className="opacity-75 text-[11px]">({dominantCompany.count})</span>
            </button>
          )}
        </div>

        {/* Autosave indicator */}
        <div style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: 12, fontWeight: 500, color: 'var(--text-muted)', marginLeft: 4 }}>
          {isSaving ? (
            <><Loader2 size={12} className="animate-spin" /> Saving</>
          ) : lastSaved ? (
            <><CheckCircle2 size={12} style={{ color: 'var(--good)' }} /> Saved {lastSaved.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}</>
          ) : (
            <><Clock size={12} /> Unsaved</>
          )}
        </div>

        <div className="ml-auto flex items-center gap-2">
          <button
            onClick={handleSend}
            disabled={isSending}
            style={{
              display: 'flex',
              alignItems: 'center',
              gap: 6,
              padding: '6px 16px',
              borderRadius: 6,
              fontSize: 13.5,
              fontWeight: 600,
              cursor: isSending ? 'not-allowed' : 'pointer',
              background: localIsReady ? 'var(--accent)' : 'var(--well-2)',
              color: localIsReady ? 'var(--on-accent)' : 'var(--text-muted)',
              border: localIsReady ? '1px solid transparent' : '1px solid var(--card-border)',
              boxShadow: localIsReady ? '0 1px 3px rgba(228, 25, 55, 0.35)' : 'none',
              transition: 'all 0.15s ease',
              marginLeft: 6,
            }}
          >
            {isSending ? <Loader2 size={14} className="animate-spin" /> : <Zap size={14} />}
            {sendLabel}
          </button>
        </div>
      </div>

      {/* ── Main workspace body ── */}
      <div className="flex-1 overflow-hidden flex" style={{ minHeight: 0 }}>

        {workspaceMode === 'compose' ? (
          // ──────────────────────────────────────────────────────────────────────
          // COMPOSE MODE: 60/40 split
          // ──────────────────────────────────────────────────────────────────────
          <>
            {/* LEFT: Email Composer (60%) */}
            <div style={{ flex: '0 0 60%', display: 'flex', flexDirection: 'column', borderRight: '1px solid var(--card-border)', overflow: 'hidden' }}
              className="workspace-composer">
              <div style={{ flex: 1, overflowY: 'auto', padding: 20, display: 'flex', flexDirection: 'column', gap: 12 }} className="custom-scrollbar">

                {/* FROM selector */}
                <div>
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 6 }}>
                    <label style={{ fontSize: 13, fontWeight: 500, color: 'var(--text-secondary)', display: 'inline-flex', alignItems: 'center', gap: 7 }}>
                      <span
                        title={
                          selectedAccount && !selectedAccount.is_shadow_alias && !['needs_reauth', 'expired', 'disconnected'].includes(selectedAccount.status)
                            ? 'Mail connected'
                            : 'Mail not connected'
                        }
                        style={{
                          width: 8,
                          height: 8,
                          borderRadius: '50%',
                          display: 'inline-block',
                          background:
                            selectedAccount && !selectedAccount.is_shadow_alias && !['needs_reauth', 'expired', 'disconnected'].includes(selectedAccount.status)
                              ? '#22c55e'
                              : '#ef4444',
                          boxShadow:
                            selectedAccount && !selectedAccount.is_shadow_alias && !['needs_reauth', 'expired', 'disconnected'].includes(selectedAccount.status)
                              ? '0 0 6px rgba(34, 197, 94, 0.65)'
                              : '0 0 6px rgba(239, 68, 68, 0.65)',
                        }}
                      />
                      From (Sending Account)
                    </label>
                    {selectedAccount && (
                      <span style={{
                        fontSize: 12,
                        fontWeight: 500,
                        color: selectedAccount.is_shadow_alias
                          ? 'var(--bad)'
                          : ['needs_reauth', 'expired', 'disconnected'].includes(selectedAccount.status)
                            ? '#f59e0b'
                            : 'var(--text-primary)',
                        display: 'flex',
                        alignItems: 'center',
                        gap: 4
                      }}>
                        {selectedAccount.is_shadow_alias ? (
                          <>
                            <AlertCircle size={13} /> Personal Alias Detected
                          </>
                        ) : ['needs_reauth', 'expired', 'disconnected'].includes(selectedAccount.status) ? (
                          <>
                            <AlertCircle size={13} /> Authorization Expired — Reconnect Required
                          </>
                        ) : (
                          <>
                            <ShieldCheck size={13} /> Official Verified Sender
                          </>
                        )}
                      </span>
                    )}
                  </div>
                  <div style={{ display: 'flex', gap: 8 }}>
                    {accounts.length > 0 ? (
                      <select
                        value={senderAccountId || ''}
                        onChange={e => {
                          const acc = accounts.find(a => a.account_id === Number(e.target.value));
                          if (acc) { setSenderAccountId(acc.account_id); setFromEmail(acc.email_address); setSendError(''); }
                        }}
                        style={{
                          flex: 1,
                          background: 'var(--bg-surface)',
                          border: selectedAccount?.is_shadow_alias
                            ? '1px solid rgba(239, 68, 68, 0.4)'
                            : ['needs_reauth', 'expired', 'disconnected'].includes(selectedAccount?.status)
                              ? '1px solid rgba(245, 158, 11, 0.55)'
                              : '1px solid var(--card-border)',
                          borderRadius: 6,
                          padding: '8px 12px',
                          minHeight: 40,
                          fontSize: 14,
                          color: 'var(--text-primary)',
                          outline: 'none'
                        }}>
                        <option value="">Select official sending account…</option>
                        {accounts.map(acc => {
                          const label = acc.display_name 
                            ? `${acc.display_name} <${acc.email_address}>`
                            : acc.email_address;
                          const tag = acc.is_shadow_alias 
                            ? '⚠️ Bot-like Alias' 
                            : acc.provider === 'google' 
                              ? 'Google / Gmail' 
                              : acc.provider.toUpperCase();
                          const needsReauth = ['needs_reauth', 'expired', 'disconnected'].includes(acc.status);
                          return (
                            <option key={acc.account_id} value={acc.account_id}>
                              {label} ({tag}){acc.is_default ? ' ★ Default' : ''}{needsReauth ? ' — ⚠️ Needs Reconnect' : ''}
                            </option>
                          );
                        })}
                      </select>
                    ) : (
                      <div style={{ flex: 1, display: 'flex', alignItems: 'center', gap: 10, background: 'var(--bg-surface)', border: '1px solid var(--card-border)', borderRadius: 6, padding: '8px 12px', minHeight: 40 }}>
                        <Mail size={15} style={{ color: 'var(--text-muted)' }} />
                        <span style={{ fontSize: 13.5, color: 'var(--text-muted)', flex: 1 }}>No sending accounts connected</span>
                        <button onClick={() => setShowConnectionWizard(true)} style={{ fontSize: 12.5, fontWeight: 600, color: 'var(--text-primary)', background: 'var(--bg-elevated)', border: '1px solid var(--card-border)', borderRadius: 4, padding: '4px 10px', cursor: 'pointer' }}>Connect</button>
                      </div>
                    )}
                  </div>

                  {/* Expired / Revoked Account Warning Alert */}
                  {selectedAccount && ['needs_reauth', 'expired', 'disconnected'].includes(selectedAccount.status) && (() => {
                    const healthyAlt = accounts.find(a => a.account_id !== selectedAccount.account_id && a.status === 'connected' && !a.is_shadow_alias);
                    return (
                      <div style={{ marginTop: 8, padding: '10px 12px', borderRadius: 6, background: 'rgba(245, 158, 11, 0.1)', border: '1px solid rgba(245, 158, 11, 0.35)', display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
                        <AlertCircle size={15} style={{ color: '#f59e0b', flexShrink: 0 }} />
                        <div style={{ fontSize: 12.5, color: 'var(--text-primary)', flex: 1, minWidth: 200 }}>
                          <strong style={{ color: '#f59e0b' }}>Token expired for {selectedAccount.email_address}:</strong> Reconnect this account or switch to an active sender to send immediately.
                        </div>
                        <div style={{ display: 'flex', gap: 6, flexShrink: 0 }}>
                          <button
                            type="button"
                            onClick={() => {
                              const p = selectedAccount.provider === 'google' ? 'google' : 'microsoft';
                              import('../components/ConnectionWizard').then(({ openOAuthConnectPopup }) => {
                                openOAuthConnectPopup(p, { onSuccess: fetchAccounts });
                              });
                            }}
                            style={{ fontSize: 12, fontWeight: 700, background: '#f59e0b', color: '#fff', border: 'none', borderRadius: 999, padding: '5px 12px', cursor: 'pointer' }}
                          >
                            Reconnect {selectedAccount.provider === 'google' ? 'Google' : 'Account'}
                          </button>
                          {healthyAlt && (
                            <button
                              type="button"
                              onClick={() => { setSenderAccountId(healthyAlt.account_id); setFromEmail(healthyAlt.email_address); setSendError(''); }}
                              style={{ fontSize: 12, fontWeight: 600, background: 'var(--bg-elevated)', color: 'var(--text-primary)', border: '1px solid var(--card-border)', borderRadius: 999, padding: '5px 12px', cursor: 'pointer' }}
                            >
                              Use {healthyAlt.email_address}
                            </button>
                          )}
                        </div>
                      </div>
                    );
                  })()}

                  {/* Shadow Alias Warning Alert */}
                  {selectedAccount?.is_shadow_alias && (
                    <div style={{ marginTop: 8, padding: '10px 12px', borderRadius: 6, background: 'rgba(239, 68, 68, 0.1)', border: '1px solid rgba(239, 68, 68, 0.25)', display: 'flex', alignItems: 'flex-start', gap: 8 }}>
                      <AlertCircle size={15} style={{ color: 'var(--bad)', flexShrink: 0, marginTop: 1 }} />
                      <div style={{ fontSize: 12.5, color: 'var(--bad)', lineHeight: 1.45 }}>
                        <strong>Bot-looking sender address detected:</strong> Microsoft assigns shadow addresses like <code style={{ background: 'rgba(0,0,0,0.3)', padding: '1px 4px', borderRadius: 3 }}>{selectedAccount.email_address}</code> when a Microsoft account was registered using a Gmail/third-party email.
                        <div style={{ marginTop: 4, color: 'var(--text-secondary)' }}>
                          👉 <strong>Fix:</strong> Switch to your connected <strong>Google (Gmail)</strong> account above to send directly with your clean official email address.
                        </div>
                      </div>
                    </div>
                  )}

                  {/* Official Sender Confirmation Pill */}
                  {selectedAccount && !selectedAccount.is_shadow_alias && (
                    <div style={{ marginTop: 6, display: 'flex', alignItems: 'center', gap: 6, fontSize: 12.5, color: 'var(--text-muted)' }}>
                      <CheckCircle2 size={14} style={{ color: 'var(--good)' }} />
                      <span>Recipients will see: <strong style={{ color: 'var(--text-primary)' }}>{selectedAccount.display_name ? `${selectedAccount.display_name} <${selectedAccount.email_address}>` : selectedAccount.email_address}</strong></span>
                    </div>
                  )}
                </div>

                {/* SUBJECT & A/B TEST SWITCHER */}
                <div>
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 6 }}>
                    <label style={{ fontSize: 13, fontWeight: 500, color: 'var(--text-secondary)' }}>
                      {isABTest ? 'Subject Line Matrix (A/B Test)' : 'Subject Line'}
                    </label>
                    <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                      <button
                        type="button"
                        onClick={() => {
                          const next = !showCc;
                          setShowCc(next);
                          try { localStorage.setItem('talentops_show_cc', String(next)); } catch {}
                        }}
                        style={{
                          fontSize: 11,
                          fontWeight: 600,
                          display: 'flex',
                          alignItems: 'center',
                          gap: 4,
                          padding: '3px 8px',
                          borderRadius: 6,
                          background: (showCc || cc) ? 'var(--brand-bg)' : 'var(--well)',
                          color: (showCc || cc) ? 'var(--brand)' : 'var(--text-muted)',
                          border: (showCc || cc) ? '1px solid var(--brand-border)' : '1px solid var(--card-border)',
                          cursor: 'pointer',
                          transition: 'all 0.15s ease'
                        }}
                      >
                        Cc {cc ? `(${cc.split(/[,;]+/).filter(Boolean).length})` : ''}
                      </button>
                      <button
                        type="button"
                        onClick={() => setShowBcc(!showBcc)}
                        style={{
                          fontSize: 11,
                          fontWeight: 600,
                          display: 'flex',
                          alignItems: 'center',
                          gap: 4,
                          padding: '3px 8px',
                          borderRadius: 6,
                          background: (showBcc || bcc) ? 'var(--brand-bg)' : 'var(--well)',
                          color: (showBcc || bcc) ? 'var(--brand)' : 'var(--text-muted)',
                          border: (showBcc || bcc) ? '1px solid var(--brand-border)' : '1px solid var(--card-border)',
                          cursor: 'pointer',
                          transition: 'all 0.15s ease'
                        }}
                      >
                        Bcc {bcc ? `(${bcc.split(/[,;]+/).filter(Boolean).length})` : ''}
                      </button>
                      <button
                        type="button"
                        onClick={() => setIsABTest(!isABTest)}
                        style={{
                          fontSize: 11,
                          fontWeight: 600,
                          display: 'flex',
                          alignItems: 'center',
                          gap: 5,
                          padding: '3px 9px',
                          borderRadius: 6,
                          background: isABTest ? 'var(--brand-bg)' : 'var(--well)',
                          color: isABTest ? '#a1a1aa' : 'var(--text-muted)',
                          border: isABTest ? '1px solid var(--brand-border)' : '1px solid var(--card-border)',
                          cursor: 'pointer',
                          transition: 'all 0.15s ease'
                        }}
                      >
                        <Sparkles size={12} />
                        {isABTest ? 'Disable A/B Split' : 'Enable A/B Split Test'}
                      </button>
                    </div>
                  </div>

                  {/* CC Input Row (Outlook-style chips) */}
                  {(showCc || cc || ccInput) && (
                    <div style={{ display: 'flex', flexDirection: 'column', gap: 6, background: 'var(--bg-surface)', border: '1px solid var(--card-border)', borderRadius: 6, padding: '7px 10px', marginBottom: 8 }}>
                      <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                        <span style={{ fontSize: 11, fontWeight: 800, color: 'var(--brand)', textTransform: 'uppercase', letterSpacing: '0.05em', width: 28 }}>
                          Cc
                        </span>
                        {ccEmails.map((chipEmail) => (
                          <span
                            key={chipEmail}
                            style={{
                              display: 'inline-flex',
                              alignItems: 'center',
                              gap: 5,
                              padding: '2px 8px',
                              borderRadius: 4,
                              background: 'var(--brand-bg)',
                              border: '1px solid var(--brand-border)',
                              color: 'var(--text-primary)',
                              fontSize: 12.5,
                              fontWeight: 500,
                            }}
                          >
                            <span>{chipEmail}</span>
                            <button
                              type="button"
                              aria-label={`Remove ${chipEmail} from Cc`}
                              onClick={() => removeCcEmail(chipEmail)}
                              style={{ background: 'none', border: 'none', color: 'var(--text-muted)', cursor: 'pointer', padding: 0, fontSize: 14, lineHeight: 1 }}
                            >
                              &times;
                            </button>
                          </span>
                        ))}
                        <input
                          type="text"
                          value={ccInput}
                          onChange={(e) => {
                            const val = e.target.value;
                            if (/[,;\s]$/.test(val)) {
                              if (!commitCcTokens(val)) setCcInput(val.replace(/[,;]+$/, ''));
                            } else {
                              setCcInput(val);
                            }
                          }}
                          onKeyDown={(e) => {
                            if (e.key === 'Enter' || e.key === 'Tab' || e.key === ',' || e.key === ';') {
                              if (ccInput.trim()) {
                                e.preventDefault();
                                if (!commitCcTokens(ccInput)) {
                                  toast.error('Please enter a valid CC email address.');
                                }
                              }
                            } else if (e.key === 'Backspace' && !ccInput && ccEmails.length > 0) {
                              removeCcEmail(ccEmails[ccEmails.length - 1]);
                            }
                          }}
                          onBlur={() => {
                            if (ccInput.trim()) commitCcTokens(ccInput);
                          }}
                          placeholder={ccEmails.length === 0 ? 'Type email and press Enter or comma...' : 'Add another Cc...'}
                          style={{ flex: 1, minWidth: 160, background: 'transparent', border: 'none', fontSize: 13, color: 'var(--text-primary)', outline: 'none' }}
                        />
                        {(ccEmails.length > 0 || ccInput) && (
                          <button
                            type="button"
                            onClick={() => { setCcList([], false); setCcInput(''); }}
                            title="Clear Cc"
                            style={{ background: 'none', border: 'none', color: 'var(--text-muted)', cursor: 'pointer', padding: '0 4px', fontSize: 14 }}
                          >
                            &times;
                          </button>
                        )}
                      </div>

                      {/* CC Memory Chips & Suggestions */}
                      {ccHistory && ccHistory.length > 0 && (
                        <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap', paddingTop: 5, borderTop: '1px solid rgba(255, 255, 255, 0.05)' }}>
                          <span style={{ fontSize: 10, color: 'var(--text-muted)', display: 'inline-flex', alignItems: 'center', gap: 3.5, fontWeight: 600 }}>
                            <Clock size={10} /> CC Memory:
                          </span>
                          {ccHistory.map((memEmail) => {
                            const isIncluded = ccEmails.includes(memEmail.toLowerCase());
                            return (
                              <button
                                key={memEmail}
                                type="button"
                                onClick={() => {
                                  if (!isIncluded) {
                                    setCcList([...ccEmails, memEmail], true);
                                  } else {
                                    removeCcEmail(memEmail);
                                  }
                                }}
                                style={{
                                  fontSize: 11,
                                  padding: '2px 8px',
                                  borderRadius: 4,
                                  background: isIncluded ? 'var(--brand-bg)' : 'var(--well)',
                                  border: isIncluded ? '1px solid var(--brand-border)' : '1px solid var(--card-border)',
                                  color: isIncluded ? 'var(--brand)' : 'var(--text-secondary)',
                                  cursor: 'pointer',
                                  display: 'inline-flex',
                                  alignItems: 'center',
                                  gap: 4,
                                  transition: 'all 0.15s ease'
                                }}
                                title={isIncluded ? `Click to remove ${memEmail}` : `Click to add ${memEmail}`}
                              >
                                <span>{memEmail}</span>
                                {isIncluded ? <Check size={10} /> : <Plus size={10} />}
                              </button>
                            );
                          })}
                        </div>
                      )}
                    </div>
                  )}

                  {/* BCC Input Row (Outlook-style chips) */}
                  {(showBcc || bcc || bccInput) && (
                    <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap', background: 'var(--bg-surface)', border: '1px solid var(--card-border)', borderRadius: 6, padding: '6px 10px', marginBottom: 8 }}>
                      <span style={{ fontSize: 11, fontWeight: 800, color: 'var(--brand)', textTransform: 'uppercase', letterSpacing: '0.05em', width: 28 }}>
                        Bcc
                      </span>
                      {bccEmails.map((chipEmail) => (
                        <span
                          key={chipEmail}
                          style={{
                            display: 'inline-flex',
                            alignItems: 'center',
                            gap: 5,
                            padding: '2px 8px',
                            borderRadius: 4,
                            background: 'var(--brand-bg)',
                            border: '1px solid var(--brand-border)',
                            color: 'var(--text-primary)',
                            fontSize: 12.5,
                            fontWeight: 500,
                          }}
                        >
                          <span>{chipEmail}</span>
                          <button
                            type="button"
                            aria-label={`Remove ${chipEmail} from Bcc`}
                            onClick={() => removeBccEmail(chipEmail)}
                            style={{ background: 'none', border: 'none', color: 'var(--text-muted)', cursor: 'pointer', padding: 0, fontSize: 14, lineHeight: 1 }}
                          >
                            &times;
                          </button>
                        </span>
                      ))}
                      <input
                        type="text"
                        value={bccInput}
                        onChange={(e) => {
                          const val = e.target.value;
                          if (/[,;\s]$/.test(val)) {
                            if (!commitBccTokens(val)) setBccInput(val.replace(/[,;]+$/, ''));
                          } else {
                            setBccInput(val);
                          }
                        }}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter' || e.key === 'Tab' || e.key === ',' || e.key === ';') {
                            if (bccInput.trim()) {
                              e.preventDefault();
                              if (!commitBccTokens(bccInput)) {
                                toast.error('Please enter a valid BCC email address.');
                              }
                            }
                          } else if (e.key === 'Backspace' && !bccInput && bccEmails.length > 0) {
                            removeBccEmail(bccEmails[bccEmails.length - 1]);
                          }
                        }}
                        onBlur={() => {
                          if (bccInput.trim()) commitBccTokens(bccInput);
                        }}
                        placeholder={bccEmails.length === 0 ? 'Type email and press Enter or comma...' : 'Add another Bcc...'}
                        style={{ flex: 1, minWidth: 160, background: 'transparent', border: 'none', fontSize: 13, color: 'var(--text-primary)', outline: 'none' }}
                      />
                      {(bccEmails.length > 0 || bccInput) && (
                        <button
                          type="button"
                          onClick={() => { setBcc(''); setBccInput(''); setShowBcc(false); }}
                          title="Clear Bcc"
                          style={{ background: 'none', border: 'none', color: 'var(--text-muted)', cursor: 'pointer', padding: '0 4px', fontSize: 14 }}
                        >
                          &times;
                        </button>
                      )}
                    </div>
                  )}

                  <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                    <div style={{ position: 'relative' }}>
                      {isABTest && (
                        <span style={{ position: 'absolute', left: 8, top: 9, fontSize: 10, fontWeight: 800, padding: '1px 6px', borderRadius: 4, background: 'rgba(161, 161, 170, 0.15)', color: '#a1a1aa', border: '1px solid rgba(161, 161, 170, 0.25)' }}>
                          A
                        </span>
                      )}
                      <input
                        type="text"
                        value={subject}
                        onChange={e => setSubject(e.target.value.slice(0, 255))}
                        placeholder={isABTest ? "Variant A: Primary subject line (use {{ variables }})" : "Your subject line (use {{ variables }})"}
                        maxLength={255}
                        style={{
                          width: '100%',
                          background: 'var(--bg-surface)',
                          border: '1px solid var(--card-border)',
                          borderRadius: 6,
                          padding: isABTest ? '8px 12px 8px 36px' : '8px 12px',
                          fontSize: 14,
                          color: 'var(--text-primary)',
                          outline: 'none',
                          boxSizing: 'border-box'
                        }}
                      />
                    </div>

                    {isABTest && (
                      <div style={{ position: 'relative' }}>
                        <span style={{ position: 'absolute', left: 8, top: 9, fontSize: 10, fontWeight: 800, padding: '1px 6px', borderRadius: 4, background: 'var(--brand-bg)', color: 'var(--brand)', border: '1px solid var(--brand-border)' }}>
                          B
                        </span>
                        <input
                          type="text"
                          value={subjectB}
                          onChange={e => setSubjectB(e.target.value.slice(0, 255))}
                          placeholder="Variant B: Alternative subject line (use {{ variables }})"
                          maxLength={255}
                          style={{
                            width: '100%',
                            background: 'var(--bg-surface)',
                            border: '1px solid var(--card-border)',
                            borderRadius: 6,
                            padding: '8px 12px 8px 36px',
                            fontSize: 14,
                            color: 'var(--text-primary)',
                            outline: 'none',
                            boxSizing: 'border-box'
                          }}
                        />
                      </div>
                    )}
                  </div>
                </div>

                {/* BODY */}
                <div style={{ flex: 1, display: 'flex', flexDirection: 'column', minHeight: 280 }}>
                  <label style={{ fontSize: 13, fontWeight: 500, color: 'var(--text-secondary)', display: 'block', marginBottom: 6 }}>Message</label>
                  <div style={{ flex: 1, background: 'var(--bg-surface)', border: '1px solid var(--card-border)', borderRadius: 6, overflow: 'hidden', minHeight: 280 }}>
                    <React.Suspense fallback={<div style={{ padding: 24, color: 'var(--text-muted)', fontSize: 13, display: 'flex', alignItems: 'center', gap: 8 }}><Loader2 size={14} className="animate-spin" /> Loading editor engine…</div>}>
                      <RichTextComposer content={body} onChange={setBody} placeholder="Write your email here… use {{ variables }} for personalization" />
                    </React.Suspense>
                  </div>
                </div>

                {/* DETECTED VARIABLES */}
                {detectedVariables.length > 0 && (
                  <div>
                    <label style={{ fontSize: 13, fontWeight: 500, color: 'var(--text-secondary)', display: 'block', marginBottom: 6 }}>Detected Variables</label>
                    <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
                      {detectedVariables.map(v => (
                        <span key={v} style={{ fontSize: 12, fontWeight: 500, fontFamily: 'monospace', padding: '3px 8px', background: 'var(--bg-elevated)', border: '1px solid var(--card-border)', borderRadius: 4, color: 'var(--brand)' }}>
                          {`{{ ${v} }}`}
                        </span>
                      ))}
                    </div>
                    <p style={{ fontSize: 12, color: 'var(--text-muted)', marginTop: 6, fontStyle: 'italic' }}>These will be filled with real recipient data when sent.</p>
                  </div>
                )}
                {/* SIGNATURE */}
                <div>
                  <label style={{ fontSize: 11, fontWeight: 700, textTransform: 'uppercase', letterSpacing: '0.06em', color: 'var(--text-muted)', display: 'block', marginBottom: 6 }}>Signature</label>
                  <React.Suspense fallback={null}><SignatureManager selectedSignatureId={signatureId} onSelectSignature={setSignatureId} /></React.Suspense>
                </div>
              </div>

              {/* ── Readiness + Send footer ── */}
              <div style={{ padding: '12px 20px', borderTop: '1px solid var(--card-border)', background: 'var(--bg-surface)', flexShrink: 0, display: 'flex', flexDirection: 'column', gap: 10 }}>
                {sendError && (
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', background: 'color-mix(in oklab, var(--coral) 14%, transparent)', border: '1px solid color-mix(in oklab, var(--coral) 36%, transparent)', padding: '10px 14px', borderRadius: 10 }}>
                    <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                      <AlertCircle size={16} color="var(--bad)" />
                      <span style={{ fontSize: 13, color: 'var(--bad)', fontWeight: 600 }}>{sendError}</span>
                    </div>
                    <button onClick={() => setShowConnectionWizard(true)} className="sylva-btn sylva-btn--danger sylva-btn--sm">Fix Connection</button>
                  </div>
                )}
                
                <button
                  onClick={handleSend}
                  disabled={isSending}
                  style={{
                    width: '100%',
                    padding: '11px',
                    borderRadius: 6,
                    fontSize: 14,
                    fontWeight: 800,
                    letterSpacing: '0.02em',
                    cursor: isSending ? 'not-allowed' : 'pointer',
                    background: localIsReady ? 'var(--accent)' : 'var(--well)',
                    color: localIsReady ? 'var(--main-bg)' : 'var(--text-muted)',
                    border: '1px solid var(--card-border)',
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    gap: 8,
                    transition: 'all 0.15s',
                  }}
                >
                  {isSending ? <Loader2 size={15} className="animate-spin" /> : <Zap size={15} />}
                  {sendLabel}
                </button>
              </div>
            </div>

            {/* RIGHT: Recipients Panel (40%) */}
            <div style={{ flex: '0 0 40%', display: 'flex', flexDirection: 'column', overflow: 'hidden' }} className="workspace-recipients">

              {/* Recipients header */}
              <div style={{ padding: '10px 16px', borderBottom: '1px solid var(--card-border)', background: 'var(--panel-bg)', display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexShrink: 0 }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                  <span style={{ fontSize: 14, fontWeight: 600, color: 'var(--text-primary)' }}>Recipients</span>
                  {validatedRecipients.recipients.length > 0 && (
                    <span style={{ fontSize: 12, fontWeight: 500, padding: '2px 8px', background: 'var(--well)', border: '1px solid var(--card-border)', borderRadius: 8, color: 'var(--text-primary)' }}>
                      {validatedRecipients.valid_count} valid
                    </span>
                  )}
                </div>
                <button
                  onClick={handleSend}
                  disabled={isSending}
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    gap: 5,
                    padding: '5px 12px',
                    borderRadius: 5,
                    fontSize: 12.5,
                    fontWeight: 600,
                    cursor: isSending ? 'not-allowed' : 'pointer',
                    background: localIsReady ? 'var(--accent)' : 'var(--well-2)',
                    color: localIsReady ? 'var(--on-accent)' : 'var(--text-muted)',
                    border: localIsReady ? '1px solid transparent' : '1px solid var(--card-border)',
                    transition: 'all 0.15s ease',
                  }}
                >
                  {isSending ? <Loader2 size={12} className="animate-spin" /> : <Zap size={12} />}
                  {sendLabel}
                </button>
              </div>

              {/* Recipient count summary */}
              {validatedRecipients.recipients.length > 0 && (
                <div style={{ padding: '8px 16px', borderBottom: '1px solid var(--card-border)', background: 'var(--bg-surface)', display: 'flex', gap: 16, flexShrink: 0 }}>
                  {[
                    { label: 'Total', value: validatedRecipients.recipients.length, color: 'var(--text-primary)' },
                    { label: 'Valid', value: validatedRecipients.valid_count, color: 'var(--good)' },
                    { label: 'Invalid', value: validatedRecipients.recipients.filter(r => r.status !== 'valid').length, color: 'var(--bad)' },
                  ].map(item => (
                    <div key={item.label} style={{ textAlign: 'center' }}>
                      <div style={{ fontSize: 18, fontWeight: 600, color: item.color, lineHeight: 1.1 }}>{item.value}</div>
                      <div style={{ fontSize: 11.5, fontWeight: 500, color: 'var(--text-muted)', marginTop: 2 }}>{item.label}</div>
                    </div>
                  ))}
                </div>
              )}

              {/* DragDropRecipientBuilder */}
              <div style={{ flex: 1, overflow: 'hidden', minHeight: 0 }}>
                <React.Suspense fallback={<span>Loading recipients…</span>}>
                <DragDropRecipientBuilder
                  recipients={validatedRecipients.recipients}
                  onChange={(newRecipients) => {
                    setValidatedRecipients({
                      recipients: newRecipients,
                      valid_count: newRecipients.filter(r => r.status === 'valid').length,
                    });
                    // Reset preflight when recipients change
                    setPreflightData(null);
                  }}
                  onValidate={async (emailsStr) => {
                    const emailsList = emailsStr.split(',').map(e => e.trim()).filter(Boolean);
                    if (emailsList.length === 0) return;
                    try {
                      const res = await api.post('/campaigns/validate-recipients', { emails: emailsList });
                      const statusMap = new Map();
                      (res.data.recipients || []).forEach(r => statusMap.set(r.email, r.status));
                      const updated = validatedRecipients.recipients.map(r =>
                        statusMap.has(r.email) ? { ...r, status: statusMap.get(r.email) } : r
                      );
                      setValidatedRecipients({ recipients: updated, valid_count: updated.filter(r => r.status === 'valid').length });
                      toast.success(`${res.data.valid_count || 0} valid recipients`);
                    } catch {
                      toast.error('Validation failed');
                    }
                  }}
                />
                </React.Suspense>
              </div>
            </div>
          </>
        ) : (
          // ──────────────────────────────────────────────────────────────────────
          // SENDING MODE: full-width live progress & real-time delivery logs feed
          // ──────────────────────────────────────────────────────────────────────
          <div style={{ flex: 1, overflowY: 'auto', padding: 24, display: 'flex', flexDirection: 'column', gap: 20 }} className="custom-scrollbar">
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
              <div>
                <h2 style={{ fontWeight: 900, fontSize: 22, margin: 0, letterSpacing: '-0.02em', color: 'var(--text-primary)' }}>
                  Live Outreach Monitor
                </h2>
                <p style={{ color: 'var(--text-secondary)', fontSize: 13, marginTop: 4 }}>
                  {campaignName} — Real-time recipient delivery feed & deliverability watchdog
                </p>
              </div>
              <div className="flex items-center gap-2.5">
                <button
                  type="button"
                  onClick={() => setWorkspaceMode('compose')}
                  className="sylva-btn sylva-btn--glass sylva-btn--sm" style={{ color: 'var(--brand)', borderColor: 'var(--brand-border)' }}
                  title="Edit or review email template and recipients in composer"
                >
                  <RotateCcw size={14} /> Reopen in Composer
                </button>
                <button
                  type="button"
                  onClick={() => setView('list')}
                  className="sylva-btn sylva-btn--ghost sylva-btn--sm"
                >
                  <ArrowLeft size={14} /> Back to Campaigns
                </button>
              </div>
            </div>

            {activeCampaignId ? (
              <div className="flex flex-col gap-6">
                <CampaignProgress campaignId={activeCampaignId} onStatusChange={handleProgressStatusChange} />

                <div className="flex flex-col gap-2.5">
                  <div className="flex items-center justify-between">
                    <h3 className="text-sm font-bold text-[var(--text-primary)] tracking-tight m-0 flex items-center gap-2">
                      <Mail size={15} className="text-[var(--brand)]" />
                      Recipient Delivery Ledger
                    </h3>
                    <span className="text-[11px] text-[#71717a]">Streaming every 1.5s via Outlook Bridge</span>
                  </div>
                  <CampaignLogs campaignId={activeCampaignId} />
                </div>
              </div>
            ) : (
              <div className="p-16 text-center text-[var(--text-muted)] border border-[var(--card-border)] rounded-2xl bg-[var(--card-bg)]">
                <Loader2 className="w-8 h-8 animate-spin text-[var(--brand)] mx-auto mb-3" />
                <div className="text-sm font-bold text-[var(--text-primary)]">Initializing Campaign Queue...</div>
                <p className="text-xs text-[#71717a] mt-1">Fetching campaign identifiers and starting worker pool.</p>
              </div>
            )}
          </div>
        )}
      </div>

      {/* ── Responsive styles ── */}
      <style>{`
        @media (max-width: 1023px) {
          .workspace-composer { flex: 1 1 auto !important; border-right: none !important; border-bottom: 1px solid var(--card-border); }
          .workspace-recipients { flex: 0 0 auto !important; max-height: 40vh; }
          .h-full > .flex-1.overflow-hidden.flex { flex-direction: column !important; }
        }
        @media (max-width: 767px) {
          .workspace-recipients { max-height: 32vh; }
        }
      `}</style>

      {/* ── Modals ── */}
      <React.Suspense fallback={null}>
        {showTemplateLibrary && (
          <TemplateLibraryModal isOpen onClose={() => setShowTemplateLibrary(false)} onImport={(t) => { handleTemplateImport(t); setShowTemplateLibrary(false); }} />
        )}
        {showSequenceGenerator && (
          <SequenceGeneratorModal
            isOpen
            onClose={() => setShowSequenceGenerator(false)}
            onApplyTouch={(touch) => {
              setSubject(touch.subject);
              setBody(touch.body);
              setShowSequenceGenerator(false);
            }}
          />
        )}
        {showDomainHealth && (
          <DomainHealthModal
            isOpen
            onClose={() => setShowDomainHealth(false)}
            initialDomain={fromEmail || 'talentops.ai'}
          />
        )}
        {showConnectionWizard && (
          <ConnectionWizard onClose={() => setShowConnectionWizard(false)} onSuccess={() => { setShowConnectionWizard(false); fetchAccounts(); }} />
        )}
        {showSafetyModal && (
          <PreflightSafetyModal
            isOpen={showSafetyModal}
            onClose={() => setShowSafetyModal(false)}
            campaignId={activeCampaignId}
            preflightData={safetyPreflightData}
            subject={subject}
            body={body}
            onConfirmLaunch={handleConfirmLaunch}
            isLaunching={isSending}
          />
        )}
      </React.Suspense>
      </div>
    </CampaignErrorBoundary>
  );
}

// ── Helper: StatusBadge ────────────────────────────────────────────────────────
function StatusBadge({ status }) {
  const map = {
    active: { bg: 'rgba(212, 212, 216,0.15)', text: '#d4d4d8', dot: '#d4d4d8', border: '1px solid rgba(212, 212, 216,0.3)' },
    sending: { bg: 'rgba(212, 212, 216,0.15)', text: '#d4d4d8', dot: '#d4d4d8', border: '1px solid rgba(212, 212, 216,0.3)' },
    queued: { bg: 'rgba(212, 212, 216,0.15)', text: '#f4f4f5', dot: '#d4d4d8', border: '1px solid rgba(212, 212, 216,0.3)' },
    retrying: { bg: 'rgba(255, 255, 255, 0.05)', text: '#d4d4d8', dot: '#d4d4d8', border: '1px solid rgba(255, 255, 255, 0.05)' },
    paused: { bg: 'rgba(255, 255, 255, 0.05)', text: '#d4d4d8', dot: '#a1a1aa', border: '1px solid rgba(255, 255, 255, 0.1)' },
    completed: { bg: 'var(--brand-bg)', text: 'var(--good)', dot: 'var(--good)', border: '1px solid var(--brand-border)' },
    cancelled: { bg: 'rgba(107,114,128,0.15)', text: '#9ca3af', dot: '#6b7280', border: '1px solid rgba(107,114,128,0.3)' },
    archived: { bg: 'rgba(107,114,128,0.15)', text: '#9ca3af', dot: '#6b7280', border: '1px solid rgba(107,114,128,0.3)' },
    draft: { bg: 'transparent', text: 'var(--text-muted)', dot: '#6b7280', border: '1px solid var(--card-border)' },
    failed: { bg: 'color-mix(in oklab, var(--coral) 16%, transparent)', text: 'var(--bad)', dot: 'var(--bad)', border: '1px solid color-mix(in oklab, var(--coral) 36%, transparent)' },
  };
  const s = map[(status || '').toLowerCase()] || map.draft;
  return (
    <span style={{ display: 'inline-flex', alignItems: 'center', gap: 5, padding: '4px 10px', borderRadius: 999, fontSize: 10, fontWeight: 800, textTransform: 'uppercase', letterSpacing: '0.05em', background: s.bg, color: s.text, border: s.border }}>
      <span style={{ width: 5, height: 5, borderRadius: '50%', background: s.dot, flexShrink: 0 }} />
      {status}
    </span>
  );
}
