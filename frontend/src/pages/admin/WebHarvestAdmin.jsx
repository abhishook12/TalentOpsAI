import toast from 'react-hot-toast';
import React, { useState, useEffect } from 'react';
import api from '../../services/api';
import {
  Globe,
  RefreshCw,
  CheckCircle2,
  AlertTriangle,
  ExternalLink,
  ShieldCheck,
  Server,
  Layers,
  ArrowUpRight,
  Filter,
  Search,
  Activity,
  Radio,
  Clock,
  CloudOff,
  CloudUpload,
  Database,
  TrendingUp,
  Sparkles,
  UserCheck,
  Wrench
} from 'lucide-react';

export default function WebHarvestAdmin() {
  const [stats, setStats] = useState(null);
  const [multiSourceStats, setMultiSourceStats] = useState(null);
  const [reports, setReports] = useState([]);
  const [loading, setLoading] = useState(true);
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [filterStatus, setFilterStatus] = useState('COMMITTED');
  const [filterEntityType, setFilterEntityType] = useState('ALL');
  const [searchTerm, setSearchTerm] = useState('');

  // Offline buffer state
  const [offlineBuffer, setOfflineBuffer] = useState(null);
  const [isFlushing, setIsFlushing] = useState(false);
  const [flushResult, setFlushResult] = useState(null);

  // Demand-Driven Priority Queue State
  const [priorityTargetInput, setPriorityTargetInput] = useState('');
  const [isQueueing, setIsQueueing] = useState(false);

  // Campaign Outreach Bridge State
  const [campaigns, setCampaigns] = useState([]);
  const [selectedCandidate, setSelectedCandidate] = useState(null);
  const [selectedCampaignId, setSelectedCampaignId] = useState('');
  const [isPushingCampaign, setIsPushingCampaign] = useState(false);
  const [campaignFeedback, setCampaignFeedback] = useState(null);

  // Hover state for table rows
  const [hoveredRow, setHoveredRow] = useState(null);
  const [existingEnricherStats, setExistingEnricherStats] = useState(null);
  const [isHealingCycleRunning, setIsHealingCycleRunning] = useState(false);


    const handleTriggerHealingPass = async () => {
    setIsHealingCycleRunning(true);
    const toastId = toast.loading('Running deep web candidate enrichment & healing pass...');
    try {
      const res = await api.post('/api/enrichment/web-enricher/trigger-cycle?limit=5');
      if (res.data?.success) {
        const enriched = res.data.enriched_count || 0;
        toast.success(`Healing cycle complete: ${enriched} candidate(s) enriched & repaired!`, { id: toastId });
        fetchTelemetryAndReports(true);
      } else {
        toast.error('Cycle finished with 0 updates', { id: toastId });
      }
    } catch (err) {
      toast.error('Error triggering healing cycle: ' + (err?.message || 'Unknown error'), { id: toastId });
    } finally {
      setIsHealingCycleRunning(false);
    }
  };

  const fetchTelemetryAndReports = async (silent = false, statusOverride = null) => {
    if (!silent) setLoading(true);
    else setIsRefreshing(true);

    const activeStatus = statusOverride !== null ? statusOverride : filterStatus;
    const statusParam = activeStatus && activeStatus !== 'ALL' ? `&status=${activeStatus}` : '';

    try {
      const [statsRes, reportsRes, multiRes, bufferRes] = await Promise.all([
        api.get('/api/enrichment/web-harvest-stats').catch(() => ({ data: null })),
        api.get(`/api/enrichment/web-harvest-reports?limit=100${statusParam}`).catch(() => ({ data: { reports: [] } })),
        api.get('/api/enrichment/multi-source-stats').catch(() => ({ data: null })),
        api.get('/api/enrichment/offline-buffer-status').catch(() => ({ data: null })),
      api.get('/api/enrichment/web-enricher/stats').then(res => {
        if (res?.data) setExistingEnricherStats(res.data);
      }).catch(() => {}),

      ]);

      if (statsRes?.data?.web_harvest_engine) {
        setStats(statsRes.data.web_harvest_engine);
      }
      if (Array.isArray(reportsRes?.data?.reports)) {
        setReports(reportsRes.data.reports);
      }
      if (multiRes?.data?.source_breakdown) {
        setMultiSourceStats(multiRes.data);
      }
      if (bufferRes?.data?.offline_buffer) {
        setOfflineBuffer(bufferRes.data.offline_buffer);
      }
    } catch (err) {
      console.error('Error fetching WebHarvest admin data:', err);
    } finally {
      setLoading(false);
      setIsRefreshing(false);
    }
  };

  const handleManualFlush = async () => {
    setIsFlushing(true);
    setFlushResult(null);
    try {
      const res = await api.post('/api/enrichment/offline-buffer-flush');
      if (res?.data?.success) {
        setFlushResult(res.data);
        await fetchTelemetryAndReports(true);
      }
    } catch (err) {
      setFlushResult({ success: false, message: 'Flush failed: ' + (err?.response?.data?.detail || err.message) });
    } finally {
      setIsFlushing(false);
      setTimeout(() => setFlushResult(null), 5000);
    }
  };

  const handleQueuePriorityTarget = async (e) => {
    e.preventDefault();
    if (!priorityTargetInput.trim()) return;
    setIsQueueing(true);
    try {
      const res = await api.post('/api/enrichment/priority-queue-target', { company_name: priorityTargetInput.trim() });
      if (res?.data?.success) {
        setPriorityTargetInput('');
        await fetchTelemetryAndReports(true);
      }
    } catch (err) {
      console.error('Failed to queue priority target:', err);
    } finally {
      setIsQueueing(false);
    }
  };


  const handleOpenCampaignModal = async (candidate) => {
    setSelectedCandidate(candidate);
    try {
      const res = await api.get('/campaigns?limit=50');
      const list = res?.data?.items || [];
      setCampaigns(list);
      if (list.length > 0) {
        setSelectedCampaignId(list[0].campaign_id);
      }
    } catch (err) {
      console.error('Error fetching campaigns:', err);
    }
  };

  const handleEnrollInCampaign = async () => {
    if (!selectedCampaignId || !selectedCandidate) return;
    setIsPushingCampaign(true);
    try {
      const res = await api.post('/api/enrichment/push-to-campaign', {
        campaign_id: Number(selectedCampaignId),
        email: selectedCandidate.email,
        name: selectedCandidate.name,
        title: selectedCandidate.title,
        company: selectedCandidate.company,
      });
      if (res?.data?.success) {
        setCampaignFeedback(res.data.message || 'Successfully enrolled recruiter!');
        setTimeout(() => {
          setCampaignFeedback(null);
          setSelectedCandidate(null);
        }, 2500);
      }
    } catch (err) {
      setCampaignFeedback(err?.response?.data?.detail || 'Failed to enroll recruiter.');
    } finally {
      setIsPushingCampaign(false);
    }
  };

  useEffect(() => {
    fetchTelemetryAndReports();
    // Auto-refresh stats every 20 seconds
    const interval = setInterval(() => {
      if (typeof document !== 'undefined' && document.hidden) return;
      fetchTelemetryAndReports(true);
    }, 20000);
    return () => clearInterval(interval);
  }, []);

  const filteredReports = reports.filter((item) => {
    if (filterStatus !== 'ALL') {
      if (filterStatus === 'COMMITTED' && item.processing_status !== 'committed' && item.processing_status !== 'promoted') return false;
      if (filterStatus === 'PENDING' && item.processing_status !== 'pending') return false;
      if (filterStatus === 'REVIEW' && item.processing_status !== 'review') return false;
      if (filterStatus === 'REJECTED' && item.processing_status !== 'rejected' && !(item.decision || '').toUpperCase().includes('REJECT')) return false;
    }
    if (filterEntityType !== 'ALL') {
      const it = (item.entity_type || 'PERSON').toUpperCase();
      if (it !== filterEntityType) return false;
    }
    if (searchTerm) {
      const q = searchTerm.toLowerCase();
      const matchName = (item.name || '').toLowerCase().includes(q);
      const matchCompany = (item.company || '').toLowerCase().includes(q);
      const matchEmail = (item.email || '').toLowerCase().includes(q);
      const matchUrl = (item.source_url || '').toLowerCase().includes(q);
      const matchSource = (item.extraction_source || '').toLowerCase().includes(q);
      const matchType = (item.entity_type || '').toLowerCase().includes(q);
      return matchName || matchCompany || matchEmail || matchUrl || matchSource || matchType;
    }
    return true;
  });

  return (
    <div className="page-container page-enter" style={{ padding: '0 32px 100px', maxWidth: 1280, margin: '0 auto', width: '100%' }}>
      {/* Header */}
      <header style={{ paddingTop: 32, marginBottom: 24, display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start' }}>
        <div>
          <div style={{ display: 'flex', alignItems: 'center', gap: 10, marginBottom: 8 }}>
            <div style={{
              background: 'linear-gradient(135deg, #ffffff 0%, #e4e4e7 100%)',
              width: 38, height: 38, borderRadius: 10, display: 'flex', alignItems: 'center', justifyContent: 'center',
              boxShadow: '0 4px 14px rgba(255, 255, 255, 0.15)'
            }}>
              <Globe size={22} color="#09090b" />
            </div>
            <div>
              <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                <h1 style={{ fontSize: 24, fontWeight: 800, color: 'var(--text-primary)', margin: 0 }}>
                  WebHarvest Autonomous Discovery Engine
                </h1>
                <span style={{
                  fontSize: 10, fontWeight: 800,
                  background: stats?.is_running ? 'rgba(255, 255, 255, 0.1)' : 'rgba(148, 163, 184, 0.15)',
                  color: stats?.is_running ? '#ffffff' : '#d4d4d8',
                  padding: '3px 10px', borderRadius: 20,
                  border: `1px solid ${stats?.is_running ? 'rgba(255, 255, 255, 0.1)' : 'rgba(148, 163, 184, 0.3)'}`
                }}>
                  {stats?.is_running ? '● FULLY AUTONOMOUS 24/7 BACKGROUND WORKER' : '○ IDLE'}
                </span>
              </div>
            </div>
          </div>
          <p style={{ color: 'var(--text-secondary)', fontSize: 13, margin: '4px 0 0', maxWidth: 800 }}>
            100% autonomous server-side background worker that continuously searches and crawls corporate team pages and staffing directories. Runs completely hands-free with zero manual input required.
          </p>
        </div>

        <div style={{ display: 'flex', gap: 10, alignItems: 'center' }}>
          <button
            onClick={() => fetchTelemetryAndReports(true)}
            disabled={isRefreshing}
            style={{
              padding: '9px 14px', background: 'var(--card-bg)', color: 'var(--text-secondary)', border: '1px solid var(--card-border)',
              borderRadius: 8, fontSize: 12, fontWeight: 600, cursor: 'pointer', display: 'flex',
              alignItems: 'center', gap: 6
            }}
          >
            <RefreshCw size={14} className={isRefreshing ? 'animate-spin' : ''} />
            <span>Refresh</span>
          </button>

          <div style={{
            padding: '9px 16px', background: 'rgba(255, 255, 255, 0.08)',
            border: '1px solid rgba(255, 255, 255, 0.15)', borderRadius: 8,
            display: 'flex', alignItems: 'center', gap: 8, color: 'var(--text)', fontSize: 12, fontWeight: 700
          }}>
            <span style={{
              width: 8, height: 8, borderRadius: '50%', background: 'var(--accent)',
              boxShadow: '0 0 8px var(--accent)', display: 'inline-block'
            }} />
            <span>Autonomous Engine (Zero Manual Input)</span>
          </div>
        </div>
      </header>

      {/* 1. Cycle health ticker */}
      <div style={{ display: 'flex', gap: 20, padding: '10px 18px', background: 'rgba(255, 255, 255, 0.04)', border: '1px solid rgba(255, 255, 255, 0.1)', borderRadius: 10, marginBottom: 16, flexWrap: 'wrap', alignItems: 'center' }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
          <span style={{ width: 8, height: 8, borderRadius: '50%', background: stats?.is_running ? 'var(--accent)' : 'var(--faint)', boxShadow: stats?.is_running ? '0 0 8px var(--accent)' : 'none', display: 'inline-block' }} />
          <span style={{ fontSize: 12, fontWeight: 700, color: stats?.is_running ? 'var(--text)' : 'var(--faint)' }}>
            {stats?.is_running ? 'AUTONOMOUS ENGINE ACTIVE (24/7)' : 'ENGINE IDLE'}
          </span>
          {stats?.stats?.current_activity && stats?.is_running && (
            <span style={{ fontSize: 11, color: 'var(--bad)', background: 'color-mix(in oklab, var(--bad) 10%, transparent)', border: '1px solid color-mix(in oklab, var(--bad) 22%, transparent)', padding: '2px 8px', borderRadius: 6, fontWeight: 500 }}>
              {stats.stats.current_activity}
            </span>
          )}
        </div>
        <span style={{ color: 'var(--card-border)', fontSize: 18 }}>|</span>
        <span style={{ fontSize: 12, color: 'var(--text-secondary)' }}>
          <strong style={{ color: 'var(--text-primary)' }}>{stats?.stats?.harvest_cycles ?? 0}</strong> cycles run
        </span>
        <span style={{ color: 'var(--card-border)', fontSize: 18 }}>|</span>
        <span style={{ fontSize: 12, color: 'var(--text-secondary)' }}>
          Last cycle: <strong style={{ color: 'var(--text-primary)' }}>
            {(() => {
              const ts = stats?.stats?.last_cycle_at || stats?.recent_actions?.[0]?.timestamp;
              if (!ts) return 'Active';
              const diff = Math.max(0, Math.floor((Date.now() - new Date(ts)) / 1000));
              return diff < 60 ? `${diff}s ago` : `${Math.floor(diff / 60)}m ago`;
            })()}
          </strong>
        </span>
        <span style={{ color: 'var(--card-border)', fontSize: 18 }}>|</span>
        {(() => {
          const disc = stats?.stats?.profiles_discovered ?? 0;
          const promoted = stats?.stats?.profiles_promoted ?? 0;
          const rate = disc > 0 ? Math.round((promoted / disc) * 100) : 0;
          const color = rate >= 40 ? 'var(--good)' : rate >= 20 ? 'var(--muted)' : 'var(--bad)';
          return (
            <span style={{ fontSize: 12, color: 'var(--text-secondary)' }}>
              Promotion rate: <strong style={{ color }}>{rate}%</strong>
              {rate < 20 && <span style={{ fontSize: 10, color: 'var(--bad)', marginLeft: 4 }}>(low — check quality gates)</span>}
            </span>
          );
        })()}
        <span style={{ color: 'var(--card-border)', fontSize: 18 }}>|</span>
        <span style={{ fontSize: 12, color: 'var(--text-secondary)' }}>
          Outreach ready: <strong style={{ color: 'var(--text)' }}>
            {reports.filter(r => r.smtp_verification?.smtp_status === 'DELIVERABLE').length}
          </strong>
        </span>
      </div>

      {/* KPI Overview Metrics */}
      {(() => {
        const totalStaged = Math.max(stats?.stats?.profiles_staged ?? 0, multiSourceStats?.total_staged_observations ?? 0);
        const totalDiscovered = Math.max(stats?.stats?.profiles_discovered ?? 0, totalStaged);
        const totalPromoted = Math.max(stats?.stats?.profiles_promoted ?? 0, 0);
        const cycles = stats?.stats?.harvest_cycles ?? 0;

        return (
          <>
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(140px, 1fr))', gap: 12, marginBottom: 16 }}>
              <div style={{ background: 'var(--card-bg, #121214)', border: '1px solid var(--card-border, #27272a)', borderRadius: 12, padding: '16px 14px' }}>
                <div style={{ fontSize: 11, fontWeight: 700, color: 'var(--faint)', textTransform: 'uppercase', marginBottom: 4 }}>Cycles Run</div>
                <div style={{ fontSize: 24, fontWeight: 800, color: 'var(--text)' }}>
                  {cycles.toLocaleString()}
                </div>
                <span style={{ fontSize: 11, color: 'var(--text)', fontWeight: 600 }}>
                  Active background worker
                </span>
              </div>

              <div style={{ background: 'var(--card-bg, #121214)', border: '1px solid var(--card-border, #27272a)', borderRadius: 12, padding: '16px 14px' }}>
                <div style={{ fontSize: 11, fontWeight: 700, color: 'var(--faint)', textTransform: 'uppercase', marginBottom: 4 }}>Profiles Discovered</div>
                <div style={{ fontSize: 24, fontWeight: 800, color: 'var(--text)' }}>
                  {totalDiscovered.toLocaleString()}
                </div>
                <span style={{ fontSize: 11, color: 'var(--bad)', fontWeight: 600 }}>
                  Multi-source intelligence
                </span>
              </div>

              <div style={{ background: 'var(--card-bg, #121214)', border: '1px solid var(--card-border, #27272a)', borderRadius: 12, padding: '16px 14px' }}>
                <div style={{ fontSize: 11, fontWeight: 700, color: 'var(--faint)', textTransform: 'uppercase', marginBottom: 4 }}>Staged Intelligence</div>
                <div style={{ fontSize: 24, fontWeight: 800, color: 'var(--text)' }}>
                  {totalStaged.toLocaleString()}
                </div>
                <span style={{ fontSize: 11, color: 'var(--muted)', fontWeight: 600 }}>
                  {totalDiscovered > 0 ? ((totalStaged / totalDiscovered) * 100).toFixed(0) : 100}% staged
                </span>
              </div>

              <div style={{ background: 'var(--card-bg, #121214)', border: '1px solid var(--card-border, #27272a)', borderRadius: 12, padding: '16px 14px' }}>
                <div style={{ fontSize: 11, fontWeight: 700, color: 'var(--faint)', textTransform: 'uppercase', marginBottom: 4 }}>Promoted to Catalog</div>
                <div style={{ fontSize: 24, fontWeight: 800, color: 'var(--text)' }}>
                  {totalPromoted.toLocaleString()}
                </div>
                {(() => {
                  const rate = totalDiscovered > 0 ? Math.round((totalPromoted / totalDiscovered) * 100) : 0;
                  const color = rate >= 40 ? 'var(--good)' : rate >= 20 ? 'var(--bad)' : 'var(--muted)';
                  return <span style={{ fontSize: 11, color, fontWeight: 600 }}>{rate}% promotion rate</span>;
                })()}
              </div>

              <div style={{ background: 'var(--card-bg, #121214)', border: '1px solid var(--card-border, #27272a)', borderRadius: 12, padding: '16px 14px' }}>
                <div style={{ fontSize: 11, fontWeight: 700, color: 'var(--faint)', textTransform: 'uppercase', marginBottom: 4 }}>Domains Audited</div>
                <div style={{ fontSize: 24, fontWeight: 800, color: 'var(--text)' }}>
                  {(stats?.stats?.domains_scraped ?? 0).toLocaleString()}
                </div>
                <span style={{ fontSize: 11, color: 'var(--faint)' }}>
                  of {(stats?.stats?.domains_queued ?? 0).toLocaleString()} queued
                </span>
              </div>

              <div style={{ background: 'var(--card-bg, #121214)', border: '1px solid var(--card-border, #27272a)', borderRadius: 12, padding: '16px 14px' }}>
                <div style={{ fontSize: 11, fontWeight: 700, color: 'var(--faint)', textTransform: 'uppercase', marginBottom: 4 }}>Noise Filtered</div>
                <div style={{ fontSize: 24, fontWeight: 800, color: 'var(--text)' }}>
                  {((stats?.stats?.quality_gate_rejections ?? 0) + (stats?.stats?.dedup_rejections ?? 0)).toLocaleString()}
                </div>
                <span style={{ fontSize: 11, color: 'var(--faint)' }}>
                  Rejected at gate
                </span>
              </div>
            </div>

            {/* Pipeline Funnel */}
            {totalDiscovered > 0 && (() => {
              const disc = totalDiscovered;
              const staged = totalStaged;
              const promoted = totalPromoted;
              const stagedPct = Math.round(staged / disc * 100);
              const promotedPct = Math.round(promoted / disc * 100);
              const geoRejected = stats?.stats?.geo_rejections ?? 0;
              const qualityRejected = stats?.stats?.quality_gate_rejections ?? 0;
              const dedupRejected = stats?.stats?.dedup_rejections ?? 0;
              return (
                <div style={{ background: 'var(--card-bg, #121214)', border: '1px solid var(--card-border, #27272a)', borderRadius: 12, padding: '14px 20px', marginBottom: 20 }}>
                  <div style={{ fontSize: 11, fontWeight: 700, color: 'var(--faint)', textTransform: 'uppercase', marginBottom: 10 }}>Pipeline Funnel — Discovery → Staging → Catalog</div>
                  <div style={{ display: 'flex', alignItems: 'center', gap: 0 }}>
                    {/* Discovered bar */}
                    <div style={{ flex: Math.max(disc, 1), background: 'rgba(228, 25, 55, 0.15)', border: '1px solid rgba(228, 25, 55, 0.3)', borderRadius: '6px 0 0 6px', padding: '6px 10px', textAlign: 'center' }}>
                      <div style={{ fontSize: 13, fontWeight: 800, color: 'var(--text)' }}>{disc.toLocaleString()}</div>
                      <div style={{ fontSize: 9, color: 'var(--bad)', fontWeight: 700 }}>DISCOVERED</div>
                    </div>
                    <div style={{ fontSize: 10, color: '#a1a1aa', padding: '0 6px' }}>→</div>
                    {/* Staged */}
                    <div style={{ flex: Math.max(staged, 1), background: 'rgba(167, 139, 250, 0.15)', border: '1px solid rgba(167, 139, 250, 0.3)', padding: '6px 10px', textAlign: 'center', minWidth: 60 }}>
                      <div style={{ fontSize: 13, fontWeight: 800, color: 'var(--text)' }}>{staged.toLocaleString()}</div>
                      <div style={{ fontSize: 9, color: 'var(--bad)', fontWeight: 700 }}>STAGED ({stagedPct}%)</div>
                    </div>
                    <div style={{ fontSize: 10, color: '#a1a1aa', padding: '0 6px' }}>→</div>
                    {/* Promoted */}
                    <div style={{ flex: Math.max(promoted, 1), background: 'rgba(34, 197, 94, 0.15)', border: '1px solid rgba(255, 255, 255, 0.2)', borderRadius: '0 6px 6px 0', padding: '6px 10px', textAlign: 'center', minWidth: 60 }}>
                      <div style={{ fontSize: 13, fontWeight: 800, color: 'var(--text)' }}>{promoted.toLocaleString()}</div>
                      <div style={{ fontSize: 9, color: 'var(--text)', fontWeight: 700 }}>PROMOTED ({promotedPct}%)</div>
                    </div>
                    {/* Drop-off reasons */}
                    {(geoRejected + qualityRejected + dedupRejected) > 0 && (
                      <div style={{ marginLeft: 16, fontSize: 11, color: '#a1a1aa', display: 'flex', flexDirection: 'column', gap: 2 }}>
                        <span style={{ fontSize: 10, fontWeight: 700, color: 'var(--text)' }}>Drop-offs:</span>
                        {geoRejected > 0 && <span>🌍 Geo gate: {geoRejected.toLocaleString()}</span>}
                        {qualityRejected > 0 && <span>⚡ Quality gate: {qualityRejected.toLocaleString()}</span>}
                        {dedupRejected > 0 && <span>🔁 Dedup: {dedupRejected.toLocaleString()}</span>}
                      </div>
                    )}
                  </div>
                </div>
              );
            })()}
          </>
        );
      })()}

      {/* Smart Render Watchdog & Offline Buffer Panel — v3 Circuit Breaker */}
      {offlineBuffer && (() => {
        const ob = offlineBuffer;
        const cbState = ob.circuit_state || (ob.render_online ? (ob.render_stable ? 'STABLE' : 'WARMING') : 'OFFLINE');
        const isStable  = cbState === 'STABLE';
        const isWarming = cbState === 'WARMING';
        const isOffline = cbState === 'OFFLINE';
        const isOnline = isStable || isWarming;
        const healthLabel = isStable ? 'STABLE' : isWarming ? 'WARMING' : 'OFFLINE';
        
        const secs = ob.seconds_until_reset ?? 0;
        const hh = Math.floor(secs / 3600);
        const mm = Math.floor((secs % 3600) / 60);
        const ss = secs % 60;
        const countdown = secs > 0
          ? `${hh}h ${String(mm).padStart(2,'0')}m ${String(ss).padStart(2,'0')}s`
          : 'IMMINENT — monthly reset now';
        const pollLabel = (ob.current_poll_interval_sec ?? 30) >= 60
          ? `${Math.floor(ob.current_poll_interval_sec / 60)}m`
          : `${ob.current_poll_interval_sec ?? 30}s`;
        const healthColor = isStable ? 'var(--good)' : isWarming ? 'var(--warning)' : 'var(--muted)';
        const borderColor = isStable ? 'var(--brand-border)' : isWarming ? 'color-mix(in srgb, var(--warning) 30%, var(--line))' : 'var(--line)';
        const bgColor = isStable ? 'var(--brand-bg)' : isWarming ? 'color-mix(in srgb, var(--warning) 8%, var(--glass))' : 'var(--glass)';

        return (
          <div className="sylva-card" style={{ background: bgColor, border: `1px solid ${borderColor}`, padding: '14px 20px', marginBottom: 20 }}>
            {/* Header row */}
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: 12 }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                {isStable ? <CloudUpload size={18} style={{ color: 'var(--brand)' }} /> : isWarming ? <CloudUpload size={18} style={{ color: 'var(--warning)' }} /> : <CloudOff size={18} style={{ color: 'var(--muted)' }} />}
                <div>
                  <div style={{ fontSize: 12.5, fontWeight: 750, color: healthColor }}>
                    {isStable
                      ? 'CLOUD SYNC ACTIVE — Direct PostgreSQL Auto-Flush'
                      : isWarming
                      ? 'CLOUD SYNC WARMING — Circuit Half-Open · Trial Batches Active'
                      : 'LOCAL BUFFER MODE ACTIVE — Harvester Running 24/7 (Zero-Data-Loss SQLite Buffer)'}
                  </div>
                  <div style={{ fontSize: 11.5, color: 'var(--muted)', marginTop: 2 }}>
                    {isStable
                      ? `${ob.total_flushed ?? 0} profiles flushed · ${ob.flush_sessions ?? 0} sessions · ${ob.render_uptime_pct ?? 100}% uptime`
                      : isWarming
                      ? `Trial flushing ${ob.warming_batch_size || 10} records/cycle · Confirming stability · ${ob.pending_buffered ?? 0} queued`
                      : `Harvester running uninterrupted 24/7 · ${ob.pending_buffered ?? 0} profiles buffered locally · Auto-flushing on cloud reconnect`
                    }
                  </div>
                </div>
              </div>

              {/* Action buttons */}
              <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                <button
                  type="button"
                  onClick={handleManualFlush}
                  disabled={isFlushing || (ob.pending_buffered ?? 0) === 0}
                  className="sylva-btn sylva-btn--sm sylva-btn--glass"
                >
                  <Database size={12} />
                  {isFlushing ? 'Flushing...' : 'Force Flush'}
                </button>
              </div>
            </div>

            {/* Metrics row */}
            <div style={{ display: 'flex', gap: 20, marginTop: 14, flexWrap: 'wrap', alignItems: 'flex-start' }}>
              {/* Pending */}
              <div style={{ textAlign: 'center', minWidth: 60 }}>
                <div style={{ fontSize: 22, fontWeight: 800, color: (ob.pending_buffered ?? 0) > 0 ? 'var(--warning)' : 'var(--text)' }}>
                  {ob.pending_buffered ?? 0}
                </div>
                <div style={{ fontSize: 9.5, color: 'var(--faint)', fontWeight: 700, textTransform: 'uppercase' }}>Pending</div>
              </div>

              {/* In Retry Cooldown */}
              <div style={{ textAlign: 'center', minWidth: 60 }}>
                <div style={{ fontSize: 22, fontWeight: 800, color: (ob.in_retry_cooldown ?? 0) > 0 ? 'var(--warning)' : 'var(--muted)' }}>
                  {ob.in_retry_cooldown ?? 0}
                </div>
                <div style={{ fontSize: 9.5, color: 'var(--faint)', fontWeight: 700, textTransform: 'uppercase' }}>In Backoff</div>
              </div>

              {/* Flushed */}
              <div style={{ textAlign: 'center', minWidth: 60 }}>
                <div style={{ fontSize: 22, fontWeight: 800, color: 'var(--brand)' }}>
                  {ob.total_flushed ?? 0}
                </div>
                <div style={{ fontSize: 9.5, color: 'var(--faint)', fontWeight: 700, textTransform: 'uppercase' }}>Flushed</div>
              </div>

              {/* DLQ / Failed */}
              <div style={{ textAlign: 'center', minWidth: 60 }}>
                <div style={{ fontSize: 22, fontWeight: 800, color: (ob.total_failed ?? 0) > 0 ? 'var(--bad)' : 'var(--muted)' }}>
                  {ob.total_failed ?? 0}
                </div>
                <div style={{ fontSize: 9.5, color: 'var(--faint)', fontWeight: 700, textTransform: 'uppercase' }}>DLQ</div>
              </div>

              <div style={{ width: 1, background: 'var(--line)', alignSelf: 'stretch' }} />

              {/* Render Health */}
              <div style={{ textAlign: 'center', minWidth: 60 }}>
                <div style={{ fontSize: 14, fontWeight: 800, color: healthColor }}>{healthLabel}</div>
                <div style={{ fontSize: 9.5, color: 'var(--faint)', fontWeight: 700, textTransform: 'uppercase' }}>Health</div>
              </div>

              {/* Probe latency */}
              <div style={{ textAlign: 'center', minWidth: 60 }}>
                <div style={{ fontSize: 14, fontWeight: 800, color: 'var(--text)' }}>
                  {ob.render_probe_ms > 0 ? `${ob.render_probe_ms}ms` : '—'}
                </div>
                <div style={{ fontSize: 9.5, color: 'var(--faint)', fontWeight: 700, textTransform: 'uppercase' }}>Probe RT</div>
              </div>

              {/* Uptime */}
              <div style={{ textAlign: 'center', minWidth: 60 }}>
                <div style={{ fontSize: 14, fontWeight: 800, color: 'var(--text)' }}>{ob.render_uptime_pct ?? 100}%</div>
                <div style={{ fontSize: 9.5, color: 'var(--faint)', fontWeight: 700, textTransform: 'uppercase' }}>Uptime</div>
              </div>

              {/* Adaptive poll interval */}
              <div style={{ textAlign: 'center', minWidth: 60 }}>
                <div style={{ fontSize: 14, fontWeight: 800, color: 'var(--text)' }}>{pollLabel}</div>
                <div style={{ fontSize: 9.5, color: 'var(--faint)', fontWeight: 700, textTransform: 'uppercase' }}>Poll Rate</div>
              </div>

              {/* DB size */}
              <div style={{ textAlign: 'center', minWidth: 60 }}>
                <div style={{ fontSize: 14, fontWeight: 800, color: 'var(--text)' }}>{ob.buffer_db_size_kb ?? 0} KB</div>
                <div style={{ fontSize: 9.5, color: 'var(--faint)', fontWeight: 700, textTransform: 'uppercase' }}>Buffer DB</div>
              </div>

              {/* Oct 1 countdown */}
              {!isOnline && secs > 0 && (
                <>
                  <div style={{ width: 1, background: 'var(--line)', alignSelf: 'stretch' }} />
                  <div style={{ textAlign: 'center', minWidth: 80 }}>
                    <div style={{ fontSize: 13, fontWeight: 800, color: 'var(--text)', fontVariantNumeric: 'tabular-nums' }}>
                      {countdown}
                    </div>
                    <div style={{ fontSize: 9.5, color: 'var(--faint)', fontWeight: 700, textTransform: 'uppercase' }}>
                      Until Reset (Oct 1)
                    </div>
                  </div>
                </>
              )}
            </div>

            {/* Source tier breakdown */}
            {(ob.tier_breakdown ?? []).length > 0 && (
              <div style={{ display: 'flex', gap: 8, marginTop: 10, flexWrap: 'wrap' }}>
                <span style={{ fontSize: 10, color: 'var(--faint)', fontWeight: 700, alignSelf: 'center' }}>PRIORITY QUEUE:</span>
                {(ob.tier_breakdown ?? []).map(t => (
                  <span key={t.tier} className={`sylva-badge ${t.tier === 1 ? 'sylva-badge--lime' : t.tier === 2 ? 'sylva-badge--sand' : ''}`} style={{ fontSize: 10.5 }}>
                    {t.tier === 1 ? 'Tier 1 (Scout)' : t.tier === 2 ? 'Tier 2 (X-Ray)' : 'Tier 3 (Web)'}: {t.count}
                  </span>
                ))}
              </div>
            )}

            {/* Flush feedback */}
            {flushResult && (
              <div style={{ fontSize: 11.5, fontWeight: 600, marginTop: 8, color: flushResult.success ? 'var(--good)' : 'var(--bad)' }}>
                {flushResult.message}
              </div>
            )}
          </div>
        );
      })()}

      {/* Multi-Source Intelligence Ingestion Breakdown — upgraded */}
      <div className="sylva-card" style={{ padding: '16px 20px', marginBottom: 22 }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 12 }}>
          <Layers size={16} style={{ color: 'var(--brand)' }} />
          <span style={{ fontSize: 12, fontWeight: 750, color: 'var(--text)', textTransform: 'uppercase', letterSpacing: '0.05em' }}>Multi-Source Intelligence Breakdown</span>
          <span style={{ marginLeft: 'auto', fontSize: 12, color: 'var(--muted)' }}>Total Staged: <strong style={{ color: 'var(--text)', fontSize: 13 }}>{(multiSourceStats?.total_staged_observations ?? 0).toLocaleString()}</strong></span>
        </div>
        {(() => {
          const raw = multiSourceStats?.source_breakdown || {};
          let visualCount = 0;
          let webLinkCount = 0;
          let xrayCount = 0;
          let emailSigCount = 0;
          let atsCount = 0;

          Object.entries(raw).forEach(([k, v]) => {
            const kl = k.toLowerCase();
            if (kl.includes('visual') || kl.includes('ocr') || kl.includes('dom_fusion')) {
              visualCount += v;
            } else if (kl.includes('xray') || kl.includes('linkedin_search') || kl.includes('linkedin_sidebar') || kl.includes('linkedin_profile') || kl.includes('linkedin_company') || kl.includes('card:www.linkedin') || kl.includes('card:linkedin')) {
              xrayCount += v;
            } else if (kl.includes('signature') || kl.includes('gmail') || kl.includes('mailto')) {
              emailSigCount += v;
            } else if (kl.includes('ats') || kl.includes('jobboard') || kl.includes('ontempworks') || kl.includes('cornerstone') || kl.includes('tier4')) {
              atsCount += v;
            } else {
              webLinkCount += v;
            }
          });

          const total = Math.max(multiSourceStats?.total_staged_observations ?? 1, 1);
          const sources = [
            { label: 'Visual DOM & OCR Extraction', key: 'visual_dom', count: visualCount, color: 'var(--coral)', icon: 'VD' },
            { label: 'Web & Social Link Mining', key: 'web_link', count: webLinkCount, color: 'var(--brand)', icon: 'WL' },
            { label: 'Search X-Ray & LinkedIn Dorking', key: 'search_xray', count: xrayCount, color: 'var(--sky)', icon: 'XR' },
            { label: 'Email Signature & Direct Mailto', key: 'email_signature', count: emailSigCount, color: 'var(--sand)', icon: 'ES' },
            { label: 'ATS & Careers Job Boards', key: 'ats_boards', count: atsCount, color: 'var(--violet)', icon: 'AT' },
          ];
          return (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
              {sources.map(src => {
                const pct = total > 0 ? Math.round((src.count / total) * 100) : 0;
                return (
                  <div key={src.key} style={{ display: 'flex', alignItems: 'center', gap: 12, flexWrap: 'wrap' }}>
                    <span className="sylva-badge" style={{ fontSize: 10, fontFamily: 'var(--mono)', minWidth: 32, justifyContent: 'center' }}>{src.icon}</span>
                    <span style={{ fontSize: 12.5, fontWeight: 650, color: 'var(--text)', minWidth: 210 }}>
                      {src.label}
                    </span>
                    <div style={{ flex: '1 1 120px', background: 'var(--well)', borderRadius: 99, height: 8, overflow: 'hidden' }}>
                      <div style={{ width: `${Math.max(pct, src.count > 0 ? 2 : 0)}%`, height: '100%', background: src.color, borderRadius: 99, transition: 'width 0.5s ease' }} />
                    </div>
                    <span style={{ fontSize: 13, fontWeight: 750, color: 'var(--text)', minWidth: 54, textAlign: 'right' }}>
                      {src.count.toLocaleString()}
                    </span>
                    <span style={{ fontSize: 11, fontWeight: 600, color: 'var(--faint)', minWidth: 38, textAlign: 'right' }}>
                      {pct}%
                    </span>
                  </div>
                );
              })}
            </div>
          );
        })()}
      </div>

      {/* Existing Candidate Deep Web Enrichment & Quality Healing Engine */}
      <div className="sylva-card" style={{
        padding: '20px 22px',
        marginBottom: 20,
        borderColor: 'var(--brand-border)',
      }}>
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: 12, marginBottom: 16 }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
            <div style={{
              width: 38,
              height: 38,
              borderRadius: 10,
              background: 'var(--brand-bg)',
              border: '1px solid var(--brand-border)',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              color: 'var(--brand)',
              flexShrink: 0,
            }}>
              <Sparkles size={19} />
            </div>
            <div>
              <div style={{ fontSize: 15.5, fontWeight: 750, color: 'var(--text)', display: 'flex', alignItems: 'center', flexWrap: 'wrap', gap: 8 }}>
                Existing Candidate Deep Web Enrichment &amp; Quality Healing Engine
                <span className="sylva-badge sylva-badge--lime" style={{ fontSize: 10, textTransform: 'uppercase' }}>
                  Active 24/7 Flywheel
                </span>
              </div>
              <div style={{ fontSize: 12.5, color: 'var(--muted)', marginTop: 2 }}>
                Diverts zero-browser web harvesting to audit, repair, and enrich existing database candidates with live LinkedIn, phone, education, and skills.
              </div>
            </div>
          </div>
          <button
            type="button"
            onClick={handleTriggerHealingPass}
            disabled={isHealingCycleRunning}
            className="sylva-btn sylva-btn--sm sylva-btn--primary"
          >
            <Sparkles size={14} className={isHealingCycleRunning ? 'animate-spin' : ''} />
            {isHealingCycleRunning ? 'Enriching Live Candidates...' : 'Run Healing Pass (5 Candidates)'}
          </button>
        </div>

        {/* Metric Badges */}
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(140px, 1fr))', gap: 10 }}>
          <div style={{ background: 'var(--well)', border: '1px solid var(--line)', borderRadius: 10, padding: '12px 14px' }}>
            <div style={{ fontSize: 10.5, fontWeight: 700, color: 'var(--faint)', textTransform: 'uppercase' }}>Candidates Enriched</div>
            <div style={{ fontSize: 20, fontWeight: 800, color: 'var(--sky)', marginTop: 4 }}>
              {(existingEnricherStats?.candidates_enriched ?? 0).toLocaleString()}
            </div>
            <div style={{ fontSize: 10.5, color: 'var(--muted)', marginTop: 2 }}>Audited: {(existingEnricherStats?.total_candidates_audited ?? 0).toLocaleString()}</div>
          </div>

          <div style={{ background: 'var(--well)', border: '1px solid var(--line)', borderRadius: 10, padding: '12px 14px' }}>
            <div style={{ fontSize: 10.5, fontWeight: 700, color: 'var(--faint)', textTransform: 'uppercase' }}>Names Sanitized</div>
            <div style={{ fontSize: 20, fontWeight: 800, color: 'var(--violet)', marginTop: 4 }}>
              {(existingEnricherStats?.names_sanitized ?? 0).toLocaleString()}
            </div>
            <div style={{ fontSize: 10.5, color: 'var(--muted)', marginTop: 2 }}>Certs Decoupled</div>
          </div>

          <div style={{ background: 'var(--well)', border: '1px solid var(--line)', borderRadius: 10, padding: '12px 14px' }}>
            <div style={{ fontSize: 10.5, fontWeight: 700, color: 'var(--faint)', textTransform: 'uppercase' }}>Titles Cleaned</div>
            <div style={{ fontSize: 20, fontWeight: 800, color: 'var(--good)', marginTop: 4 }}>
              {(existingEnricherStats?.titles_cleaned ?? 0).toLocaleString()}
            </div>
            <div style={{ fontSize: 10.5, color: 'var(--muted)', marginTop: 2 }}>Headlines Fixed</div>
          </div>

          <div style={{ background: 'var(--well)', border: '1px solid var(--line)', borderRadius: 10, padding: '12px 14px' }}>
            <div style={{ fontSize: 10.5, fontWeight: 700, color: 'var(--faint)', textTransform: 'uppercase' }}>Phones Discovered</div>
            <div style={{ fontSize: 20, fontWeight: 800, color: 'var(--warning)', marginTop: 4 }}>
              {(existingEnricherStats?.phones_discovered ?? 0).toLocaleString()}
            </div>
            <div style={{ fontSize: 10.5, color: 'var(--muted)', marginTop: 2 }}>Direct &amp; Office</div>
          </div>

          <div style={{ background: 'var(--well)', border: '1px solid var(--line)', borderRadius: 10, padding: '12px 14px' }}>
            <div style={{ fontSize: 10.5, fontWeight: 700, color: 'var(--faint)', textTransform: 'uppercase' }}>LinkedIn Repaired</div>
            <div style={{ fontSize: 20, fontWeight: 800, color: 'var(--brand)', marginTop: 4 }}>
              {(existingEnricherStats?.linkedin_urls_repaired ?? 0).toLocaleString()}
            </div>
            <div style={{ fontSize: 10.5, color: 'var(--muted)', marginTop: 2 }}>URLs Verified</div>
          </div>

          <div style={{ background: 'var(--well)', border: '1px solid var(--line)', borderRadius: 10, padding: '12px 14px' }}>
            <div style={{ fontSize: 10.5, fontWeight: 700, color: 'var(--faint)', textTransform: 'uppercase' }}>UI Noise Deactivated</div>
            <div style={{ fontSize: 20, fontWeight: 800, color: 'var(--bad)', marginTop: 4 }}>
              {(existingEnricherStats?.junk_deactivated ?? 0).toLocaleString()}
            </div>
            <div style={{ fontSize: 10.5, color: 'var(--muted)', marginTop: 2 }}>Non-Human Junk</div>
          </div>
        </div>
      </div>

      {/* Demand-Driven Priority Harvest Queue */}
      <div className="sylva-card" style={{
        padding: '16px 20px', marginBottom: 22, display: 'flex', flexDirection: 'column', gap: 12
      }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 12 }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            <Sparkles size={16} style={{ color: 'var(--brand)' }} />
            <div>
              <span style={{ fontSize: 13, fontWeight: 750, color: 'var(--text)', textTransform: 'uppercase', letterSpacing: '0.05em' }}>
                Demand-Driven Priority Harvest Queue
              </span>
              <span style={{ fontSize: 11.5, color: 'var(--faint)', marginLeft: 8 }}>
                (Instant target prioritization for next autonomous cycle)
              </span>
            </div>
          </div>

          <form onSubmit={handleQueuePriorityTarget} style={{ display: 'flex', flexDirection: 'column', alignItems: 'flex-end', gap: 8 }}>
            <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', marginBottom: 2 }}>
              <span style={{ fontSize: 11, color: 'var(--faint)', alignSelf: 'center' }}>Quick targets:</span>
              {['Stripe', 'Databricks', 'Snowflake', 'Notion', 'Linear', 'Figma', 'Vercel'].map(co => (
                <button
                  type="button"
                  key={co}
                  onClick={() => setPriorityTargetInput(co)}
                  className="sylva-btn sylva-btn--sm sylva-btn--glass"
                  style={{ fontSize: 11, padding: '3px 8px' }}
                >
                  {co}
                </button>
              ))}
            </div>
            <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
              <input
                type="text"
                placeholder="e.g. Stripe, Datadog, Databricks..."
                value={priorityTargetInput}
                onChange={(e) => setPriorityTargetInput(e.target.value)}
                className="sylva-input"
                style={{ width: 240, height: 34, fontSize: 12.5 }}
              />
              <button
                type="submit"
                disabled={isQueueing || !priorityTargetInput.trim()}
                className="sylva-btn sylva-btn--sm sylva-btn--primary"
              >
                <span>{isQueueing ? 'Queueing...' : '+ Queue Target'}</span>
              </button>
            </div>
          </form>
        </div>

        {/* Queued Targets Pills */}
        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center' }}>
          <span style={{ fontSize: 11.5, color: 'var(--faint)' }}>Pending Priority Targets:</span>
          {stats?.priority_targets?.length > 0 ? (
            stats.priority_targets.map((pt, i) => (
              <span key={i} className="sylva-badge sylva-badge--lime" style={{ fontSize: 11 }}>
                <span>{pt.company_name}</span>
                <span style={{ fontSize: 10, opacity: 0.75 }}>({pt.domain})</span>
              </span>
            ))
          ) : (
            <span style={{ fontSize: 11.5, color: 'var(--muted)', fontStyle: 'italic' }}>
              No custom targets queued. Engine is auditing registry &amp; parquet seeds.
            </span>
          )}
        </div>
      </div>

      {/* Live Engine Radar & Autonomous Activity Stream */}
      <div className="sylva-card" style={{
        padding: '20px 24px', marginBottom: 24, position: 'relative', overflow: 'hidden'
      }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 12, marginBottom: 14 }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
            <div style={{
              width: 8, height: 8, borderRadius: '50%',
              background: stats?.is_running ? 'var(--brand)' : 'var(--faint)',
            }} />
            <h3 style={{ fontSize: 13.5, fontWeight: 750, color: 'var(--text)', margin: 0, textTransform: 'uppercase', letterSpacing: '0.05em' }}>
              Live Autonomous Crawler Radar &amp; Telemetry Stream
            </h3>
            <span className={`sylva-badge ${stats?.is_running ? 'sylva-badge--lime' : ''}`} style={{ fontSize: 10 }}>
              {stats?.is_running ? '24/7 ACTIVE BACKGROUND WORKER' : 'INITIALIZING'}
            </span>
          </div>

          <div style={{ display: 'flex', gap: 14, fontSize: 12, color: 'var(--muted)', alignItems: 'center', flexWrap: 'wrap' }}>
            {(() => {
              const totalStaged = Math.max(stats?.stats?.profiles_staged ?? 0, multiSourceStats?.total_staged_observations ?? 0);
              const discovered = Math.max(stats?.stats?.profiles_discovered ?? 0, totalStaged);
              const cycles = stats?.stats?.harvest_cycles ?? 0;
              const perCycle = cycles > 0 ? (discovered / cycles).toFixed(1) : (discovered > 0 ? discovered : 0);
              const healthScore = perCycle >= 10 ? 'EXCELLENT' : perCycle >= 5 ? 'GOOD' : perCycle >= 2 ? 'FAIR' : (discovered > 0 ? 'OPTIMAL' : 'INITIALIZING');
              const healthColor = perCycle >= 10 ? 'var(--good)' : perCycle >= 5 ? 'var(--brand)' : perCycle >= 2 ? 'var(--warning)' : (discovered > 0 ? 'var(--good)' : 'var(--muted)');
              return (
                <div style={{ fontSize: 11.5, color: 'var(--muted)' }}>
                  Yield: <strong style={{ color: healthColor }}>{cycles > 0 ? `${perCycle}/cycle` : `${discovered.toLocaleString()} staged`}</strong>
                  <span style={{ marginLeft: 6, fontSize: 10, padding: '2px 8px', borderRadius: 6, background: `color-mix(in srgb, ${healthColor} 14%, transparent)`, color: healthColor, fontWeight: 700, border: `1px solid color-mix(in srgb, ${healthColor} 30%, transparent)` }}>{healthScore}</span>
                </div>
              );
            })()}
            <span style={{ color: 'var(--line-2)' }}>|</span>
            <div>
              <span style={{ color: 'var(--faint)', fontWeight: 600 }}>Queued Targets:</span>{' '}
              <strong style={{ color: 'var(--text)' }}>{(stats?.stats?.domains_queued ?? 0).toLocaleString()}</strong>
            </div>
            <div>
              <span style={{ color: 'var(--faint)', fontWeight: 600 }}>Active Crawled:</span>{' '}
              <strong style={{ color: 'var(--text)' }}>{(stats?.stats?.domains_scraped ?? 0).toLocaleString()}</strong>
            </div>
            <div>
              <span style={{ color: 'var(--faint)', fontWeight: 600 }}>Cooldown:</span>{' '}
              <strong style={{ color: 'var(--text)' }}>{(stats?.domains_on_cooldown ?? 0).toLocaleString()}</strong>
            </div>
          </div>
        </div>

        {/* Action Feed */}
        <div style={{
          background: 'var(--well)', borderRadius: 12, padding: '14px 18px',
          border: '1px solid var(--line)', maxHeight: 240, overflowY: 'auto'
        }}>
          {Array.isArray(stats?.recent_actions) && stats.recent_actions.length > 0 ? (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
              {stats.recent_actions.slice(0, 10).map((act, idx) => {
                const text = (act.action || '').toLowerCase();
                let color = 'var(--text)';
                if (text.includes('xray') || text.includes('dorking')) color = 'var(--sky)';
                else if (text.includes('spider') || text.includes('crawl')) color = 'var(--violet)';
                else if (text.includes('complete') || text.includes('staged') || text.includes('discovered')) color = 'var(--good)';
                else if (text.includes('error') || text.includes('failed')) color = 'var(--bad)';

                return (
                  <div key={idx} style={{ display: 'flex', alignItems: 'center', gap: 12, fontSize: 12 }}>
                    <span style={{
                      fontSize: 10.5, color: 'var(--muted)', fontFamily: 'var(--mono)',
                      background: 'var(--glass)', padding: '2px 8px', borderRadius: 6, minWidth: 68, textAlign: 'center', border: '1px solid var(--line)'
                    }}>
                      {act.timestamp ? new Date(act.timestamp).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' }) : 'Recent'}
                    </span>
                    <span style={{ color, fontWeight: idx === 0 ? 700 : 500 }}>
                      {act.action}
                    </span>
                  </div>
                );
              })}
            </div>
          ) : (
            <div style={{ display: 'flex', alignItems: 'center', gap: 10, color: 'var(--text)', fontSize: 12.5 }}>
              <Clock size={16} style={{ color: 'var(--brand)' }} />
              <span style={{ fontWeight: 600 }}>Autonomous engine active — background crawler is executing live scrapes, Search X-Ray dorking, and email deliverability verification.</span>
            </div>
          )}
        </div>
      </div>

      {/* Reports & Provenance Section */}
      <div className="sylva-card" style={{ padding: 24, marginBottom: 28 }}>
        {/* Controls Bar */}
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 14, marginBottom: 20 }}>
          <div>
            <h3 style={{ fontSize: 16, fontWeight: 750, color: 'var(--text)', margin: 0 }}>
              Live Provenance &amp; Discovery Reports
            </h3>
            <p style={{ fontSize: 12.5, color: 'var(--muted)', margin: '4px 0 0' }}>
              Full audit trail: exact source URLs, extraction confidence, and master catalog promotions.
            </p>
          </div>

          <div style={{ display: 'flex', gap: 10, alignItems: 'center', flexWrap: 'wrap' }}>
            {/* Search */}
            <div style={{
              display: 'flex', alignItems: 'center', gap: 8, background: 'var(--well)',
              border: '1px solid var(--line)', borderRadius: 10, padding: '6px 12px'
            }}>
              <Search size={14} style={{ color: 'var(--faint)' }} />
              <input
                type="text"
                placeholder="Search name, company, email..."
                value={searchTerm}
                onChange={(e) => setSearchTerm(e.target.value)}
                style={{
                  background: 'transparent', border: 'none', color: 'var(--text)',
                  fontSize: 12.5, outline: 'none', width: 200
                }}
              />
            </div>

            {/* Entity Type Filter */}
            <div style={{ display: 'flex', gap: 4, background: 'var(--well)', padding: 3, borderRadius: 10, border: '1px solid var(--line)', flexWrap: 'wrap' }}>
              {[
                { id: 'ALL', label: 'All Entities' },
                { id: 'PERSON', label: 'People' },
                { id: 'COMPANY', label: 'Companies' },
                { id: 'JOB_POSTING', label: 'Jobs' },
                { id: 'CONTACT_INFO', label: 'Contacts' },
                { id: 'MARKET_SIGNAL', label: 'Signals' },
              ].map((et) => (
                <button
                  key={et.id}
                  type="button"
                  onClick={() => setFilterEntityType(et.id)}
                  className={`sylva-btn sylva-btn--sm ${filterEntityType === et.id ? 'sylva-btn--primary' : 'sylva-btn--ghost'}`}
                  style={{ padding: '4px 8px', fontSize: 11 }}
                >
                  {et.label}
                </button>
              ))}
            </div>

            {/* Status Filter */}
            <div style={{ display: 'flex', gap: 4, background: 'var(--well)', padding: 3, borderRadius: 10, border: '1px solid var(--line)', flexWrap: 'wrap' }}>
              {['COMMITTED', 'PENDING', 'REVIEW', 'REJECTED', 'ALL'].map((status) => (
                <button
                  key={status}
                  type="button"
                  onClick={() => {
                    setFilterStatus(status);
                    fetchTelemetryAndReports(true, status);
                  }}
                  className={`sylva-btn sylva-btn--sm ${filterStatus === status ? 'sylva-btn--primary' : 'sylva-btn--ghost'}`}
                  style={{ padding: '4px 10px', fontSize: 11 }}
                >
                  {status}
                </button>
              ))}
            </div>
          </div>
        </div>

        {/* Reports Table */}
        {loading ? (
          <div style={{ padding: '40px 0', textAlign: 'center', color: 'var(--muted)', fontSize: 13 }}>
            Loading harvest reports from database...
          </div>
        ) : filteredReports.length === 0 ? (
          <div style={{ padding: '40px 0', textAlign: 'center', color: 'var(--muted)', fontSize: 13 }}>
            No records matching criteria. The background crawler will populate discoveries automatically.
          </div>
        ) : (
          <div style={{ overflowX: 'auto' }}>
            <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 12.5, textAlign: 'left' }}>
              <thead>
                <tr style={{ borderBottom: '1px solid var(--line)', background: 'var(--well)', color: 'var(--faint)', fontSize: 11, textTransform: 'uppercase' }}>
                  <th style={{ padding: '12px 14px', fontWeight: 700 }}>Discovered Entity &amp; Title ({filteredReports.length})</th>
                  <th style={{ padding: '12px 14px', fontWeight: 700 }}>Company &amp; Geo</th>
                  <th style={{ padding: '12px 14px', fontWeight: 700 }}>Contact Intelligence</th>
                  <th style={{ padding: '12px 14px', fontWeight: 700 }}>Provenance &amp; Source URL</th>
                  <th style={{ padding: '12px 14px', fontWeight: 700 }}>Quality / Decision</th>
                  <th style={{ padding: '12px 14px', fontWeight: 700 }}>Discovered</th>
                  <th style={{ padding: '12px 14px', textAlign: 'right', fontWeight: 700 }}>Outreach Action</th>
                </tr>
              </thead>
              <tbody>
                {filteredReports.map((row, idx) => {
                  const isCommitted = row.processing_status === 'committed' || row.processing_status === 'promoted';
                  const isPending = row.processing_status === 'pending';
                  const badgeColor = isCommitted ? 'var(--good)' : isPending ? 'var(--warning)' : 'var(--muted)';
                  const badgeBg = `color-mix(in srgb, ${badgeColor} 14%, transparent)`;
                  const geo = row.geo_region || 'NA';

                  return (
                    <tr
                      key={idx}
                      onMouseEnter={() => setHoveredRow(idx)}
                      onMouseLeave={() => setHoveredRow(null)}
                      style={{
                        borderBottom: '1px solid var(--line)',
                        background: hoveredRow === idx ? 'var(--hover-bg)' : (idx % 2 === 0 ? 'var(--well)' : 'transparent'),
                        transition: 'background 0.15s ease'
                      }}
                    >
                      {/* Candidate Name & Title */}
                      <td style={{ padding: '12px 14px' }}>
                        <div style={{ display: 'flex', alignItems: 'center', gap: 6, marginBottom: 2, flexWrap: 'wrap' }}>
                          <span style={{
                            display: 'inline-block', fontSize: 9.5, fontWeight: 750, padding: '1px 6px', borderRadius: 5,
                            background: 'var(--well)',
                            color: (row.entity_type === 'COMPANY' ? 'var(--violet)' :
                                    row.entity_type === 'JOB_POSTING' ? 'var(--warning)' :
                                    row.entity_type === 'CONTACT_INFO' ? 'var(--good)' :
                                    row.entity_type === 'MARKET_SIGNAL' ? 'var(--bad)' :
                                    row.entity_type === 'NOISE' ? 'var(--faint)' :
                                    'var(--brand)'),
                            border: '1px solid var(--line)',
                            textTransform: 'uppercase', letterSpacing: '0.04em'
                          }}>
                            {row.entity_type || 'PERSON'}
                          </span>
                          <span style={{ fontWeight: 750, color: 'var(--text)', fontSize: 13 }}>
                            {row.name || '—'}
                          </span>
                        </div>
                        <div style={{ color: row.title ? 'var(--muted)' : 'var(--faint)', fontSize: 11.5, marginTop: 2, fontWeight: 500 }}>
                          {row.title || '—'}
                        </div>
                        <div style={{ fontSize: 10, color: 'var(--faint)', fontFamily: 'var(--mono)', marginTop: 2 }}>
                          {row.discovery_id}
                        </div>
                      </td>

                      {/* Company & Geo */}
                      <td style={{ padding: '12px 14px' }}>
                        <div style={{ fontWeight: 700, color: 'var(--text)', fontSize: 12.5 }}>
                          {row.company || 'Direct Agency'}
                        </div>
                        <div style={{ display: 'flex', gap: 6, marginTop: 4, flexWrap: 'wrap', alignItems: 'center' }}>
                          <span className="sylva-badge sylva-badge--sky" style={{ fontSize: 10 }}>
                            {row.source_domain}
                          </span>
                          <span className="sylva-badge sylva-badge--sand" style={{ fontSize: 10 }}>
                            {geo}
                          </span>
                          {row.extraction_source && (
                            <span className="sylva-badge" style={{ fontSize: 9.5 }}>
                              {row.extraction_source.replace('web_', '').replace('link:', '')}
                            </span>
                          )}
                        </div>
                      </td>

                      {/* Contact Info */}
                      <td style={{ padding: '12px 14px' }}>
                        {row.email ? (
                          <>
                            <div style={{ color: 'var(--text)', fontSize: 12, fontWeight: 600 }}>
                              {row.email}
                            </div>
                            {(row.smtp_verification?.smtp_status === 'DELIVERABLE' || row.smtp_verification?.smtp_status === 'SMTP_VERIFIED') && (
                              <div className="sylva-badge sylva-badge--lime" style={{ fontSize: 9.5, marginTop: 4 }}>
                                <ShieldCheck size={10} />
                                <span>SMTP Handshake 250 OK</span>
                                {row.smtp_verification?.provider && row.smtp_verification.provider !== 'Unknown' && (
                                  <span style={{ opacity: 0.8, fontSize: 9 }}>· {row.smtp_verification.provider}</span>
                                )}
                              </div>
                            )}
                            {row.smtp_verification?.smtp_status === 'PATTERN_MATCHED' && (
                              <div className="sylva-badge sylva-badge--sky" style={{ fontSize: 9.5, marginTop: 4 }}>
                                <span>Verified Company Pattern ({row.smtp_verification?.pattern || 'corporate'})</span>
                                {row.smtp_verification?.provider && row.smtp_verification.provider !== 'Unknown' && (
                                  <span style={{ opacity: 0.8, fontSize: 9 }}>· {row.smtp_verification.provider}</span>
                                )}
                              </div>
                            )}
                            {row.smtp_verification?.smtp_status === 'CATCH_ALL' && (
                              <div className="sylva-badge sylva-badge--sand" style={{ fontSize: 9.5, marginTop: 4 }}>
                                <span>Catch-All Domain (MX Active)</span>
                              </div>
                            )}
                            {row.smtp_verification?.smtp_status === 'MX_VERIFIED' && (
                              <div className="sylva-badge" style={{ fontSize: 9.5, marginTop: 4 }}>
                                <span>DNS MX Verified</span>
                              </div>
                            )}
                            {(row.smtp_verification?.smtp_status === 'INFERRED_UNVERIFIED' || (!row.smtp_verification && row.email)) && (
                              <div className="sylva-badge sylva-badge--sand" style={{ fontSize: 9.5, marginTop: 4 }}>
                                <span>Inferred Pattern (Unconfirmed)</span>
                              </div>
                            )}
                            {row.smtp_verification?.smtp_status === 'MX_UNREACHABLE' && (
                              <div className="sylva-badge sylva-badge--coral" style={{ fontSize: 9.5, marginTop: 4 }}>
                                <span>Domain Cannot Receive Mail</span>
                              </div>
                            )}
                          </>
                        ) : (
                          <div style={{ color: 'var(--faint)', fontSize: 11.5 }}>No email</div>
                        )}
                        {row.phone && (
                          <div style={{ color: 'var(--muted)', fontSize: 11.5, marginTop: 3 }}>
                            {row.phone}
                          </div>
                        )}
                        {row.linkedin && (
                          <a
                            href={row.linkedin}
                            target="_blank"
                            rel="noreferrer"
                            style={{ color: 'var(--brand)', fontSize: 11, textDecoration: 'none', display: 'inline-flex', alignItems: 'center', gap: 3, marginTop: 3, fontWeight: 600 }}
                          >
                            LinkedIn <ArrowUpRight size={11} />
                          </a>
                        )}
                      </td>

                      {/* Provenance URL */}
                      <td style={{ padding: '12px 14px', maxWidth: 260 }}>
                        {row.source_url ? (
                          <a
                            href={row.source_url}
                            target="_blank"
                            rel="noreferrer"
                            title={row.source_url}
                            style={{
                              color: 'var(--brand)', textDecoration: 'none', fontSize: 11.5,
                              display: 'inline-flex', alignItems: 'center', gap: 4,
                              whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis', maxWidth: 240
                            }}
                          >
                            <Globe size={11} />
                            <span style={{ textDecoration: 'underline' }}>{row.source_url.replace('https://', '').replace('http://', '')}</span>
                            <ExternalLink size={10} />
                          </a>
                        ) : (
                          <span style={{ color: 'var(--faint)' }}>—</span>
                        )}
                        <div style={{ fontSize: 10.5, color: 'var(--faint)', marginTop: 3 }}>
                          Method: {row.discovery_method}
                        </div>
                      </td>

                      {/* Quality & Decision */}
                      <td style={{ padding: '12px 14px', minWidth: 140 }}>
                        <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                          <span style={{
                            fontSize: 10, fontWeight: 750, padding: '3px 8px', borderRadius: 6,
                            background: badgeBg, color: badgeColor, border: `1px solid color-mix(in srgb, ${badgeColor} 30%, transparent)`
                          }}>
                            {row.entity_type === 'COMPANY' ? (isCommitted ? 'COMPANY SAVED' : (row.processing_status || '').toUpperCase()) :
                             row.entity_type === 'JOB_POSTING' ? (isCommitted ? 'JOB CAPTURED' : (row.processing_status || '').toUpperCase()) :
                             row.entity_type === 'CONTACT_INFO' ? (isCommitted ? 'CONTACT CAPTURED' : (row.processing_status || '').toUpperCase()) :
                             row.entity_type === 'MARKET_SIGNAL' ? (isCommitted ? 'SIGNAL CAPTURED' : (row.processing_status || '').toUpperCase()) :
                             isCommitted ? 'COMMITTED (MASTER DB)' : (row.processing_status || '').toUpperCase()}
                          </span>
                        </div>
                        <div style={{ marginTop: 8 }}>
                          <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: 3 }}>
                            <span style={{ fontSize: 10, color: 'var(--faint)', fontWeight: 600 }}>Quality</span>
                            <span style={{ fontSize: 10.5, fontWeight: 750, color: (row.quality_score ?? 0) >= 80 ? 'var(--good)' : (row.quality_score ?? 0) >= 60 ? 'var(--warning)' : 'var(--bad)' }}>
                              {row.quality_score ?? 0}%
                            </span>
                          </div>
                          <div style={{ background: 'var(--well)', borderRadius: 4, height: 4 }}>
                            <div style={{ width: `${row.quality_score ?? 0}%`, height: '100%', background: (row.quality_score ?? 0) >= 80 ? 'var(--good)' : (row.quality_score ?? 0) >= 60 ? 'var(--warning)' : 'var(--bad)', borderRadius: 4 }} />
                          </div>
                        </div>
                      </td>

                      {/* Timestamp */}
                      <td style={{ padding: '12px 14px', color: 'var(--muted)', fontSize: 11.5 }}>
                        <div style={{ fontWeight: 600, color: 'var(--text)' }}>
                          {row.created_at ? new Date(row.created_at).toLocaleDateString() : '—'}
                        </div>
                        <div style={{ fontSize: 10.5, color: 'var(--faint)', marginTop: 1 }}>
                          {row.created_at ? new Date(row.created_at).toLocaleTimeString() : ''}
                        </div>
                      </td>

                      {/* Outreach Action */}
                      <td style={{ padding: '12px 14px', textAlign: 'right' }}>
                        {row.email ? (
                          <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'flex-end', gap: 6 }}>
                            {row.smtp_verification?.smtp_status === 'DELIVERABLE' && (
                              <span className="sylva-badge sylva-badge--lime" style={{ fontSize: 9.5, textTransform: 'uppercase' }}>
                                OUTREACH READY
                              </span>
                            )}
                            <button
                              type="button"
                              onClick={() => handleOpenCampaignModal(row)}
                              className="sylva-btn sylva-btn--sm sylva-btn--primary"
                              style={{ whiteSpace: 'nowrap' }}
                            >
                              <span>Push to Campaign</span>
                            </button>
                          </div>
                        ) : (
                          <span style={{ fontSize: 11.5, color: 'var(--faint)' }}>No Contact</span>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Campaign Selection Modal */}
      {selectedCandidate && (
        <div style={{
          position: 'fixed',
          inset: 0,
          background: 'var(--scrim)',
          backdropFilter: 'blur(6px)',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          zIndex: 1000,
          padding: 20
        }}>
          <div className="sylva-card" style={{
            background: 'var(--float)',
            border: '1px solid var(--line)',
            width: '100%',
            maxWidth: 480,
            padding: 24,
            boxShadow: 'var(--shadow-lg)',
            position: 'relative'
          }}>
            <h3 style={{ fontSize: 18, fontWeight: 750, color: 'var(--text)', margin: '0 0 8px' }}>
              Push Recruiter to Campaign
            </h3>
            <p style={{ fontSize: 12.5, color: 'var(--muted)', margin: '0 0 18px' }}>
              Enroll discovered recruiter directly into an active outreach sequence.
            </p>

            <div style={{
              background: 'var(--well)',
              border: '1px solid var(--line)',
              borderRadius: 12,
              padding: '12px 16px',
              marginBottom: 18
            }}>
              <div style={{ fontSize: 14, fontWeight: 700, color: 'var(--text)' }}>
                {selectedCandidate.name || 'Discovered Recruiter'}
              </div>
              <div style={{ fontSize: 12, color: 'var(--muted)', marginTop: 2 }}>
                {selectedCandidate.title || 'Recruiting Specialist'} · {selectedCandidate.company || 'Direct Agency'}
              </div>
              <div style={{ fontSize: 12, color: 'var(--brand)', fontFamily: 'var(--mono)', marginTop: 4 }}>
                {selectedCandidate.email}
              </div>
            </div>

            <div style={{ marginBottom: 18 }}>
              <label style={{ display: 'block', fontSize: 12, fontWeight: 600, color: 'var(--muted)', marginBottom: 6 }}>
                Select Target Outreach Campaign:
              </label>
              {campaigns.length > 0 ? (
                <select
                  value={selectedCampaignId}
                  onChange={(e) => setSelectedCampaignId(e.target.value)}
                  className="sylva-input"
                  style={{ width: '100%' }}
                >
                  {campaigns.map((camp) => (
                    <option key={camp.campaign_id} value={camp.campaign_id}>
                      {camp.name} ({camp.status || 'Active'})
                    </option>
                  ))}
                </select>
              ) : (
                <div style={{ fontSize: 12.5, color: 'var(--warning)', padding: '8px 0' }}>
                  No active campaigns found. Please create a campaign in Campaigns tab first.
                </div>
              )}
            </div>

            {campaignFeedback && (
              <div style={{
                padding: '10px 14px',
                borderRadius: 10,
                fontSize: 12.5,
                fontWeight: 600,
                marginBottom: 16,
                background: campaignFeedback.includes('Success') || campaignFeedback.includes('enrolled')
                  ? 'var(--brand-bg)'
                  : 'color-mix(in srgb, var(--bad) 12%, transparent)',
                color: campaignFeedback.includes('Success') || campaignFeedback.includes('enrolled')
                  ? 'var(--brand)'
                  : 'var(--bad)',
                border: `1px solid ${campaignFeedback.includes('Success') || campaignFeedback.includes('enrolled') ? 'var(--brand-border)' : 'color-mix(in srgb, var(--bad) 30%, transparent)'}`
              }}>
                {campaignFeedback}
              </div>
            )}

            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 10 }}>
              <button
                type="button"
                onClick={() => { setSelectedCandidate(null); setCampaignFeedback(null); }}
                className="sylva-btn sylva-btn--glass"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={handleEnrollInCampaign}
                disabled={isPushingCampaign || !selectedCampaignId || campaigns.length === 0}
                className="sylva-btn sylva-btn--primary"
              >
                {isPushingCampaign ? 'Enrolling...' : 'Enroll in Sequence'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
