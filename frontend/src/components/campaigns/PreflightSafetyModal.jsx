import React, { useState, useEffect } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import {
  ShieldCheck, AlertTriangle, XCircle, CheckCircle2, ShieldAlert,
  Send, X, RefreshCw, Mail, AlertCircle,
  Wand2, Sparkles, CheckCheck, Clock, Shield, Search, ArrowUpRight, Zap
} from 'lucide-react';
import api from '../../services/api';
import toast from 'react-hot-toast';

export default function PreflightSafetyModal({
  isOpen,
  onClose,
  campaignId,
  preflightData: initialPreflightData,
  subject = '',
  body = '',
  onConfirmLaunch,
  isLaunching = false
}) {
  const [preflightData, setPreflightData] = useState(initialPreflightData);
  const [excludeRisky, setExcludeRisky] = useState(false);
  const [filterTier, setFilterTier] = useState('all'); // 'all' | 'safe' | 'review' | 'blocked'
  const [searchQuery, setSearchQuery] = useState('');
  const [isHealing, setIsHealing] = useState(false);
  const [healedInfo, setHealedInfo] = useState(null);
  const [spamResult, setSpamResult] = useState(null);
  const [isCheckingSpam, setIsCheckingSpam] = useState(false);

  // Sync if prop updates
  useEffect(() => {
    setPreflightData(initialPreflightData);
  }, [initialPreflightData]);

  // Run spam score check when modal opens
  useEffect(() => {
    if (isOpen && (subject || body)) {
      setIsCheckingSpam(true);
      api.post('/campaigns/preflight-spam-check', { subject, body })
        .then(res => setSpamResult(res.data))
        .catch(() => setSpamResult(null))
        .finally(() => setIsCheckingSpam(false));
    }
  }, [isOpen, subject, body]);

  // Escape key handler
  useEffect(() => {
    if (!isOpen) return;
    const handleKeyDown = (e) => {
      if (e.key === 'Escape') {
        onClose();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isOpen, onClose]);

  if (!isOpen || !preflightData) return null;

  const {
    total_recipients = 0,
    safe_to_send = 0,
    risky_review = 0,
    blocked = 0,
    deliverability_rate = 100,
    risk_level = 'low',
    can_proceed = true,
    warning_message = '',
    recipients = []
  } = preflightData;

  const isSafe = risk_level === 'low';
  const isRisky = risk_level === 'medium';

  const filteredRecipients = recipients.filter(r => {
    if (filterTier === 'safe' && r.action !== 'send') return false;
    if (filterTier === 'review' && r.action !== 'review') return false;
    if (filterTier === 'blocked' && r.action !== 'block') return false;
    if (searchQuery.trim()) {
      const q = searchQuery.toLowerCase();
      const matchEmail = (r.email || '').toLowerCase().includes(q);
      const matchName = (r.name || '').toLowerCase().includes(q);
      return matchEmail || matchName;
    }
    return true;
  });

  const effectiveSendCount = excludeRisky ? safe_to_send : (safe_to_send + risky_review);

  const handleAutoHeal = async () => {
    if (!campaignId) {
      toast.error('Campaign ID not available for auto-healing');
      return;
    }
    setIsHealing(true);
    try {
      const res = await api.post(`/campaigns/${campaignId}/auto-heal`, {
        emails: recipients.map(r => r.email),
        names: recipients.map(r => r.name || '')
      });
      const { heal_summary, updated_preflight } = res.data;
      setPreflightData(updated_preflight);
      setHealedInfo(heal_summary);
      if (heal_summary.total_healed > 0) {
        toast.success(`Successfully repaired ${heal_summary.total_healed} email addresses!`);
      } else {
        toast.info('No additional domain permutations could be repaired.');
      }
    } catch (e) {
      toast.error(e.response?.data?.detail || 'Auto-healing failed');
    } finally {
      setIsHealing(false);
    }
  };

  const getInitials = (name, email) => {
    if (name && name.trim()) {
      const parts = name.trim().split(/\s+/);
      if (parts.length >= 2) return `${parts[0][0]}${parts[1][0]}`.toUpperCase();
      return parts[0].slice(0, 2).toUpperCase();
    }
    if (email) return email.slice(0, 2).toUpperCase();
    return 'RE';
  };

  return (
    <AnimatePresence>
      <div className="fixed inset-0 z-50 flex items-center justify-center p-4 backdrop-blur-md" style={{ background: 'var(--scrim)' }}>
        <motion.div
          role="dialog"
          aria-modal="true"
          aria-labelledby="preflight-modal-title"
          initial={{ opacity: 0, scale: 0.96, y: 8 }}
          animate={{ opacity: 1, scale: 1, y: 0 }}
          exit={{ opacity: 0, scale: 0.96, y: 8 }}
          transition={{ duration: 0.2, ease: [0.16, 1, 0.3, 1] }}
          className="w-full max-w-2xl bg-[var(--float)] border border-[var(--card-border)] rounded-2xl shadow-2xl overflow-hidden flex flex-col max-h-[90vh]" style={{ boxShadow: 'var(--shadow-pop)' }}
          style={{ boxShadow: '0 24px 64px -12px rgba(0, 0, 0, 0.75), 0 0 0 1px rgba(255, 255, 255, 0.05)' }}
        >
          {/* Header */}
          <div className="px-6 py-5 border-b border-[var(--card-border)] flex items-center justify-between bg-[var(--card-bg)]">
            <div className="flex items-center gap-3.5">
              <div className="w-10 h-10 rounded-xl bg-[var(--brand-bg)] border border-[var(--brand-border)] flex items-center justify-center text-[var(--brand)] shadow-sm">
                <ShieldCheck className="w-5 h-5" />
              </div>
              <div>
                <h2 id="preflight-modal-title" className="text-base font-bold text-[var(--text-primary)] tracking-tight flex items-center gap-2">
                  Pre-Flight Deliverability Gate
                  <span className={`text-[11px] font-semibold px-2 py-0.5 rounded-md border uppercase tracking-wider ${
                    isSafe
                      ? 'bg-[var(--brand-bg)] text-[var(--good)] border-[var(--brand-border)]'
                      : isRisky
                        ? 'bg-[color-mix(in_oklab,var(--sand)_20%,transparent)] text-[var(--warning)] border-[color-mix(in_oklab,var(--sand)_38%,transparent)]'
                        : 'bg-red-500/10 text-red-400 border-red-500/20'
                  }`}>
                    {risk_level} Risk
                  </span>
                </h2>
                <p className="text-xs text-[var(--text-muted)] mt-0.5 m-0 font-normal">
                  Real-time MX validation, sender reputation watchdog & zero-bounce safety scan
                </p>
              </div>
            </div>
            <button
              onClick={onClose}
              className="sylva-circle-btn"
            >
              <X className="w-4 h-4" />
            </button>
          </div>

          {/* Body Content */}
          <div className="p-6 overflow-y-auto space-y-5 custom-scrollbar bg-transparent">
            {/* Top Score Banner */}
            <div className="p-4 rounded-xl bg-[var(--well)] border border-[var(--card-border)] flex items-center justify-between gap-4">
              <div className="flex-1 min-w-0">
                <div className="flex items-center justify-between mb-2">
                  <span className="text-xs font-semibold text-[var(--text-secondary)] uppercase tracking-wider">
                    Deliverability Health
                  </span>
                  <span className="text-xs font-bold text-[var(--text-primary)]">
                    {deliverability_rate}% Safe & Deliverable
                  </span>
                </div>
                {/* Progress bar */}
                <div className="w-full h-2 rounded-full bg-[var(--well-2)] overflow-hidden">
                  <div
                    className="h-full rounded-full transition-all duration-500"
                    style={{
                      width: `${deliverability_rate}%`,
                      background: deliverability_rate >= 80 ? 'var(--good)' : deliverability_rate >= 50 ? 'var(--warning)' : 'var(--bad)'
                    }}
                  />
                </div>
              </div>
              <div className="pl-4 border-l border-[var(--card-border)] text-right flex-shrink-0">
                <div className="text-2xl font-extrabold text-[var(--text-primary)] tracking-tight">
                  {effectiveSendCount}
                  <span className="text-xs font-normal text-[var(--text-muted)] ml-1">/ {total_recipients}</span>
                </div>
                <div className="text-[11px] text-[var(--text-muted)]">Ready to Dispatch</div>
              </div>
            </div>

            {/* Auto-Healer Banner if blocked or risky exist */}
            {(blocked > 0 || risky_review > 0) && (
              <div className="p-4 rounded-xl bg-[color-mix(in_oklab,var(--sand)_16%,transparent)] border border-[color-mix(in_oklab,var(--sand)_36%,transparent)] flex items-center justify-between gap-4">
                <div className="flex items-center gap-3 min-w-0">
                  <div className="w-9 h-9 rounded-xl bg-[var(--well)] border border-[var(--card-border)] flex items-center justify-center text-[var(--warning)] flex-shrink-0">
                    <Wand2 className="w-4 h-4" />
                  </div>
                  <div className="min-w-0">
                    <div className="text-xs font-bold text-[var(--text-primary)] flex items-center gap-1.5">
                      Autonomous Email Healer & Permutation Engine
                    </div>
                    <div className="text-[11px] text-[var(--text-secondary)] truncate">
                      Auto-correct domain typos and synthesize valid corporate mailboxes
                    </div>
                  </div>
                </div>
                <button
                  onClick={handleAutoHeal}
                  disabled={isHealing}
                  className="sylva-btn sylva-btn--primary sylva-btn--sm flex-shrink-0"
                >
                  {isHealing ? (
                    <>
                      <RefreshCw className="w-3.5 h-3.5 animate-spin" /> Repairing...
                    </>
                  ) : (
                    <>
                      <Sparkles className="w-3.5 h-3.5" /> Auto-Heal ({blocked + risky_review})
                    </>
                  )}
                </button>
              </div>
            )}

            {/* Healed Notification Badge */}
            {healedInfo && healedInfo.total_healed > 0 && (
              <div className="p-3.5 rounded-xl bg-[var(--brand-bg)] border border-[var(--brand-border)] flex items-center gap-2.5">
                <CheckCheck className="w-4 h-4 text-[var(--good)] flex-shrink-0" />
                <div className="text-xs text-[var(--good)] font-medium">
                  Repaired <strong>{healedInfo.total_healed}</strong> addresses into verified corporate mailboxes!
                </div>
              </div>
            )}

            {/* Warning if blocked */}
            {warning_message && !healedInfo && (
              <div className="p-3.5 rounded-xl bg-[color-mix(in_oklab,var(--coral)_14%,transparent)] border border-[color-mix(in_oklab,var(--coral)_34%,transparent)] flex items-start gap-3">
                <AlertCircle className="w-4 h-4 text-[var(--bad)] mt-0.5 flex-shrink-0" />
                <div className="text-xs text-[var(--bad)] leading-relaxed">{warning_message}</div>
              </div>
            )}

            {/* 3 Metric Cards */}
            <div className="grid grid-cols-3 gap-3">
              {/* Safe */}
              <div
                onClick={() => setFilterTier(filterTier === 'safe' ? 'all' : 'safe')}
                className={`p-3.5 rounded-xl border cursor-pointer transition-all ${
                  filterTier === 'safe'
                    ? 'bg-[var(--brand-bg)] border-[var(--brand-border)] ring-1 ring-[var(--brand-border)]'
                    : 'bg-[var(--well)] border-[var(--card-border)] hover:border-[var(--card-border-strong)]'
                }`}
              >
                <div className="flex items-center justify-between mb-1.5">
                  <span className="text-xs font-semibold text-[var(--text-primary)] flex items-center gap-1.5">
                    <CheckCircle2 className="w-3.5 h-3.5" /> Safe to Send
                  </span>
                  <span className="sylva-badge sylva-badge--lime font-mono" style={{ fontSize: 10 }}>
                    Tier 1-2
                  </span>
                </div>
                <div className="text-xl font-black text-[var(--text-primary)]">{safe_to_send}</div>
                <div className="text-[11px] text-[var(--text-muted)] mt-0.5">Corporate & MX Verified</div>
              </div>

              {/* Risky */}
              <div
                onClick={() => setFilterTier(filterTier === 'review' ? 'all' : 'review')}
                className={`p-3.5 rounded-xl border cursor-pointer transition-all ${
                  filterTier === 'review'
                    ? 'bg-[color-mix(in_oklab,var(--sand)_16%,transparent)] border-[color-mix(in_oklab,var(--sand)_38%,transparent)] ring-1 ring-[color-mix(in_oklab,var(--sand)_30%,transparent)]'
                    : 'bg-[var(--well)] border-[var(--card-border)] hover:border-[var(--card-border-strong)]'
                }`}
              >
                <div className="flex items-center justify-between mb-1.5">
                  <span className="text-xs font-semibold text-[var(--warning)] flex items-center gap-1.5">
                    <AlertTriangle className="w-3.5 h-3.5" /> Catch-All
                  </span>
                  <span className="sylva-badge sylva-badge--sand font-mono" style={{ fontSize: 10 }}>
                    Tier 3
                  </span>
                </div>
                <div className="text-xl font-black text-[var(--text-primary)]">{risky_review}</div>
                <div className="text-[11px] text-[var(--text-muted)] mt-0.5">Review Recommended</div>
              </div>

              {/* Blocked */}
              <div
                onClick={() => setFilterTier(filterTier === 'blocked' ? 'all' : 'blocked')}
                className={`p-3.5 rounded-xl border cursor-pointer transition-all ${
                  filterTier === 'blocked'
                    ? 'bg-[color-mix(in_oklab,var(--coral)_16%,transparent)] border-[color-mix(in_oklab,var(--coral)_38%,transparent)] ring-1 ring-[color-mix(in_oklab,var(--coral)_30%,transparent)]'
                    : 'bg-[var(--well)] border-[var(--card-border)] hover:border-[var(--card-border-strong)]'
                }`}
              >
                <div className="flex items-center justify-between mb-1.5">
                  <span className="text-xs font-semibold text-[var(--bad)] flex items-center gap-1.5">
                    <XCircle className="w-3.5 h-3.5" /> Excluded
                  </span>
                  <span className="sylva-badge sylva-badge--coral font-mono" style={{ fontSize: 10 }}>
                    Tier 4-5
                  </span>
                </div>
                <div className="text-xl font-black text-[var(--text-primary)]">{blocked}</div>
                <div className="text-[11px] text-[var(--text-muted)] mt-0.5">Dead MX or Invalid</div>
              </div>
            </div>

            {/* Smart Outreach Powerhouse Badges (Timezone & Reputation Shield) */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div className="p-3.5 rounded-xl bg-[var(--well)] border border-[var(--card-border)] flex items-start gap-3">
                <div className="w-8 h-8 rounded-lg bg-[color-mix(in_oklab,var(--sand)_18%,transparent)] border border-[color-mix(in_oklab,var(--sand)_36%,transparent)] flex items-center justify-center text-[var(--warning)] flex-shrink-0">
                  <Clock className="w-4 h-4" />
                </div>
                <div>
                  <div className="text-xs font-bold text-[var(--text-primary)] flex items-center gap-1.5">
                    Prime-Time Timezone Dispatch
                    <span className="sylva-badge sylva-badge--sand font-mono" style={{ fontSize: 10 }}>8:45 AM</span>
                  </div>
                  <div className="text-[11px] text-[var(--text-muted)] mt-0.5">
                    Recipients scheduled for 8:45 AM local recipient time across ET, CT, MT, PT.
                  </div>
                </div>
              </div>

              <div className="p-3.5 rounded-xl bg-[var(--well)] border border-[var(--card-border)] flex items-start gap-3">
                <div className="w-8 h-8 rounded-lg bg-[var(--brand-bg)] border border-[var(--brand-border)] flex items-center justify-center text-[var(--good)] flex-shrink-0">
                  <ShieldCheck className="w-4 h-4" />
                </div>
                <div>
                  <div className="text-xs font-bold text-[var(--text-primary)] flex items-center gap-1.5">
                    Domain Reputation Shield
                    <span className="sylva-badge sylva-badge--lime font-mono" style={{ fontSize: 10 }}>2.0% Cap</span>
                  </div>
                  <div className="text-[11px] text-[var(--text-muted)] mt-0.5">
                    Emergency circuit breaker auto-pauses campaign if bounce velocity spikes.
                  </div>
                </div>
              </div>
            </div>

            {/* Live Content & Spam Risk Meter */}
            {spamResult && (
              <div className={`p-3.5 rounded-xl border flex items-center justify-between gap-3 ${
                (spamResult.score || 0) < 30
                  ? 'bg-[var(--brand-bg)] border-[var(--brand-border)] text-[var(--good)]'
                  : (spamResult.score || 0) < 60
                  ? 'bg-[color-mix(in_oklab,var(--sand)_18%,transparent)] border-[color-mix(in_oklab,var(--sand)_36%,transparent)] text-[var(--warning)]'
                  : 'bg-[color-mix(in_oklab,var(--coral)_18%,transparent)] border-[color-mix(in_oklab,var(--coral)_36%,transparent)] text-[var(--bad)]'
              }`}>
                <div className="flex items-center gap-2.5">
                  <Shield className="w-4 h-4 flex-shrink-0" />
                  <div>
                    <div className="text-xs font-bold flex items-center gap-2">
                      Spam Risk Score: {spamResult.score || 0}% ({spamResult.risk_level || 'Safe'})
                    </div>
                    <div className="text-[11px] text-[var(--text-muted)] mt-0.5">
                      {spamResult.flags?.length > 0 ? `Trigger words detected: ${spamResult.flags.join(', ')}` : 'Zero spam trigger words detected in subject or email body.'}
                    </div>
                  </div>
                </div>
              </div>
            )}

            {/* Recipient Deliverability Audit Table */}
            <div>
              <div className="flex items-center justify-between mb-2.5 gap-2">
                <div className="text-xs font-bold text-[var(--text-secondary)] uppercase tracking-wider">
                  Recipient Deliverability Audit ({filteredRecipients.length})
                </div>
                <div className="flex items-center gap-2">
                  <div className="relative">
                    <Search className="w-3.5 h-3.5 absolute left-2.5 top-2 text-[var(--text-muted)]" />
                    <input
                      type="text"
                      value={searchQuery}
                      onChange={e => setSearchQuery(e.target.value)}
                      placeholder="Filter leads..."
                      className="text-[11px] pl-8 pr-2.5 py-1 rounded-lg bg-[var(--well)] border border-[var(--card-border)] text-[var(--text-primary)] placeholder:text-[var(--text-muted)] outline-none focus:border-[var(--brand)] transition-colors w-32 sm:w-40"
                    />
                  </div>
                  {filterTier !== 'all' && (
                    <button
                      onClick={() => setFilterTier('all')}
                      className="text-[11px] text-[var(--brand)] hover:underline cursor-pointer"
                    >
                      Reset
                    </button>
                  )}
                </div>
              </div>

              <div className="max-h-52 overflow-y-auto rounded-xl border border-[var(--card-border)] bg-[var(--card-bg)] divide-y divide-[var(--border-subtle)] custom-scrollbar">
                {filteredRecipients.length === 0 ? (
                  <div className="p-6 text-center text-xs text-[var(--text-muted)]">
                    No recipient records match the selected filter.
                  </div>
                ) : (
                  filteredRecipients.map((r, i) => (
                    <div key={i} className="px-4 py-3 flex items-center justify-between text-xs hover:bg-[var(--hover-bg)] transition-colors">
                      <div className="flex items-center gap-3 min-w-0">
                        <div className="w-7 h-7 rounded-full bg-[var(--well-2)] border border-[var(--card-border)] flex items-center justify-center text-[10px] font-bold text-[var(--text-secondary)] flex-shrink-0">
                          {getInitials(r.name, r.email)}
                        </div>
                        <div className="min-w-0">
                          <div className="font-semibold text-[var(--text-primary)] truncate flex items-center gap-1.5">
                            {r.email}
                          </div>
                          {r.name && <div className="text-[var(--text-muted)] text-[11px] truncate">{r.name}</div>}
                        </div>
                      </div>
                      <div className="flex items-center gap-2.5 flex-shrink-0">
                        <span className="text-[11px] text-[var(--text-muted)] font-mono font-medium">
                          {r.email_confidence ?? r.confidence ?? 95}% Verified
                        </span>
                        {r.action === 'send' && (
                          <span className="sylva-badge sylva-badge--lime" style={{ fontSize: 10 }}>
                            Ready to Send
                          </span>
                        )}
                        {r.action === 'review' && (
                          <span className="sylva-badge sylva-badge--sand" style={{ fontSize: 10 }}>
                            Catch-All
                          </span>
                        )}
                        {r.action === 'block' && (
                          <span className="sylva-badge sylva-badge--coral" style={{ fontSize: 10 }}>
                            Excluded
                          </span>
                        )}
                      </div>
                    </div>
                  ))
                )}
              </div>
            </div>
          </div>

          {/* Footer Controls */}
          <div className="px-6 py-4 border-t border-[var(--card-border)] bg-[var(--card-bg)] flex items-center justify-between flex-wrap gap-3">
            <div className="flex items-center gap-4">
              <button
                onClick={onClose}
                disabled={isLaunching}
                className="sylva-btn sylva-btn--ghost sylva-btn--sm"
              >
                Back to Editor
              </button>
              {risky_review > 0 && (
                <label className="flex items-center gap-2 text-xs text-[var(--text-secondary)] cursor-pointer select-none">
                  <input
                    type="checkbox"
                    checked={excludeRisky}
                    onChange={e => setExcludeRisky(e.target.checked)}
                    className="w-4 h-4 rounded border-[var(--card-border-strong)] bg-[var(--well)] text-[var(--brand)] focus:ring-[var(--brand)] cursor-pointer"
                  />
                  <span>Exclude Catch-All ({risky_review})</span>
                </label>
              )}
            </div>

            <button
              onClick={() => onConfirmLaunch({ excludeRisky, effectiveSendCount })}
              disabled={!can_proceed || effectiveSendCount === 0 || isLaunching}
              className={`px-5 py-2.5 rounded-xl text-xs font-bold flex items-center gap-2 transition-all shadow-lg ${
                can_proceed && effectiveSendCount > 0
                  ? 'sylva-btn sylva-btn--primary'
                  : 'sylva-btn bg-[var(--well-2)] text-[var(--text-muted)] opacity-50 cursor-not-allowed'
              }`}
            >
              {isLaunching ? (
                <>
                  <RefreshCw className="w-4 h-4 animate-spin" /> Dispatching Campaign...
                </>
              ) : (
                <>
                  <Send className="w-3.5 h-3.5" /> Launch Safe Outreach ({effectiveSendCount} Recipients)
                </>
              )}
            </button>
          </div>
        </motion.div>
      </div>
    </AnimatePresence>
  );
}
