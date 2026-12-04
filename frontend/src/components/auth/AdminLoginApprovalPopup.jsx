import { useState, useEffect, useCallback, useRef } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import {
  ShieldAlert,
  CheckCircle2,
  XCircle,
  UserCheck,
  Monitor,
  Globe,
  Clock,
  Mail,
  Building2,
  KeyRound,
  Minimize2,
  Maximize2,
  ChevronLeft,
  ChevronRight,
  Loader2,
  X,
} from 'lucide-react';
import toast from 'react-hot-toast';
import api, { API } from '../../services/api';
import { useAuth } from '../../context/AuthContext';
import { SylvaBadge, SylvaButton } from '../sylva';

function parseIsoMs(iso) {
  if (!iso) return null;
  const ts = new Date(iso.endsWith('Z') ? iso : `${iso}Z`).getTime();
  return Number.isNaN(ts) ? null : ts;
}

function formatTimeAgo(iso) {
  const ts = parseIsoMs(iso);
  if (ts === null) return 'Just now';
  const sec = Math.max(0, Math.floor((Date.now() - ts) / 1000));
  if (sec < 60) return `${sec}s ago`;
  const min = Math.floor(sec / 60);
  if (min < 60) return `${min}m ago`;
  const hr = Math.floor(min / 60);
  return `${hr}h ago`;
}

function isRecentRequest(item) {
  const ts = parseIsoMs(item?.updated_at || item?.created_at);
  if (ts === null) return true;
  return Date.now() - ts < 10 * 60 * 1000;
}

export default function AdminLoginApprovalPopup() {
  const { user, isAdmin } = useAuth();
  const [pendingList, setPendingList] = useState([]);
  const [activeIndex, setActiveIndex] = useState(0);
  const [modalOpen, setModalOpen] = useState(false);
  const [notificationsOpen, setNotificationsOpen] = useState(false);
  const [submittingId, setSubmittingId] = useState(null);
  const [decisionBar, setDecisionBar] = useState(null);

  const knownIdsRef = useRef(new Set());
  const initializedRef = useRef(false);
  const barTimerRef = useRef(null);

  const showSingleBar = useCallback((decision, name, email) => {
    if (barTimerRef.current) clearTimeout(barTimerRef.current);
    setDecisionBar({ decision, name, email });
    barTimerRef.current = setTimeout(() => {
      setDecisionBar(null);
    }, 2800);
  }, []);

  const applyPendingList = useCallback((items) => {
    const arr = Array.isArray(items) ? items : [];
    const incomingIds = new Set(arr.map((i) => i.device_id));

    let brandNewIndex = -1;
    arr.forEach((item, idx) => {
      if (!knownIdsRef.current.has(item.device_id) && brandNewIndex === -1) {
        brandNewIndex = idx;
      }
    });

    if (!initializedRef.current) {
      initializedRef.current = true;
      knownIdsRef.current = incomingIds;
      setPendingList(arr);
      // Only auto-open the big box on load if there is a live/recent request (<10m)
      const recentIdx = arr.findIndex(isRecentRequest);
      if (recentIdx !== -1) {
        setActiveIndex(recentIdx);
        setModalOpen(true);
      } else {
        setActiveIndex(0);
        setModalOpen(false);
      }
      return;
    }

    knownIdsRef.current = incomingIds;
    setPendingList(arr);

    if (arr.length === 0) {
      setModalOpen(false);
      setActiveIndex(0);
      return;
    }

    if (brandNewIndex !== -1) {
      setActiveIndex(brandNewIndex);
      setModalOpen(true);
    } else {
      setActiveIndex((prev) => Math.min(prev, arr.length - 1));
    }
  }, []);

  const fetchPending = useCallback(async () => {
    if (!isAdmin) return;
    try {
      const res = await api.get('/admin/devices/pending-approvals', { skipCache: true });
      applyPendingList(res.data?.pending || []);
    } catch {
      // Silent: regular poll/SSE will retry
    }
  }, [isAdmin, applyPendingList]);

  useEffect(() => {
    if (!isAdmin || !user) {
      setPendingList([]);
      setModalOpen(false);
      initializedRef.current = false;
      knownIdsRef.current = new Set();
      return undefined;
    }

    fetchPending();

    let eventSource = null;
    try {
      eventSource = new EventSource(`${API}/admin/devices/pending/stream`, {
        withCredentials: true,
      });
      eventSource.onmessage = (event) => {
        try {
          const data = JSON.parse(event.data);
          if (Array.isArray(data?.pending)) {
            applyPendingList(data.pending);
          }
        } catch {
          // Ignore malformed keepalive/event
        }
      };
    } catch {
      // Fallback polling still runs below
    }

    const pollInterval = setInterval(() => {
      if (typeof document !== 'undefined' && document.hidden) return;
      fetchPending();
    }, 8000);

    const onOpenPopup = () => {
      setNotificationsOpen(false);
      setActiveIndex(0);
      setModalOpen(true);
      fetchPending();
    };
    const onUpdated = (e) => {
      if (e?.detail?.decision) {
        showSingleBar(e.detail.decision, e.detail.name, e.detail.email);
      }
      fetchPending();
    };
    const onNotifOpen = () => setNotificationsOpen(true);
    const onNotifClose = () => setNotificationsOpen(false);
    const onKeyDown = (e) => {
      if (e.key === 'Escape') {
        setModalOpen(false);
      }
    };

    window.addEventListener('talentops:open-login-approvals', onOpenPopup);
    window.addEventListener('talentops:login-approval-updated', onUpdated);
    window.addEventListener('talentops:notifications-opened', onNotifOpen);
    window.addEventListener('talentops:notifications-closed', onNotifClose);
    window.addEventListener('keydown', onKeyDown);

    return () => {
      if (eventSource) eventSource.close();
      if (barTimerRef.current) clearTimeout(barTimerRef.current);
      clearInterval(pollInterval);
      window.removeEventListener('talentops:open-login-approvals', onOpenPopup);
      window.removeEventListener('talentops:login-approval-updated', onUpdated);
      window.removeEventListener('talentops:notifications-opened', onNotifOpen);
      window.removeEventListener('talentops:notifications-closed', onNotifClose);
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [isAdmin, user, fetchPending, applyPendingList, showSingleBar]);

  const handleDecision = async (item, decision) => {
    const deviceId = item?.device_id;
    if (!deviceId || submittingId) return;
    setSubmittingId(deviceId);
    try {
      await api.post(`/admin/devices/${deviceId}/decision`, { decision });
      // Immediately close the popup box and show only ONE clean status bar
      setModalOpen(false);
      setPendingList((prev) => {
        const next = prev.filter((x) => x.device_id !== deviceId);
        knownIdsRef.current = new Set(next.map((i) => i.device_id));
        return next;
      });
      setActiveIndex(0);
      showSingleBar(decision, item.full_name || item.user_email, item.user_email);
      window.dispatchEvent(new CustomEvent('talentops:login-approval-updated'));
    } catch (err) {
      toast.error(err?.response?.data?.detail || 'Failed to submit approval decision');
    } finally {
      setSubmittingId(null);
    }
  };

  if (!isAdmin) {
    return null;
  }

  // Hide floating popup/pill while NotificationCenter is open so they never overlap
  const canShowFloating = !notificationsOpen;
  const current = pendingList[Math.min(activeIndex, pendingList.length - 1)];
  const isBusy = current ? submittingId === current.device_id : false;

  const isLiveNow = current
    ? (() => {
        const ts = parseIsoMs(current.updated_at || current.created_at);
        return ts !== null && Date.now() - ts < 120 * 1000;
      })()
    : false;

  const initials = current
    ? (current.full_name || current.user_email || 'U')
        .split(/\s+/)
        .filter(Boolean)
        .slice(0, 2)
        .map((p) => p[0]?.toUpperCase() || '')
        .join('')
    : 'U';

  return (
    <AnimatePresence>
      {decisionBar ? (
        <motion.div
          key="single-decision-bar"
          role="status"
          data-testid="admin-login-status-bar"
          initial={{ opacity: 0, y: 16, scale: 0.96 }}
          animate={{ opacity: 1, y: 0, scale: 1 }}
          exit={{ opacity: 0, y: 12, scale: 0.96 }}
          transition={{ duration: 0.18, ease: [0.2, 0.8, 0.2, 1] }}
          style={{
            position: 'fixed',
            bottom: 84,
            right: 24,
            zIndex: 125,
            display: 'flex',
            alignItems: 'center',
            gap: 10,
            padding: '12px 16px',
            borderRadius: 14,
            background: 'var(--float)',
            color: 'var(--text)',
            border:
              decisionBar.decision === 'allow'
                ? '1px solid var(--good, #16a34a)'
                : '1px solid var(--bad, #ef4444)',
            boxShadow: 'var(--shadow-pop)',
            fontSize: 13.5,
            fontWeight: 650,
            maxWidth: 'min(420px, calc(100vw - 32px))',
          }}
        >
          {decisionBar.decision === 'allow' ? (
            <CheckCircle2 size={18} style={{ color: 'var(--good, #22c55e)', flexShrink: 0 }} />
          ) : (
            <XCircle size={18} style={{ color: 'var(--bad, #ef4444)', flexShrink: 0 }} />
          )}
          <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
            {decisionBar.decision === 'allow' ? 'Approved' : 'Denied'} — {decisionBar.name}
          </span>
          <button
            type="button"
            aria-label="Close status bar"
            onClick={() => setDecisionBar(null)}
            style={{
              background: 'transparent',
              border: 'none',
              color: 'var(--muted)',
              cursor: 'pointer',
              padding: 2,
              marginLeft: 4,
              display: 'flex',
            }}
          >
            <X size={14} />
          </button>
        </motion.div>
      ) : canShowFloating && modalOpen && current ? (
        <motion.div
          key="approval-modal"
          role="dialog"
          aria-modal="false"
          aria-label="Admin Login Approval Request"
          data-testid="admin-login-approval-popup"
          initial={{ opacity: 0, y: 20, scale: 0.97 }}
          animate={{ opacity: 1, y: 0, scale: 1 }}
          exit={{ opacity: 0, y: 20, scale: 0.97 }}
          transition={{ duration: 0.2, ease: [0.2, 0.8, 0.2, 1] }}
          style={{
            position: 'fixed',
            bottom: 84,
            right: 24,
            width: 'min(440px, calc(100vw - 32px))',
            zIndex: 120,
            background: 'var(--float)',
            border: '1px solid var(--line-2)',
            borderRadius: 'var(--r-drawer, 18px)',
            boxShadow: 'var(--shadow-pop)',
            overflow: 'hidden',
          }}
        >
          {/* Header */}
          <div
            style={{
              padding: '14px 18px',
              background: 'color-mix(in srgb, var(--brand) 10%, var(--well))',
              borderBottom: '1px solid var(--line)',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              gap: 10,
            }}
          >
            <div style={{ display: 'flex', alignItems: 'center', gap: 10, minWidth: 0 }}>
              <div
                style={{
                  width: 34,
                  height: 34,
                  borderRadius: 10,
                  background: 'color-mix(in srgb, var(--sand) 16%, transparent)',
                  color: 'var(--sand)',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  flexShrink: 0,
                }}
              >
                <ShieldAlert size={18} />
              </div>
              <div style={{ minWidth: 0 }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                  <span style={{ fontSize: 14, fontWeight: 750, color: 'var(--text)' }}>
                    Admin Login Gate Request
                  </span>
                  {isLiveNow && (
                    <span
                      style={{
                        fontSize: 10,
                        fontWeight: 750,
                        padding: '2px 6px',
                        borderRadius: 999,
                        background: 'color-mix(in srgb, var(--good, #22c55e) 18%, transparent)',
                        color: 'var(--good, #22c55e)',
                        letterSpacing: '0.04em',
                      }}
                    >
                      LIVE
                    </span>
                  )}
                </div>
                <div style={{ fontSize: 12, color: 'var(--muted)' }}>
                  User is waiting for entrance approval
                </div>
              </div>
            </div>

            <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexShrink: 0 }}>
              {pendingList.length > 1 && (
                <div style={{ display: 'flex', alignItems: 'center', gap: 2 }}>
                  <button
                    type="button"
                    aria-label="Previous request"
                    onClick={() =>
                      setActiveIndex((i) => (i - 1 + pendingList.length) % pendingList.length)
                    }
                    style={{
                      background: 'transparent',
                      border: '1px solid var(--line)',
                      borderRadius: 8,
                      color: 'var(--text)',
                      padding: 4,
                      cursor: 'pointer',
                    }}
                  >
                    <ChevronLeft size={14} />
                  </button>
                  <span style={{ fontSize: 11.5, color: 'var(--muted)', padding: '0 4px' }}>
                    {activeIndex + 1}/{pendingList.length}
                  </span>
                  <button
                    type="button"
                    aria-label="Next request"
                    onClick={() => setActiveIndex((i) => (i + 1) % pendingList.length)}
                    style={{
                      background: 'transparent',
                      border: '1px solid var(--line)',
                      borderRadius: 8,
                      color: 'var(--text)',
                      padding: 4,
                      cursor: 'pointer',
                    }}
                  >
                    <ChevronRight size={14} />
                  </button>
                </div>
              )}
              <button
                type="button"
                aria-label="Minimize approval popup"
                title="Minimize"
                onClick={() => setModalOpen(false)}
                style={{
                  background: 'transparent',
                  border: 'none',
                  color: 'var(--muted)',
                  cursor: 'pointer',
                  padding: 4,
                  borderRadius: 8,
                }}
              >
                <Minimize2 size={15} />
              </button>
            </div>
          </div>

          {/* Credentials & Identity Card */}
          <div style={{ padding: '16px 18px', display: 'flex', flexDirection: 'column', gap: 14 }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
              {current.avatar_url ? (
                <img
                  src={current.avatar_url}
                  alt={current.full_name}
                  style={{ width: 44, height: 44, borderRadius: 12, objectFit: 'cover' }}
                />
              ) : (
                <div
                  style={{
                    width: 44,
                    height: 44,
                    borderRadius: 12,
                    background: 'color-mix(in srgb, var(--brand) 16%, transparent)',
                    color: 'var(--brand)',
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    fontWeight: 750,
                    fontSize: 15,
                    flexShrink: 0,
                  }}
                >
                  {initials || 'U'}
                </div>
              )}

              <div style={{ flex: 1, minWidth: 0 }}>
                <div
                  style={{
                    fontSize: 15,
                    fontWeight: 700,
                    color: 'var(--text)',
                    whiteSpace: 'nowrap',
                    overflow: 'hidden',
                    textOverflow: 'ellipsis',
                  }}
                >
                  {current.full_name}
                </div>
                <div
                  style={{
                    fontSize: 12.5,
                    color: 'var(--muted)',
                    display: 'flex',
                    alignItems: 'center',
                    gap: 5,
                    whiteSpace: 'nowrap',
                    overflow: 'hidden',
                    textOverflow: 'ellipsis',
                  }}
                >
                  <Mail size={12} />
                  <span>{current.user_email}</span>
                </div>
              </div>

              <SylvaBadge tone={current.risk_level === 'high' ? 'coral' : 'brand'}>
                {String(current.role_name || 'user').toUpperCase()}
              </SylvaBadge>
            </div>

            {/* Credential & Device Metadata Grid */}
            <div
              style={{
                display: 'grid',
                gridTemplateColumns: '1fr 1fr',
                gap: 8,
                padding: 12,
                borderRadius: 12,
                background: 'var(--well)',
                border: '1px solid var(--line)',
                fontSize: 12,
              }}
            >
              <div style={{ display: 'flex', alignItems: 'center', gap: 6, color: 'var(--text)' }}>
                <KeyRound size={13} style={{ color: 'var(--good, #22c55e)', flexShrink: 0 }} />
                <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                  {current.auth_provider === 'google' ? 'Google OAuth Verified' : 'Password Verified'}
                </span>
              </div>
              <div style={{ display: 'flex', alignItems: 'center', gap: 6, color: 'var(--text)' }}>
                <UserCheck size={13} style={{ color: 'var(--brand)', flexShrink: 0 }} />
                <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                  Status: {current.user_status}
                </span>
              </div>
              <div style={{ display: 'flex', alignItems: 'center', gap: 6, color: 'var(--muted)' }}>
                <Monitor size={13} style={{ flexShrink: 0 }} />
                <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                  {current.device_name}
                </span>
              </div>
              <div style={{ display: 'flex', alignItems: 'center', gap: 6, color: 'var(--muted)' }}>
                <Globe size={13} style={{ flexShrink: 0 }} />
                <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                  IP: {current.ip_address}
                </span>
              </div>
              {current.company && (
                <div style={{ display: 'flex', alignItems: 'center', gap: 6, color: 'var(--muted)' }}>
                  <Building2 size={13} style={{ flexShrink: 0 }} />
                  <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                    {current.company}
                  </span>
                </div>
              )}
              <div style={{ display: 'flex', alignItems: 'center', gap: 6, color: 'var(--muted)' }}>
                <Clock size={13} style={{ flexShrink: 0 }} />
                <span>
                  {formatTimeAgo(current.updated_at || current.created_at)} · {current.login_attempts}{' '}
                  attempt{current.login_attempts === 1 ? '' : 's'}
                </span>
              </div>
            </div>

            {/* Action Buttons */}
            <div style={{ display: 'flex', gap: 10 }}>
              <SylvaButton
                variant="primary"
                disabled={isBusy}
                onClick={() => handleDecision(current, 'allow')}
                data-testid="admin-login-allow-btn"
                style={{
                  flex: 1,
                  justifyContent: 'center',
                  background: 'var(--good, #16a34a)',
                  borderColor: 'var(--good, #16a34a)',
                }}
                icon={isBusy ? Loader2 : CheckCircle2}
              >
                Allow Entrance
              </SylvaButton>
              <SylvaButton
                variant="ghost"
                disabled={isBusy}
                onClick={() => handleDecision(current, 'deny')}
                data-testid="admin-login-deny-btn"
                style={{
                  flex: 1,
                  justifyContent: 'center',
                  color: 'var(--bad, #ef4444)',
                  borderColor: 'color-mix(in srgb, var(--bad, #ef4444) 35%, transparent)',
                  background: 'color-mix(in srgb, var(--bad, #ef4444) 10%, transparent)',
                }}
                icon={XCircle}
              >
                Deny Access
              </SylvaButton>
            </div>
          </div>
        </motion.div>
      ) : canShowFloating && !modalOpen && pendingList.length > 0 ? (
        <motion.button
          key="approval-pill"
          type="button"
          initial={{ opacity: 0, y: 16, scale: 0.95 }}
          animate={{ opacity: 1, y: 0, scale: 1 }}
          exit={{ opacity: 0, y: 16, scale: 0.95 }}
          onClick={() => setModalOpen(true)}
          data-testid="admin-login-approval-pill"
          style={{
            position: 'fixed',
            bottom: 84,
            right: 24,
            zIndex: 120,
            display: 'flex',
            alignItems: 'center',
            gap: 10,
            padding: '10px 16px',
            borderRadius: 999,
            background: 'var(--float)',
            color: 'var(--text)',
            border: '1px solid var(--brand)',
            boxShadow: 'var(--shadow-pop)',
            cursor: 'pointer',
            fontWeight: 650,
            fontSize: 13,
          }}
        >
          <ShieldAlert size={16} style={{ color: 'var(--sand)' }} />
          <span>{pendingList.length} Login Approval{pendingList.length > 1 ? 's' : ''} Waiting</span>
          <Maximize2 size={14} style={{ color: 'var(--muted)' }} />
        </motion.button>
      ) : null}
    </AnimatePresence>
  );
}
