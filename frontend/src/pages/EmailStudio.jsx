import { useState, useMemo, useRef } from 'react';
import {
  ShieldCheck,
  Search,
  Globe,
  ListChecks,
  CheckCircle2,
  AlertTriangle,
  XCircle,
  HelpCircle,
  Copy,
  Check,
  Download,
  Upload,
  Loader2,
  Sparkles,
  Server,
  Mail,
} from 'lucide-react';
import api from '../services/api';

const TABS = [
  { id: 'verify', label: 'Verify Email', icon: ShieldCheck },
  { id: 'find', label: 'Find Email', icon: Search },
  { id: 'domain', label: 'Domain Search', icon: Globe },
  { id: 'bulk', label: 'Bulk Cleaner', icon: ListChecks },
];

const VERDICT_META = {
  verified: {
    label: 'Verified',
    bg: 'var(--tone-lime-bg)',
    ink: 'var(--tone-lime-ink)',
    Icon: CheckCircle2,
  },
  found_publicly: {
    label: 'Found publicly',
    bg: 'var(--tone-sky-bg)',
    ink: 'var(--tone-sky-ink)',
    Icon: Globe,
  },
  guess_catch_all: {
    label: 'Guess (catch-all)',
    bg: 'var(--tone-sand-bg)',
    ink: 'var(--tone-sand-ink)',
    Icon: AlertTriangle,
  },
  guess_unverified: {
    label: 'Guess (unverified)',
    bg: 'var(--pill-bg)',
    ink: 'var(--text-secondary)',
    Icon: HelpCircle,
  },
  invalid: {
    label: 'Invalid',
    bg: 'rgba(239, 68, 68, 0.14)',
    ink: '#f87171',
    Icon: XCircle,
  },
  no_mail_server: {
    label: 'No mail server',
    bg: 'rgba(239, 68, 68, 0.14)',
    ink: '#f87171',
    Icon: XCircle,
  },
};

function VerdictBadge({ verdict, label }) {
  const meta = VERDICT_META[verdict] || VERDICT_META.guess_unverified;
  const Icon = meta.Icon;
  return (
    <span
      className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-xs font-semibold"
      style={{ background: meta.bg, color: meta.ink }}
    >
      <Icon size={13} />
      {label || meta.label}
    </span>
  );
}

function ScoreBar({ score, verdict }) {
  const meta = VERDICT_META[verdict] || VERDICT_META.unknown;
  const clamped = Math.max(0, Math.min(100, Number(score) || 0));
  return (
    <div className="space-y-1">
      <div className="flex items-center justify-between text-xs">
        <span className="text-[var(--text-secondary)]">Confidence Score</span>
        <span className="font-bold text-[var(--text-primary)]">{clamped}%</span>
      </div>
      <div className="w-full h-2 rounded-full overflow-hidden" style={{ background: 'var(--pill-bg)' }}>
        <div
          className="h-full rounded-full transition-all duration-300"
          style={{ width: `${clamped}%`, background: meta.ink }}
        />
      </div>
    </div>
  );
}

function CheckPill({ ok, label, detail }) {
  const bg = ok ? 'var(--tone-lime-bg)' : 'rgba(239, 68, 68, 0.12)';
  const ink = ok ? 'var(--tone-lime-ink)' : '#f87171';
  const Icon = ok ? CheckCircle2 : XCircle;
  return (
    <div
      className="flex items-start gap-2 p-2.5 rounded-lg border border-[var(--card-border)]"
      style={{ background: 'var(--bg-elevated)' }}
    >
      <span
        className="w-5 h-5 rounded-full flex items-center justify-center shrink-0 mt-0.5"
        style={{ background: bg, color: ink }}
      >
        <Icon size={12} />
      </span>
      <div className="min-w-0">
        <div className="text-xs font-semibold text-[var(--text-primary)]">{label}</div>
        {detail ? <div className="text-[11px] text-[var(--text-secondary)]">{detail}</div> : null}
      </div>
    </div>
  );
}

export default function EmailStudio() {
  const [activeTab, setActiveTab] = useState('verify');
  const [copiedKey, setCopiedKey] = useState('');
  const [error, setError] = useState('');

  // Verify tab
  const [verifyEmail, setVerifyEmail] = useState('');
  const [verifyLoading, setVerifyLoading] = useState(false);
  const [verifyResult, setVerifyResult] = useState(null);
  const [cloudNotice, setCloudNotice] = useState(false);

  // Find tab
  const [firstName, setFirstName] = useState('');
  const [lastName, setLastName] = useState('');
  const [findDomain, setFindDomain] = useState('');
  const [findLoading, setFindLoading] = useState(false);
  const [findResult, setFindResult] = useState(null);

  // Domain tab
  const [searchDomain, setSearchDomain] = useState('');
  const [domainLoading, setDomainLoading] = useState(false);
  const [domainResult, setDomainResult] = useState(null);

  // Bulk tab
  const [bulkInput, setBulkInput] = useState('');
  const [bulkLoading, setBulkLoading] = useState(false);
  const [bulkResult, setBulkResult] = useState(null);
  const [bulkFilter, setBulkFilter] = useState('all');
  const fileInputRef = useRef(null);

  const copyText = (text, key) => {
    if (!text) return;
    navigator.clipboard?.writeText(text).catch(() => {});
    setCopiedKey(key);
    setTimeout(() => setCopiedKey(''), 1500);
  };

  const runVerify = async (emailOverride) => {
    const target = (typeof emailOverride === 'string' ? emailOverride : verifyEmail).trim();
    if (!target) return;
    setError('');
    setVerifyLoading(true);
    try {
      const res = await api.post('/api/email-studio/verify', { email: target, run_smtp: true });
      setVerifyResult(res.data?.result || null);
      setCloudNotice(Boolean(res.data?.cloud_mode));
    } catch (err) {
      setError(err.response?.data?.detail || 'Could not verify this email right now.');
    } finally {
      setVerifyLoading(false);
    }
  };

  const runFind = async (e) => {
    if (e) e.preventDefault();
    if (!firstName.trim() || !lastName.trim() || !findDomain.trim()) return;
    setError('');
    setFindLoading(true);
    try {
      const res = await api.post('/api/email-studio/find', {
        first_name: firstName.trim(),
        last_name: lastName.trim(),
        domain: findDomain.trim(),
        run_smtp: true,
      });
      setFindResult(res.data || null);
      setCloudNotice(Boolean(res.data?.cloud_mode));
    } catch (err) {
      setError(err.response?.data?.detail || 'Could not find an email for this person.');
    } finally {
      setFindLoading(false);
    }
  };

  const runDomainSearch = async (e) => {
    if (e) e.preventDefault();
    if (!searchDomain.trim()) return;
    setError('');
    setDomainLoading(true);
    try {
      const res = await api.post('/api/email-studio/domain-search', {
        domain: searchDomain.trim(),
        limit: 50,
      });
      setDomainResult(res.data || null);
    } catch (err) {
      setError(err.response?.data?.detail || 'Could not look up this company domain.');
    } finally {
      setDomainLoading(false);
    }
  };

  const parsedBulkEmails = useMemo(() => {
    return bulkInput
      .split(/[\r\n,;]+/)
      .map((s) => s.trim())
      .filter(Boolean);
  }, [bulkInput]);

  const runBulkVerify = async () => {
    if (!parsedBulkEmails.length) return;
    setError('');
    setBulkLoading(true);
    try {
      const res = await api.post('/api/email-studio/bulk-verify', { emails: parsedBulkEmails });
      setBulkResult(res.data || null);
      setBulkFilter('all');
    } catch (err) {
      setError(err.response?.data?.detail || 'Could not verify this email list.');
    } finally {
      setBulkLoading(false);
    }
  };

  const handleCsvUpload = (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      const text = String(reader.result || '');
      const found = text.match(/[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}/g) || [];
      setBulkInput(Array.from(new Set(found)).join('\n'));
    };
    reader.readAsText(file);
    e.target.value = '';
  };

  const filteredBulkRows = useMemo(() => {
    const rows = bulkResult?.results || [];
    if (bulkFilter === 'all') return rows;
    return rows.filter((r) => r.verdict === bulkFilter);
  }, [bulkResult, bulkFilter]);

  const exportCleanCsv = (onlyValid = false) => {
    const rows = (bulkResult?.results || []).filter((r) => !onlyValid || r.verdict === 'verified' || r.verdict === 'found_publicly');
    if (!rows.length) return;
    const header = 'email,verdict,score,provider,suggestion\n';
    const body = rows
      .map((r) => `"${r.email}","${r.verdict}",${r.score},"${r.provider || ''}","${r.suggestion || ''}"`)
      .join('\n');
    const blob = new Blob([header + body], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = onlyValid ? 'safe_emails.csv' : 'verified_emails.csv';
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
  };

  return (
    <div style={{ maxWidth: 1080, margin: '0 auto', width: '100%', display: 'flex', flexDirection: 'column', gap: 18 }}>
      {/* Header */}
      <div className="sylva-phead">
        <div>
          <h1 className="sylva-phead__title">Email Checker &amp; Finder</h1>
          <p className="sylva-phead__sub">
            Verify any email, find work addresses using your company database patterns, check domain mail servers, and clean bulk lists before sending.
          </p>
        </div>
      </div>

      {/* Tabs */}
      <div className="flex flex-wrap gap-2">
        {TABS.map((t) => {
          const Icon = t.icon;
          const active = activeTab === t.id;
          return (
            <button
              key={t.id}
              type="button"
              onClick={() => { setActiveTab(t.id); setError(''); }}
              className={`sylva-btn ${active ? 'sylva-btn--primary' : 'sylva-btn--glass'}`}
            >
              <Icon size={15} />
              <span>{t.label}</span>
            </button>
          );
        })}
      </div>

      {error && (
        <div className="p-3 rounded-lg border border-red-500/25 bg-red-500/10 text-red-400 text-xs flex items-center gap-2">
          <XCircle size={15} className="shrink-0" />
          <span>{error}</span>
        </div>
      )}

      {cloudNotice && (
        <div className="p-3 rounded-lg border border-[var(--card-border)] text-xs text-[var(--text-secondary)]" style={{ background: 'var(--tone-sky-bg)' }}>
          <strong style={{ color: 'var(--tone-sky-ink)' }}>Cloud mode note:</strong> Format, typo, disposable, role-based, mail server (MX), and database checks run live here. Direct mailbox pings (Port 25) are blocked on free cloud hosting and run automatically when using your local PC.
        </div>
      )}

      {/* TAB 1: VERIFY EMAIL */}
      {activeTab === 'verify' && (
        <div className="space-y-4">
          <section className="sylva-card space-y-3">
            <form
              onSubmit={(e) => { e.preventDefault(); runVerify(); }}
              className="flex flex-col sm:flex-row gap-2.5"
            >
              <div className="flex-1 relative">
                <input
                  type="email"
                  required
                  placeholder="Enter any email address (example: john.doe@company.com)"
                  value={verifyEmail}
                  onChange={(e) => setVerifyEmail(e.target.value)}
                  className="w-full"
                />
              </div>
              <button type="submit" disabled={verifyLoading} className="sylva-btn sylva-btn--primary justify-center">
                {verifyLoading ? <Loader2 size={15} className="animate-spin" /> : <ShieldCheck size={15} />}
                <span>{verifyLoading ? 'Checking...' : 'Verify Email'}</span>
              </button>
            </form>
          </section>

          {verifyResult && (
            <section className="sylva-card space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-3 pb-3 border-b border-[var(--card-border)]">
                <div className="space-y-1">
                  <div className="flex items-center gap-2 flex-wrap">
                    <span className="text-lg font-bold text-[var(--text-primary)]">{verifyResult.email}</span>
                    <VerdictBadge verdict={verifyResult.verdict} label={verifyResult.label} />
                    <button
                      type="button"
                      onClick={() => copyText(verifyResult.email, 'verify')}
                      className="sylva-icon-btn"
                      title="Copy email"
                    >
                      {copiedKey === 'verify' ? <Check size={14} /> : <Copy size={14} />}
                    </button>
                  </div>
                  <div className="text-xs text-[var(--text-secondary)]">
                    {verifyResult.reason}
                  </div>
                  <div className="text-xs text-[var(--text-secondary)] flex items-center gap-2 flex-wrap">
                    <span className="inline-flex items-center gap-1"><Server size={12} /> {verifyResult.provider}</span>
                    {verifyResult.known_contact && (
                      <span className="inline-flex items-center gap-1" style={{ color: 'var(--tone-lime-ink)' }}>
                        <Sparkles size={12} /> Known contact: {verifyResult.known_contact.name}
                      </span>
                    )}
                  </div>
                </div>
                <div className="w-full sm:w-56">
                  <ScoreBar score={verifyResult.score} verdict={verifyResult.verdict} />
                </div>
              </div>

              {verifyResult.suggestion && (
                <div className="p-3 rounded-lg border border-[var(--card-border)] flex flex-wrap items-center justify-between gap-2" style={{ background: 'var(--tone-sand-bg)' }}>
                  <span className="text-xs" style={{ color: 'var(--tone-sand-ink)' }}>
                    Possible typo detected. Did you mean <strong>{verifyResult.suggestion}</strong>?
                  </span>
                  <button
                    type="button"
                    className="sylva-btn sylva-btn--glass text-xs"
                    onClick={() => {
                      setVerifyEmail(verifyResult.suggestion);
                      runVerify(verifyResult.suggestion);
                    }}
                  >
                    Check {verifyResult.suggestion}
                  </button>
                </div>
              )}

              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2.5">
                <CheckPill ok={verifyResult.checks?.syntax} label="Email Format" detail={verifyResult.checks?.syntax ? 'Valid syntax' : 'Invalid syntax'} />
                <CheckPill ok={verifyResult.checks?.mx} label="Mail Server (MX)" detail={verifyResult.checks?.mx ? verifyResult.provider : 'No active mail server'} />
                <CheckPill ok={!verifyResult.checks?.disposable} label="Not Disposable" detail={verifyResult.checks?.disposable ? 'Throwaway inbox' : 'Real domain'} />
                <CheckPill ok={verifyResult.checks?.typo_free} label="Typo Check" detail={verifyResult.checks?.typo_free ? 'No typos found' : 'Check domain spelling'} />
                <CheckPill ok={!verifyResult.checks?.role_account} label="Personal Mailbox" detail={verifyResult.checks?.role_account ? 'Shared role inbox' : 'Individual person'} />
                <CheckPill ok={!verifyResult.checks?.free_provider} label="Work Domain" detail={verifyResult.checks?.free_provider ? 'Free personal provider' : 'Company domain'} />
                <CheckPill ok={verifyResult.checks?.known_in_db} label="In Your Database" detail={verifyResult.checks?.known_in_db ? 'Matched existing record' : 'New address'} />
                <CheckPill
                  ok={verifyResult.checks?.smtp === 'accepted'}
                  label="Mailbox Ping"
                  detail={verifyResult.checks?.smtp === 'accepted' ? 'Server confirmed' : verifyResult.checks?.smtp === 'rejected' ? 'Rejected by server' : 'Not confirmed live'}
                />
              </div>

              {verifyResult.reasons?.length > 0 && (
                <div className="pt-2 space-y-1">
                  <div className="text-[11px] uppercase font-bold text-[var(--text-muted)]">Summary</div>
                  <ul className="m-0 pl-5 text-xs text-[var(--text-secondary)] space-y-1">
                    {verifyResult.reasons.map((r, i) => <li key={i}>{r}</li>)}
                  </ul>
                </div>
              )}
            </section>
          )}
        </div>
      )}

      {/* TAB 2: FIND EMAIL */}
      {activeTab === 'find' && (
        <div className="space-y-4">
          <section className="sylva-card">
            <form onSubmit={runFind} className="grid grid-cols-1 sm:grid-cols-4 gap-2.5">
              <input
                type="text"
                required
                placeholder="First name"
                value={firstName}
                onChange={(e) => setFirstName(e.target.value)}
              />
              <input
                type="text"
                required
                placeholder="Last name"
                value={lastName}
                onChange={(e) => setLastName(e.target.value)}
              />
              <input
                type="text"
                required
                placeholder="Company domain (stripe.com)"
                value={findDomain}
                onChange={(e) => setFindDomain(e.target.value)}
              />
              <button type="submit" disabled={findLoading} className="sylva-btn sylva-btn--primary justify-center">
                {findLoading ? <Loader2 size={15} className="animate-spin" /> : <Search size={15} />}
                <span>{findLoading ? 'Finding...' : 'Find Email'}</span>
              </button>
            </form>
          </section>

          {findResult?.best_match && (
            <section className="sylva-card space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-3 pb-3 border-b border-[var(--card-border)]">
                <div className="space-y-1">
                  <div className="text-[11px] uppercase font-bold text-[var(--text-muted)]">Best Match</div>
                  <div className="flex items-center gap-2 flex-wrap">
                    <span className="text-lg font-bold text-[var(--text-primary)]">{findResult.best_match.email}</span>
                    {findResult.best_match.verdict !== 'guess_unverified' && (
                      <VerdictBadge verdict={findResult.best_match.verdict} label={findResult.best_match.label} />
                    )}
                    <button
                      type="button"
                      onClick={() => copyText(findResult.best_match.email, 'best')}
                      className="sylva-icon-btn"
                      title="Copy email"
                    >
                      {copiedKey === 'best' ? <Check size={14} /> : <Copy size={14} />}
                    </button>
                  </div>
                  {findResult.best_match.web_evidence?.url && (
                    <a
                      href={findResult.best_match.web_evidence.url}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-1 text-[11px] font-semibold mt-1"
                      style={{ color: 'var(--tone-sky-ink)', textDecoration: 'underline' }}
                    >
                      <Globe size={11} />
                      <span>Source: {findResult.best_match.web_evidence.title || findResult.best_match.web_evidence.url}</span>
                    </a>
                  )}
                </div>
                <div className="w-full sm:w-52">
                  <ScoreBar score={findResult.best_match.score} verdict={findResult.best_match.verdict} />
                </div>
              </div>

              {(findResult.candidates || []).slice(1, 5).length > 0 && (
                <div className="divide-y divide-[var(--card-border)]">
                  {(findResult.candidates || []).slice(1, 5).map((c) => (
                    <div key={c.email} className="py-2.5 flex items-center justify-between gap-3 text-xs">
                      <span className="font-medium text-[var(--text-primary)] truncate">{c.email}</span>
                      <div className="flex items-center gap-2.5 shrink-0">
                        {c.verdict !== 'guess_unverified' && (
                          <VerdictBadge verdict={c.verdict} label={c.label} />
                        )}
                        <span className="font-semibold text-[var(--text-primary)] w-9 text-right">{c.score}%</span>
                        <button
                          type="button"
                          onClick={() => copyText(c.email, c.email)}
                          className="sylva-icon-btn"
                          title="Copy email"
                        >
                          {copiedKey === c.email ? <Check size={13} /> : <Copy size={13} />}
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </section>
          )}
        </div>
      )}

      {/* TAB 3: DOMAIN SEARCH */}
      {activeTab === 'domain' && (
        <div className="space-y-4">
          <section className="sylva-card">
            <form onSubmit={runDomainSearch} className="flex flex-col sm:flex-row gap-2.5">
              <input
                type="text"
                required
                placeholder="Enter company domain (example: technovion.com)"
                value={searchDomain}
                onChange={(e) => setSearchDomain(e.target.value)}
                className="flex-1"
              />
              <button type="submit" disabled={domainLoading} className="sylva-btn sylva-btn--primary justify-center">
                {domainLoading ? <Loader2 size={15} className="animate-spin" /> : <Globe size={15} />}
                <span>{domainLoading ? 'Searching...' : 'Search Domain'}</span>
              </button>
            </form>
          </section>

          {domainResult && (
            <section className="sylva-card space-y-4">
              <div className="grid grid-cols-1 sm:grid-cols-4 gap-3">
                <div className="p-3 rounded-lg border border-[var(--card-border)]" style={{ background: 'var(--bg-elevated)' }}>
                  <div className="text-[10px] uppercase font-bold text-[var(--text-muted)]">Domain</div>
                  <div className="text-sm font-bold text-[var(--text-primary)] mt-0.5">{domainResult.domain}</div>
                </div>
                <div className="p-3 rounded-lg border border-[var(--card-border)]" style={{ background: 'var(--bg-elevated)' }}>
                  <div className="text-[10px] uppercase font-bold text-[var(--text-muted)]">Mail Provider</div>
                  <div className="text-sm font-bold text-[var(--text-primary)] mt-0.5">{domainResult.provider}</div>
                </div>
                <div className="p-3 rounded-lg border border-[var(--card-border)]" style={{ background: 'var(--bg-elevated)' }}>
                  <div className="text-[10px] uppercase font-bold text-[var(--text-muted)]">Email Pattern</div>
                  <div className="text-sm font-bold text-[var(--text-primary)] mt-0.5">{domainResult.detected_pattern || 'Not enough data'}</div>
                </div>
                <div className="p-3 rounded-lg border border-[var(--card-border)]" style={{ background: 'var(--bg-elevated)' }}>
                  <div className="text-[10px] uppercase font-bold text-[var(--text-muted)]">Known Contacts</div>
                  <div className="text-sm font-bold text-[var(--text-primary)] mt-0.5">{domainResult.total_contacts}</div>
                </div>
              </div>

              {(domainResult.contacts || []).length > 0 ? (
                <div className="overflow-x-auto">
                  <table className="w-full text-xs">
                    <thead>
                      <tr className="text-left text-[var(--text-muted)] border-b border-[var(--card-border)]">
                        <th className="py-2 pr-3">Name</th>
                        <th className="py-2 pr-3">Email</th>
                        <th className="py-2 pr-3">Title</th>
                        <th className="py-2 pr-3">Pattern</th>
                        <th className="py-2 text-right">Copy</th>
                      </tr>
                    </thead>
                    <tbody>
                      {domainResult.contacts.map((c, idx) => (
                        <tr key={`${c.email}-${idx}`} className="border-b border-[var(--card-border)] last:border-b-0">
                          <td className="py-2 pr-3 font-medium text-[var(--text-primary)]">{c.name}</td>
                          <td className="py-2 pr-3 text-[var(--text-primary)]">{c.email}</td>
                          <td className="py-2 pr-3 text-[var(--text-secondary)]">{c.title || '—'}</td>
                          <td className="py-2 pr-3 text-[var(--text-secondary)]">{c.pattern || '—'}</td>
                          <td className="py-2 text-right">
                            <button type="button" onClick={() => copyText(c.email, `d-${idx}`)} className="sylva-icon-btn">
                              {copiedKey === `d-${idx}` ? <Check size={13} /> : <Copy size={13} />}
                            </button>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              ) : (
                <div className="text-xs text-[var(--text-secondary)] p-4 rounded-lg border border-[var(--card-border)]" style={{ background: 'var(--bg-elevated)' }}>
                  <Mail size={14} className="inline mr-1.5" />
                  {domainResult.store_loaded
                    ? 'No contacts found for this domain in your database yet.'
                    : 'Your recruiter database is not loaded on this cloud worker right now. Mail server (MX) details above are live.'}
                </div>
              )}
            </section>
          )}
        </div>
      )}

      {/* TAB 4: BULK CLEANER */}
      {activeTab === 'bulk' && (
        <div className="space-y-4">
          <section className="sylva-card space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="text-xs text-[var(--text-secondary)]">
                Paste up to <strong>200</strong> emails (one per line or comma-separated), or upload a CSV file.
              </div>
              <div className="flex items-center gap-2">
                <input ref={fileInputRef} type="file" accept=".csv,.txt" className="hidden" onChange={handleCsvUpload} />
                <button type="button" className="sylva-btn sylva-btn--glass text-xs" onClick={() => fileInputRef.current?.click()}>
                  <Upload size={14} />
                  <span>Upload CSV</span>
                </button>
              </div>
            </div>
            <textarea
              rows={6}
              placeholder={"john@company.com\nsarah@gmial.com\ninfo@company.com\nfake@mailinator.com"}
              value={bulkInput}
              onChange={(e) => setBulkInput(e.target.value)}
              className="w-full"
              style={{ fontFamily: 'var(--mono)', fontSize: 12.5 }}
            />
            <div className="flex items-center justify-between gap-2 flex-wrap">
              <span className="text-xs text-[var(--text-muted)]">{parsedBulkEmails.length} email(s) ready</span>
              <button
                type="button"
                disabled={bulkLoading || parsedBulkEmails.length === 0}
                onClick={runBulkVerify}
                className="sylva-btn sylva-btn--primary"
              >
                {bulkLoading ? <Loader2 size={15} className="animate-spin" /> : <ListChecks size={15} />}
                <span>{bulkLoading ? 'Cleaning List...' : 'Verify List'}</span>
              </button>
            </div>
          </section>

          {bulkResult?.summary && (
            <section className="sylva-card space-y-4">
              <div className="grid grid-cols-2 sm:grid-cols-6 gap-2.5">
                <div className="p-3 rounded-lg border border-[var(--card-border)]" style={{ background: 'var(--bg-elevated)' }}>
                  <div className="text-[10px] uppercase font-bold text-[var(--text-muted)]">Checked</div>
                  <div className="text-base font-bold text-[var(--text-primary)]">{bulkResult.summary.total}</div>
                </div>
                <div className="p-3 rounded-lg border border-[var(--card-border)]" style={{ background: 'var(--tone-lime-bg)' }}>
                  <div className="text-[10px] uppercase font-bold" style={{ color: 'var(--tone-lime-ink)' }}>Valid</div>
                  <div className="text-base font-bold" style={{ color: 'var(--tone-lime-ink)' }}>{bulkResult.summary.valid}</div>
                </div>
                <div className="p-3 rounded-lg border border-[var(--card-border)]" style={{ background: 'var(--tone-sand-bg)' }}>
                  <div className="text-[10px] uppercase font-bold" style={{ color: 'var(--tone-sand-ink)' }}>Risky</div>
                  <div className="text-base font-bold" style={{ color: 'var(--tone-sand-ink)' }}>{bulkResult.summary.risky}</div>
                </div>
                <div className="p-3 rounded-lg border border-[var(--card-border)]" style={{ background: 'rgba(239, 68, 68, 0.12)' }}>
                  <div className="text-[10px] uppercase font-bold text-red-400">Invalid</div>
                  <div className="text-base font-bold text-red-400">{bulkResult.summary.invalid}</div>
                </div>
                <div className="p-3 rounded-lg border border-[var(--card-border)]" style={{ background: 'var(--bg-elevated)' }}>
                  <div className="text-[10px] uppercase font-bold text-[var(--text-muted)]">Bounce Risk</div>
                  <div className="text-base font-bold text-[var(--text-primary)]">{bulkResult.summary.bounce_risk_pct}%</div>
                </div>
                <div className="p-3 rounded-lg border border-[var(--card-border)]" style={{ background: 'var(--bg-elevated)' }}>
                  <div className="text-[10px] uppercase font-bold text-[var(--text-muted)]">Duplicates</div>
                  <div className="text-base font-bold text-[var(--text-primary)]">{bulkResult.summary.duplicates_removed}</div>
                </div>
              </div>

              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex flex-wrap gap-1.5">
                  {[
                    ['all', 'All'],
                    ['verified', 'Verified'],
                    ['found_publicly', 'Found publicly'],
                    ['guess_catch_all', 'Guess (catch-all)'],
                    ['guess_unverified', 'Guess (unverified)'],
                    ['invalid', 'Invalid'],
                    ['no_mail_server', 'No mail server'],
                  ].map(([key, labelText]) => (
                    <button
                      key={key}
                      type="button"
                      onClick={() => setBulkFilter(key)}
                      className={`sylva-btn text-xs ${bulkFilter === key ? 'sylva-btn--primary' : 'sylva-btn--glass'}`}
                    >
                      {labelText}
                    </button>
                  ))}
                </div>
                <div className="flex flex-wrap gap-2">
                  <button
                    type="button"
                    className="sylva-btn sylva-btn--glass text-xs"
                    onClick={() => copyText((bulkResult.results || []).filter((r) => r.verdict === 'valid').map((r) => r.email).join('\n'), 'safe-list')}
                  >
                    {copiedKey === 'safe-list' ? <Check size={13} /> : <Copy size={13} />}
                    <span>{copiedKey === 'safe-list' ? 'Copied!' : 'Copy Valid'}</span>
                  </button>
                  <button type="button" className="sylva-btn sylva-btn--glass text-xs" onClick={() => exportCleanCsv(true)}>
                    <Download size={13} />
                    <span>Export Valid CSV</span>
                  </button>
                </div>
              </div>

              <div className="overflow-x-auto">
                <table className="w-full text-xs">
                  <thead>
                    <tr className="text-left text-[var(--text-muted)] border-b border-[var(--card-border)]">
                      <th className="py-2 pr-3">Email</th>
                      <th className="py-2 pr-3">Status</th>
                      <th className="py-2 pr-3">Score</th>
                      <th className="py-2 pr-3">Mail Provider</th>
                      <th className="py-2">Notes</th>
                    </tr>
                  </thead>
                  <tbody>
                    {filteredBulkRows.map((r) => (
                      <tr key={r.email} className="border-b border-[var(--card-border)] last:border-b-0">
                        <td className="py-2 pr-3 font-medium text-[var(--text-primary)]">{r.email}</td>
                        <td className="py-2 pr-3"><VerdictBadge verdict={r.verdict} label={r.label} /></td>
                        <td className="py-2 pr-3 font-semibold text-[var(--text-primary)]">{r.score}%</td>
                        <td className="py-2 pr-3 text-[var(--text-secondary)]">{r.provider}</td>
                        <td className="py-2 text-[var(--text-secondary)]">
                          {r.suggestion ? `Did you mean ${r.suggestion}?` : (r.reasons?.[0] || '—')}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </section>
          )}
        </div>
      )}
    </div>
  );
}
