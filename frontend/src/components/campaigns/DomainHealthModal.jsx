import React, { useState, useEffect, useCallback } from 'react';
import { motion } from 'framer-motion';
import { ShieldCheck, ShieldAlert, CheckCircle2, AlertTriangle, X, RefreshCw, Globe, Server, Key } from 'lucide-react';
import toast from 'react-hot-toast';
import api from '../../services/api';

export default function DomainHealthModal({ isOpen, onClose, initialDomain = '' }) {
  const [domain, setDomain] = useState(initialDomain || 'talentops.ai');
  const [loading, setLoading] = useState(false);
  const [report, setReport] = useState(null);

  const handleInspect = useCallback(async () => {
    if (!domain.trim()) {
      toast.error('Please enter a domain to inspect');
      return;
    }
    setLoading(true);
    try {
      const res = await api.post('/campaigns/inspect-domain-health', { domain });
      if (res.data) {
        setReport(res.data);
        toast.success(`Domain audit complete for ${res.data.domain}`, { id: 'domain-audit-ok' });
      }
    } catch (err) {
      toast.error('Domain inspection failed: ' + (err.response?.data?.detail || err.message), { id: 'domain-audit-err' });
    } finally {
      setLoading(false);
    }
  }, [domain]);

  const didAutoInspectRef = React.useRef(false);
  useEffect(() => {
    if (isOpen && domain && !didAutoInspectRef.current) {
      didAutoInspectRef.current = true;
      handleInspect();
    }
    if (!isOpen) {
      didAutoInspectRef.current = false;
    }
  }, [isOpen, domain, handleInspect]);

  if (!isOpen) return null;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 backdrop-blur-md" style={{ background: 'var(--scrim)' }}>
      <motion.div
        initial={{ opacity: 0, scale: 0.95 }}
        animate={{ opacity: 1, scale: 1 }}
        exit={{ opacity: 0, scale: 0.95 }}
        className="bg-[var(--float)] border border-[var(--card-border)] w-full max-w-2xl rounded-2xl shadow-2xl overflow-hidden flex flex-col max-h-[90vh]" style={{ boxShadow: 'var(--shadow-pop)' }}
      >
        {/* Header */}
        <div className="px-6 py-4 border-b border-[var(--card-border)] flex items-center justify-between bg-[var(--card-bg)]">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-xl bg-[var(--brand-bg)] border border-[var(--brand-border)] text-[var(--brand)] flex items-center justify-center">
              <ShieldCheck className="w-5 h-5" />
            </div>
            <div>
              <h2 className="text-lg font-bold text-[var(--text-primary)] flex items-center gap-2">
                Sender Domain Health & Deliverability
              </h2>
              <p className="text-xs text-[var(--text-muted)]">Audit SPF, DKIM, DMARC & MX records to guarantee cold email deliverability.</p>
            </div>
          </div>
          <button onClick={onClose} className="sylva-circle-btn" aria-label="Close modal">
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Search / Run Bar */}
        <div className="p-6 border-b border-[var(--card-border)] bg-[var(--card-bg)]">
          <div className="flex gap-2">
            <div className="relative flex-1">
              <Globe className="w-4 h-4 text-[var(--text-muted)] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="text"
                value={domain}
                onChange={(e) => setDomain(e.target.value)}
                placeholder="e.g. yourcompany.com or sender@yourcompany.com"
                style={{ paddingLeft: '38px' }}
                className="w-full bg-[var(--well)] border border-[var(--card-border)] rounded-xl pr-3 py-2 text-xs text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:outline-none focus:border-[var(--brand)]"
              />
            </div>
            <button
              onClick={handleInspect}
              disabled={loading}
              className="sylva-btn sylva-btn--primary sylva-btn--sm shrink-0"
            >
              {loading ? <RefreshCw className="w-4 h-4 animate-spin" /> : <ShieldCheck className="w-4 h-4" />}
              Inspect Domain
            </button>
          </div>
        </div>

        {/* Results Area */}
        <div className="p-6 overflow-y-auto space-y-4 flex-1">
          {report ? (
            <>
              {/* Overall Health Banner */}
              <div className={`p-4 rounded-xl border flex items-center justify-between ${
                report.risk_tier === 'low'
                  ? 'bg-[var(--brand-bg)] border-[var(--brand-border)] text-[var(--good)]'
                  : report.risk_tier === 'medium'
                  ? 'bg-[color-mix(in_oklab,var(--sand)_20%,transparent)] border-[color-mix(in_oklab,var(--sand)_38%,transparent)] text-[var(--warning)]'
                  : 'bg-[color-mix(in_oklab,var(--coral)_18%,transparent)] border-[color-mix(in_oklab,var(--coral)_38%,transparent)] text-[var(--bad)]'
              }`}>
                <div>
                  <div className="text-xs font-semibold uppercase tracking-wider">Domain Health Score</div>
                  <div className="text-xl font-bold flex items-center gap-2 mt-0.5">
                    {report.health_score} / 100
                    <span className="text-xs font-normal opacity-90">— {report.status_label}</span>
                  </div>
                </div>
                <div className="text-2xl font-black">{report.health_score}%</div>
              </div>

              {/* Protocol Breakdown Grid */}
              <div className="grid grid-cols-2 gap-3">
                {/* SPF Card */}
                <div className="bg-[var(--well)] border border-[var(--card-border)] rounded-xl p-3.5 space-y-1.5">
                  <div className="flex items-center justify-between text-xs">
                    <span className="font-semibold text-[var(--text-primary)] flex items-center gap-1.5">
                      <Server className="w-3.5 h-3.5 text-[var(--brand)]" />
                      SPF Authentication
                    </span>
                    <span className={`px-2 py-0.5 rounded text-[10px] font-semibold ${
                      report.has_spf ? 'bg-[var(--brand-bg)] text-[var(--good)] border border-[var(--brand-border)]' : 'bg-[color-mix(in_oklab,var(--coral)_16%,transparent)] text-[var(--bad)] border border-[color-mix(in_oklab,var(--coral)_35%,transparent)]'
                    }`}>
                      {report.spf_status}
                    </span>
                  </div>
                  <div className="text-[11px] text-[var(--text-muted)] font-mono truncate">
                    {report.spf_record || 'No SPF TXT record found'}
                  </div>
                </div>

                {/* DMARC Card */}
                <div className="bg-[var(--well)] border border-[var(--card-border)] rounded-xl p-3.5 space-y-1.5">
                  <div className="flex items-center justify-between text-xs">
                    <span className="font-semibold text-[var(--text-primary)] flex items-center gap-1.5">
                      <ShieldCheck className="w-3.5 h-3.5 text-[var(--brand)]" />
                      DMARC Policy
                    </span>
                    <span className={`px-2 py-0.5 rounded text-[10px] font-semibold ${
                      report.has_dmarc ? 'bg-[var(--brand-bg)] text-[var(--good)] border border-[var(--brand-border)]' : 'bg-[color-mix(in_oklab,var(--coral)_16%,transparent)] text-[var(--bad)] border border-[color-mix(in_oklab,var(--coral)_35%,transparent)]'
                    }`}>
                      {report.dmarc_status}
                    </span>
                  </div>
                  <div className="text-[11px] text-[var(--text-muted)] font-mono truncate">
                    {report.dmarc_record || 'No _dmarc record detected'}
                  </div>
                </div>

                {/* MX Routing */}
                <div className="bg-[var(--well)] border border-[var(--card-border)] rounded-xl p-3.5 space-y-1.5">
                  <div className="flex items-center justify-between text-xs">
                    <span className="font-semibold text-[var(--text-primary)] flex items-center gap-1.5">
                      <Globe className="w-3.5 h-3.5 text-[var(--sky)]" />
                      MX Routing
                    </span>
                    <span className={`px-2 py-0.5 rounded text-[10px] font-semibold ${
                      report.has_mx ? 'bg-[var(--brand-bg)] text-[var(--good)] border border-[var(--brand-border)]' : 'bg-[color-mix(in_oklab,var(--coral)_16%,transparent)] text-[var(--bad)] border border-[color-mix(in_oklab,var(--coral)_35%,transparent)]'
                    }`}>
                      {report.has_mx ? 'Active' : 'No MX'}
                    </span>
                  </div>
                  <div className="text-[11px] text-[var(--text-muted)] truncate">
                    {report.mx_records?.join(', ') || 'None'}
                  </div>
                </div>

                {/* DKIM Selectors */}
                <div className="bg-[var(--well)] border border-[var(--card-border)] rounded-xl p-3.5 space-y-1.5">
                  <div className="flex items-center justify-between text-xs">
                    <span className="font-semibold text-[var(--text-primary)] flex items-center gap-1.5">
                      <Key className="w-3.5 h-3.5 text-[var(--warning)]" />
                      DKIM Selectors
                    </span>
                    <span className="sylva-badge" style={{ fontSize: 10 }}>
                      {report.dkim_selectors_found?.length || 0} Found
                    </span>
                  </div>
                  <div className="text-[11px] text-[var(--text-muted)] truncate">
                    {report.dkim_selectors_found?.map(d => d.selector).join(', ') || 'Custom selector configured'}
                  </div>
                </div>
              </div>

              {/* Recommendations */}
              {report.recommendations?.length > 0 && (
                <div className="bg-[var(--well)] border border-[var(--card-border)] rounded-xl p-4 space-y-2">
                  <div className="text-xs font-semibold text-[var(--warning)] flex items-center gap-1.5">
                    <AlertTriangle className="w-3.5 h-3.5" />
                    Deliverability Recommendations
                  </div>
                  <ul className="space-y-1.5 text-xs text-[var(--text-secondary)]">
                    {report.recommendations.map((rec, i) => (
                      <li key={i} className="flex items-start gap-2">
                        <span className="text-[var(--warning)]">•</span>
                        <span>{rec}</span>
                      </li>
                    ))}
                  </ul>
                </div>
              )}
            </>
          ) : (
            <div className="flex flex-col items-center justify-center text-center p-8 text-[var(--text-muted)]">
              <ShieldCheck className="w-10 h-10 text-[var(--text-muted)] mb-3" />
              <div className="text-sm font-semibold text-[var(--text-primary)]">Verify Your Sending Domain</div>
              <p className="text-xs text-[var(--text-muted)] max-w-xs mt-1">
                Enter your outreach domain above to perform a live check of SPF, DMARC, DKIM, and MX configurations.
              </p>
            </div>
          )}
        </div>
      </motion.div>
    </div>
  );
}
