import React, { useState, useEffect } from 'react';
import api from '../services/api';
import { Puzzle, Download, CheckCircle, Copy, ShieldCheck, Zap, Globe, Sparkles, RefreshCw, Users, Building, Activity, Wifi, Terminal, UserCheck } from 'lucide-react';
import toast from 'react-hot-toast';

export default function ExtensionHub() {
  const [codes, setCodes] = useState([]);
  const [summary, setSummary] = useState(null);
  const [liveFeed, setLiveFeed] = useState([]);
  const [loading, setLoading] = useState(true);
  const [generating, setGenerating] = useState(false);
  const [copiedCode, setCopiedCode] = useState(false);
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [harvestStats, setHarvestStats] = useState(null);

  const fetchAllData = async (silent = false) => {
    if (!silent) setLoading(true);
    else setIsRefreshing(true);

    try {
      const [codesRes, summaryRes, catalogRes, feedRes, harvestStatsRes] = await Promise.all([
        api.get('/recruiters/extension/codes').catch(() => ({ data: [] })),
        api.get('/recruiters/extension/live-summary').catch(() => ({ data: null })),
        api.get('/analytics/dashboard').catch(() => ({ data: null })),
        api.get('/recruiters/extension/live-feed?limit=10').catch(() => ({ data: { feed: [] } })),
        api.get('/api/enrichment/web-harvest-stats').catch(() => ({ data: null })),
      ]);

      const rawCodes = codesRes?.data;
      const parsedCodes = Array.isArray(rawCodes)
        ? rawCodes
        : Array.isArray(rawCodes?.codes)
        ? rawCodes.codes
        : [];
      setCodes(parsedCodes);
      const extensionSummary = summaryRes?.data && typeof summaryRes.data === 'object' ? summaryRes.data : {};
      const catalog = catalogRes?.data;
      setSummary({
        ...extensionSummary,
        total_recruiters: catalog?.recruiters?.total ?? null,
        total_companies: catalog?.companies?.total ?? null,
      });
      if (Array.isArray(feedRes?.data?.feed)) setLiveFeed(feedRes.data.feed);
      if (harvestStatsRes?.data?.web_harvest_engine) setHarvestStats(harvestStatsRes.data.web_harvest_engine);
    } catch (e) {
      console.error('Error fetching extension hub data', e);
    } finally {
      setLoading(false);
      setIsRefreshing(false);
    }
  };

  useEffect(() => {
    fetchAllData();
    // Auto-sync real-time updates every 25 seconds (pause when hidden)
    const interval = setInterval(() => {
      if (typeof document !== 'undefined' && document.hidden) return;
      fetchAllData(true);
    }, 25000);
    return () => clearInterval(interval);
  }, []);

  const handleDownload = () => {
    const token = localStorage.getItem('token') || '';
    const downloadUrl = `https://talentopsai-1.onrender.com/recruiters/extension/download${token ? `?user_token=${encodeURIComponent(token)}` : ''}`;
    const a = document.createElement('a');
    a.href = downloadUrl;
    a.download = 'talentops-scout-extension.zip';
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    toast.success('Pre-activated extension package downloaded!');
  };

  const handleGenerateCode = async () => {
    setGenerating(true);
    try {
      const res = await api.post('/recruiters/extension/codes', {
        label: `User Scout Code ${new Date().toLocaleDateString()}`,
        max_uses: -1,
      });
      toast.success(`Generated: ${res.data.code}`);
      await fetchAllData(true);
    } catch (e) {
      toast.error('Failed to generate code');
    } finally {
      setGenerating(false);
    }
  };

  const activeCode = (Array.isArray(codes) ? codes.find(c => c && c.is_active)?.code : null) || 'TALENTOPS-AUTO-SCOUT';

  return (
    <div className="page-container page-enter" style={{ padding: '0 clamp(8px, 2vw, 24px) 80px', maxWidth: 1100, margin: '0 auto', width: '100%' }}>
      {/* Header */}
      <header style={{ paddingTop: 32, marginBottom: 28, display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', flexWrap: 'wrap', gap: 16 }}>
        <div>
          <div style={{ display: 'flex', alignItems: 'center', gap: 10, marginBottom: 8 }}>
            <div style={{
              background: 'var(--brand-bg)',
              border: '1px solid var(--brand-border)',
              color: 'var(--brand)',
              width: 38, height: 38, borderRadius: 10, display: 'flex', alignItems: 'center', justifyContent: 'center'
            }}>
              <Puzzle size={20} />
            </div>
            <h1 className="page-title" style={{ fontSize: 24, fontWeight: 700, color: 'var(--text-primary)', margin: 0 }}>
              Talent Scout Extension & Live Sync Hub
            </h1>
          </div>
          <p style={{ color: 'var(--text-secondary)', fontSize: 14, margin: 0 }}>
            Captures sourcing observations in real time. Only stable profile or contact anchors auto-ingest; ambiguous captures are held for review.
          </p>
        </div>

        <div style={{ display: 'flex', gap: 10, alignItems: 'center', flexWrap: 'wrap' }}>
          <button
            onClick={() => fetchAllData(true)}
            className="sylva-btn sylva-btn--glass sylva-btn--sm"
          >
            <RefreshCw size={14} className={isRefreshing ? 'animate-spin' : ''} />
            <span>Sync</span>
          </button>

          <button
            onClick={handleDownload}
            className="sylva-btn sylva-btn--primary"
          >
            <Download size={16} />
            <span>⚡ 1-Click Pre-Activated Download</span>
          </button>
        </div>
      </header>

      {/* Network-Wide Live Synchronization Metrics */}
      <div style={{
        display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(210px, 1fr))', gap: 16, marginBottom: 28
      }}>
        <div className="sylva-card" style={{ padding: '16px 20px' }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 6 }}>
            <span style={{ fontSize: 11, fontWeight: 700, color: 'var(--text-muted)', textTransform: 'uppercase' }}>Verified Recruiters</span>
            <Users size={16} color="var(--text-secondary)" />
          </div>
          <div style={{ fontSize: 22, fontWeight: 800, color: 'var(--text-primary)' }}>
            {summary?.total_recruiters != null ? summary.total_recruiters.toLocaleString() : 'Unavailable'}
          </div>
          <span style={{ fontSize: 11, color: 'var(--good)', fontWeight: 600 }}>● Network verified</span>
        </div>

        <div className="sylva-card" style={{ padding: '16px 20px' }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 6 }}>
            <span style={{ fontSize: 11, fontWeight: 700, color: 'var(--text-muted)', textTransform: 'uppercase' }}>Enriched Companies</span>
            <Building size={16} color="var(--text-muted)" />
          </div>
          <div style={{ fontSize: 22, fontWeight: 800, color: 'var(--text-primary)' }}>
            {summary?.total_companies != null ? summary.total_companies.toLocaleString() : 'Unavailable'}
          </div>
          <span style={{ fontSize: 11, color: 'var(--text-muted)', fontWeight: 600 }}>Direct corporate domains</span>
        </div>

        <div className="sylva-card" style={{ padding: '16px 20px' }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 6 }}>
            <span style={{ fontSize: 11, fontWeight: 700, color: 'var(--text-muted)', textTransform: 'uppercase' }}>Active Scout Nodes</span>
            <Wifi size={16} color="var(--good)" />
          </div>
          <div style={{ fontSize: 22, fontWeight: 800, color: 'var(--text-primary)' }}>
            {summary?.active_scouts != null ? summary.active_scouts : 0} Connected
          </div>
          <span style={{ fontSize: 11, color: 'var(--text-muted)' }}>Real-time telemetry</span>
        </div>

        <div className="sylva-card" style={{ padding: '16px 20px' }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 6 }}>
            <span style={{ fontSize: 11, fontWeight: 700, color: 'var(--text-muted)', textTransform: 'uppercase' }}>Live Database Sync</span>
            <Activity size={16} color="var(--brand)" />
          </div>
          <div style={{ fontSize: 22, fontWeight: 800, color: 'var(--text-primary)', display: 'flex', alignItems: 'center', gap: 6 }}>
            <span style={{ width: 8, height: 8, borderRadius: '50%', background: 'var(--good)', display: 'inline-block' }} />
            Active Sync
          </div>
          <span style={{ fontSize: 11, color: 'var(--text-muted)' }}>Pre-configured & Bound</span>
        </div>
      </div>

      {/* Hero Overview & Pre-Activated Status Card */}
      <div className="sylva-card" style={{
        padding: '24px 28px',
        display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 290px), 1fr))', gap: 24, marginBottom: 28, alignItems: 'center'
      }}>
        <div>
          <div className="sylva-badge sylva-badge--lime" style={{ marginBottom: 12 }}>
            <span style={{ width: 6, height: 6, borderRadius: '50%', background: 'var(--good)' }} />
            Zero-Touch Instant Auto-Binding
          </div>
          <h2 style={{ fontSize: 18, fontWeight: 700, color: 'var(--text-primary)', margin: '0 0 8px' }}>
            Pre-Configured Extension Package
          </h2>
          <p style={{ color: 'var(--text-secondary)', fontSize: 13, lineHeight: 1.5, margin: 0 }}>
            Your download is pre-loaded with your account credentials. When loaded in Chrome, it connects immediately with <b>zero code entry</b>. All candidate profiles you or your team encounter on LinkedIn, ZoomInfo, Apollo, Gmail, Outlook, or job portals stream into your shared database seamlessly with built-in geographic enforcement (90% North America, 10% UK/South America) for targeted talent discovery.
          </p>
        </div>

        {/* Activation Code Box */}
        <div style={{
          background: 'var(--well)', border: '1px solid var(--card-border)', borderRadius: 16, padding: '18px 20px'
        }}>
          <div style={{ fontSize: 11, fontWeight: 600, color: 'var(--text-muted)', textTransform: 'uppercase', letterSpacing: '0.5px', marginBottom: 6 }}>
            Universal Pre-Activated Key
          </div>
          <div style={{
            display: 'flex', alignItems: 'center', justifyContent: 'space-between',
            background: 'var(--float)', border: '1px solid var(--card-border)', borderRadius: 10, padding: '8px 12px', marginTop: 6
          }}>
            <span style={{ fontFamily: 'var(--mono)', fontSize: 15, fontWeight: 700, color: 'var(--text-primary)', letterSpacing: 1 }}>
              {activeCode}
            </span>
            <button
              onClick={() => {
                navigator.clipboard.writeText(activeCode);
                setCopiedCode(true);
                toast.success('Activation code copied!');
                setTimeout(() => setCopiedCode(false), 2000);
              }}
              className="sylva-btn sylva-btn--primary sylva-btn--sm"
            >
              {copiedCode ? <CheckCircle size={14} /> : <Copy size={14} />}
              <span>{copiedCode ? 'Copied' : 'Copy'}</span>
            </button>
          </div>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginTop: 12 }}>
            <span style={{ fontSize: 11, color: 'var(--text-muted)' }}>Auto-activates on load</span>
            <button
              onClick={handleGenerateCode}
              disabled={generating}
              style={{
                background: 'none', border: 'none', color: 'var(--text-secondary)', fontSize: 11, fontWeight: 600,
                cursor: 'pointer', textDecoration: 'underline'
              }}
            >
              {generating ? 'Generating...' : '+ Generate New Key'}
            </button>
          </div>
        </div>
      </div>

      {/* Live Stream: Real-Time Synced Database Additions */}
      <div className="sylva-card" style={{
        padding: '22px 24px', marginBottom: 28
      }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 16, flexWrap: 'wrap', gap: 8 }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            <span style={{ width: 8, height: 8, borderRadius: '50%', background: 'var(--good)' }} />
            <h3 style={{ fontSize: 15, fontWeight: 700, color: 'var(--text-primary)', margin: 0 }}>
              Live Traceable Discovery Stream
            </h3>
          </div>
          <span style={{ fontSize: 12, color: 'var(--text-secondary)' }}>
            ⚡ Real-time verified discoveries only • Complete audit provenance
          </span>
        </div>

        {liveFeed.length === 0 ? (
          <div style={{ textAlign: 'center', padding: '28px 0', color: 'var(--text-muted)', fontSize: 13 }}>
            📡 No live captures yet in this browser session. Waiting for screen change or navigation...
          </div>
        ) : (
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(270px, 1fr))', gap: 12 }}>
            {liveFeed.map((item, idx) => {
              const isNew = item.db_action === 'NEW_DISCOVERY' || !item.db_action;
              const isEnriched = item.db_action === 'ENRICHED';
              const tagLabel = isNew ? 'NEW DISCOVERY' : isEnriched ? 'ENRICHED' : 'PREVIOUSLY KNOWN';
              const badgeCls = isNew ? 'sylva-badge sylva-badge--lime' : isEnriched ? 'sylva-badge sylva-badge--sky' : 'sylva-badge';

              return (
                <div key={idx} style={{
                  background: 'var(--well)', border: '1px solid var(--card-border)', borderRadius: 12, padding: '12px 14px',
                  display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 10
                }}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: 10, minWidth: 0 }}>
                    <div style={{
                      width: 32, height: 32, borderRadius: 8, background: 'var(--well-2)',
                      display: 'flex', alignItems: 'center', justifyContent: 'center', color: 'var(--text-secondary)',
                      fontWeight: 700, fontSize: 13, flexShrink: 0
                    }}>
                      {item.recruiter_name ? item.recruiter_name.charAt(0) : 'R'}
                    </div>
                    <div style={{ minWidth: 0 }}>
                      <div style={{ fontSize: 13, fontWeight: 700, color: 'var(--text-primary)' }}>
                        {item.recruiter_name}
                      </div>
                      <div style={{ fontSize: 11, color: 'var(--text-secondary)' }}>
                        {item.company_name || 'Corporate'} • {item.title || 'Recruiter'}
                      </div>
                      <div style={{ fontSize: 10, color: 'var(--text-muted)', marginTop: 2, fontFamily: 'var(--mono)' }}>
                        {item.discovery_id || `DISC-R${item.recruiter_id || idx}`} • {item.extraction_source || 'Visual + DOM'}
                      </div>
                    </div>
                  </div>
                  <span className={badgeCls} style={{ fontSize: 9, padding: '2px 7px' }}>
                    {tagLabel}
                  </span>
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* 1-Click Fast Setup Instructions */}
      <div className="sylva-card" style={{
        padding: '24px 28px'
      }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 16, flexWrap: 'wrap', gap: 8 }}>
          <h3 style={{ fontSize: 16, fontWeight: 700, color: 'var(--text-primary)', margin: 0 }}>
            🚀 Instant 1-Click Setup
          </h3>
          <span style={{ fontSize: 12, color: 'var(--brand)', fontWeight: 600 }}>
            Includes 1-Click Windows Auto-Installer (.bat)
          </span>
        </div>

        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))', gap: 18 }}>
          <div style={{ background: 'var(--well)', border: '1px solid var(--card-border)', borderRadius: 12, padding: 16 }}>
            <div style={{ color: 'var(--tone-sky-ink)', fontWeight: 800, fontSize: 13, marginBottom: 4 }}>1. Download & Unzip</div>
            <div style={{ fontSize: 12, color: 'var(--text-secondary)', lineHeight: 1.4 }}>
              Click <b>1-Click Pre-Activated Download</b> and extract the folder to your computer.
            </div>
          </div>
          <div style={{ background: 'var(--well)', border: '1px solid var(--card-border)', borderRadius: 12, padding: 16 }}>
            <div style={{ color: 'var(--brand)', fontWeight: 800, fontSize: 13, marginBottom: 4 }}>2. Open chrome://extensions</div>
            <div style={{ fontSize: 12, color: 'var(--text-secondary)', lineHeight: 1.4 }}>
              Open <code>chrome://extensions/</code> in Chrome and toggle <b>Developer mode</b> (top right).
            </div>
          </div>
          <div style={{ background: 'var(--well)', border: '1px solid var(--card-border)', borderRadius: 12, padding: 16 }}>
            <div style={{ color: 'var(--good)', fontWeight: 800, fontSize: 13, marginBottom: 4 }}>3. Load Unpacked</div>
            <div style={{ fontSize: 12, color: 'var(--text-secondary)', lineHeight: 1.4 }}>
              Click <b>Load unpacked</b> and select the unzipped folder. It immediately connects with zero codes needed!
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
