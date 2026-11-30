import React, { useEffect, useState } from 'react';
import {
  AlertTriangle,
  Building2,
  Globe,
  Link2,
  Loader2,
  MessageSquare,
  Palette,
  Sparkles,
  TrendingUp,
  Zap,
} from 'lucide-react';
import {
  SylvaBadge,
  SylvaCard,
  SylvaMetricCard,
  SylvaPageHeader,
} from '../components/sylva';
import api from '../services/api';

const DatabaseIntelligenceCenter = () => {
  const [stats, setStats] = useState(null);
  const [identityStats, setIdentityStats] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const [identityJobLoading, setIdentityJobLoading] = useState(false);
  const [connectors, setConnectors] = useState([]);
  const [aiQuery, setAiQuery] = useState('Find people in US with verified corporate emails');
  const [aiResult, setAiResult] = useState(null);
  const [aiLoading, setAiLoading] = useState(false);
  const [chatText, setChatText] = useState('John Doe - 5716175929 - john.doe@datadog.com - Senior SRE');
  const [chatResult, setChatResult] = useState(null);
  const [chatLoading, setChatLoading] = useState(false);

  useEffect(() => {
    const fetchStats = async () => {
      try {
        const [statsRes, idRes, connRes] = await Promise.all([
          api.get('/admin/intelligence-stats'),
          api.get('/analytics/identity-quality'),
          api.get('/intelligence/connectors').catch(() => ({ data: { connectors: [] } }))
        ]);
        setStats(statsRes.data);
        setIdentityStats(idRes.data);
        if (connRes?.data?.connectors) {
          setConnectors(connRes.data.connectors);
        }
        setError(null);
      } catch (err) {
        console.error('Failed to fetch intelligence stats:', err);
        setError('Failed to load database intelligence data.');
      } finally {
        setLoading(false);
      }
    };

    fetchStats();
    const interval = setInterval(() => {
      if (typeof document !== 'undefined' && document.hidden) return;
      fetchStats();
    }, 25000);
    return () => clearInterval(interval);
  }, []);

  const handleRunAiQuery = async () => {
    if (!aiQuery.trim()) return;
    setAiLoading(true);
    try {
      const res = await api.post('/intelligence/query', { query: aiQuery });
      setAiResult(res.data);
    } catch (err) {
      console.error(err);
    } finally {
      setAiLoading(false);
    }
  };

  const handleTestChatIngest = async () => {
    if (!chatText.trim()) return;
    setChatLoading(true);
    try {
      const res = await api.post('/intelligence/chat-ingest', {
        text: chatText,
        source_platform: 'MICROSOFT_TEAMS',
        sender_name: 'Recruiter Demo'
      });
      setChatResult(res.data);
    } catch (err) {
      console.error(err);
    } finally {
      setChatLoading(false);
    }
  };

  if (loading && !stats) {
    return (
      <div className="page-enter" style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', minHeight: '60vh', color: 'var(--brand)' }}>
        <Loader2 size={32} className="animate-spin" />
      </div>
    );
  }

  if (error) {
    return (
      <div className="page-enter" style={{ padding: 24, display: 'flex', alignItems: 'center', justifyContent: 'center', minHeight: '50vh' }}>
        <SylvaCard style={{ padding: 24, borderColor: 'color-mix(in srgb, var(--bad) 30%, var(--line))' }}>
          <p style={{ margin: 0, fontSize: 16, fontWeight: 650, color: 'var(--bad)' }}>{error}</p>
        </SylvaCard>
      </div>
    );
  }

  const { metrics, engine_state } = stats;

  const progressPercent = metrics.total_recruiters > 0
    ? Math.min(100, Math.round((metrics.total_processed / metrics.total_recruiters) * 100))
    : 0;

  return (
    <div className="page-enter" style={{ padding: '20px 16px', maxWidth: 1320, margin: '0 auto', display: 'flex', flexDirection: 'column', gap: 20 }}>
      <SylvaPageHeader
        eyebrow="Intelligence Core"
        title="Database Intelligence Center"
        description="Enterprise-grade recruiter normalization, enrichment, and deduplication engine continuously monitoring and improving data quality."
        actions={
          <SylvaBadge tone={engine_state.status === 'Running' ? 'lime' : 'neutral'} dot>
            Sentinel Engine: {engine_state.status}
          </SylvaBadge>
        }
      />

      {/* Global Progress Bar */}
      <SylvaCard style={{ padding: 22 }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-end', gap: 12, flexWrap: 'wrap', marginBottom: 14 }}>
          <div>
            <h2 style={{ margin: 0, fontSize: 16, fontWeight: 700, color: 'var(--text)' }}>Overall Enrichment Progress</h2>
            <p style={{ margin: '4px 0 0', fontSize: 12.5, color: 'var(--muted)' }}>
              {metrics.total_processed.toLocaleString()} of {metrics.total_recruiters.toLocaleString()} profiles processed
            </p>
          </div>
          <span style={{ fontSize: 28, fontWeight: 800, color: 'var(--brand)', fontFamily: 'var(--mono)' }}>
            {progressPercent}%
          </span>
        </div>
        <div style={{ width: '100%', height: 10, borderRadius: 999, background: 'var(--well)', border: '1px solid var(--line)', overflow: 'hidden' }}>
          <div
            style={{ width: `${progressPercent}%`, height: '100%', background: 'var(--brand)', borderRadius: 999, transition: 'width 0.8s ease' }}
          />
        </div>
        {engine_state.status === 'Running' && engine_state.current_task && (
          <p style={{ margin: '10px 0 0', fontSize: 12, color: 'var(--brand)', fontFamily: 'var(--mono)', display: 'flex', alignItems: 'center', gap: 8 }}>
            <Loader2 size={13} className="animate-spin" />
            {engine_state.current_task}
          </p>
        )}
      </SylvaCard>

      {/* Metrics Grid */}
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))', gap: 14 }}>
        <SylvaMetricCard
          label="Profiles Enriched"
          numericValue={metrics.profiles_enriched}
          tone="lime"
          icon={Sparkles}
        />
        <SylvaMetricCard
          label="Duplicates Merged"
          numericValue={metrics.duplicates_merged}
          tone="sky"
          icon={Link2}
        />
        <SylvaMetricCard
          label="Domains Mapped"
          numericValue={metrics.domains_mapped}
          tone="violet"
          icon={Globe}
        />
        <SylvaMetricCard
          label="Logos Assigned"
          numericValue={metrics.logos_assigned}
          tone="sand"
          icon={Palette}
        />
      </div>

      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 300px), 1fr))', gap: 16 }}>
        {/* Quality Scores */}
        <SylvaCard style={{ padding: 22 }}>
          <h3 style={{ margin: '0 0 18px', fontSize: 16, fontWeight: 700, color: 'var(--text)', display: 'flex', alignItems: 'center', gap: 8 }}>
            <TrendingUp size={18} style={{ color: 'var(--brand)' }} />
            Quality Indicators
          </h3>

          <div style={{ display: 'flex', flexDirection: 'column', gap: 18 }}>
            <div>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-end', marginBottom: 8 }}>
                <span style={{ fontSize: 13, fontWeight: 600, color: 'var(--muted)' }}>Average Completeness Score</span>
                <span style={{ fontSize: 18, fontWeight: 750, color: 'var(--brand)' }}>{metrics.average_completeness}%</span>
              </div>
              <div style={{ width: '100%', height: 8, background: 'var(--well)', borderRadius: 999, overflow: 'hidden' }}>
                <div style={{ width: `${metrics.average_completeness}%`, height: '100%', background: 'var(--brand)', borderRadius: 999, transition: 'width 0.8s ease' }} />
              </div>
            </div>

            <div>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-end', marginBottom: 8 }}>
                <span style={{ fontSize: 13, fontWeight: 600, color: 'var(--muted)' }}>Average Email Confidence</span>
                <span style={{ fontSize: 18, fontWeight: 750, color: 'var(--sky)' }}>{metrics.average_email_confidence}%</span>
              </div>
              <div style={{ width: '100%', height: 8, background: 'var(--well)', borderRadius: 999, overflow: 'hidden' }}>
                <div style={{ width: `${metrics.average_email_confidence}%`, height: '100%', background: 'var(--sky)', borderRadius: 999, transition: 'width 0.8s ease' }} />
              </div>
            </div>
          </div>
        </SylvaCard>

        {/* Review Queue Alert */}
        <SylvaCard style={{ padding: 22, display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', textAlign: 'center', background: 'color-mix(in srgb, var(--bad) 5%, var(--glass))', borderColor: 'color-mix(in srgb, var(--bad) 24%, var(--line))' }}>
          <div style={{ width: 52, height: 52, borderRadius: '50%', background: 'color-mix(in srgb, var(--bad) 12%, transparent)', border: '1px solid color-mix(in srgb, var(--bad) 28%, transparent)', color: 'var(--bad)', display: 'flex', alignItems: 'center', justifyContent: 'center', marginBottom: 14 }}>
            <AlertTriangle size={24} />
          </div>
          <h3 style={{ margin: '0 0 6px', fontSize: 28, fontWeight: 800, color: 'var(--bad)' }}>{metrics.records_needing_review.toLocaleString()}</h3>
          <p style={{ margin: '0 0 16px', fontSize: 13.5, color: 'var(--muted)' }}>Records require manual review</p>
          <a href="/review" className="sylva-btn sylva-btn--sm sylva-btn--glass">
            Open Review Queue
          </a>
        </SylvaCard>
      </div>

      {/* Company Identity Quality Section */}
      {identityStats && (
        <SylvaCard style={{ padding: 22 }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 12, marginBottom: 18 }}>
            <h3 style={{ margin: 0, fontSize: 17, fontWeight: 750, color: 'var(--text)', display: 'flex', alignItems: 'center', gap: 8 }}>
              <Building2 size={18} style={{ color: 'var(--brand)' }} />
              Company Identity Engine
            </h3>
            <button
              type="button"
              onClick={async () => {
                setIdentityJobLoading(true);
                await api.post('/analytics/trigger-identity-job');
                setTimeout(() => setIdentityJobLoading(false), 2000);
              }}
              disabled={identityJobLoading || identityStats.job_state.status === 'running'}
              className="sylva-btn sylva-btn--sm sylva-btn--primary"
            >
              {identityStats.job_state.status === 'running' ? 'Job Running...' : 'Trigger Full Identity Sweep'}
            </button>
          </div>

          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(170px, 1fr))', gap: 12, marginBottom: 16 }}>
            <div style={{ background: 'var(--well)', padding: 14, borderRadius: 12, border: '1px solid var(--line)' }}>
              <p style={{ margin: 0, fontSize: 12.5, color: 'var(--faint)' }}>Total Companies</p>
              <p style={{ margin: '6px 0 0', fontSize: 22, fontWeight: 750, color: 'var(--text)' }}>{identityStats.total_companies.toLocaleString()}</p>
            </div>
            <div style={{ background: 'var(--well)', padding: 14, borderRadius: 12, border: '1px solid var(--line)' }}>
              <p style={{ margin: 0, fontSize: 12.5, color: 'var(--faint)' }}>Verified Logos</p>
              <p style={{ margin: '6px 0 0', fontSize: 22, fontWeight: 750, color: 'var(--good)' }}>{identityStats.verified_companies.toLocaleString()}</p>
            </div>
            <div style={{ background: 'var(--well)', padding: 14, borderRadius: 12, border: '1px solid color-mix(in srgb, var(--warning) 28%, var(--line))' }}>
              <p style={{ margin: 0, fontSize: 12.5, color: 'var(--faint)' }}>Missing/Invalid Logos</p>
              <p style={{ margin: '6px 0 0', fontSize: 22, fontWeight: 750, color: 'var(--warning)' }}>{(identityStats.missing_logos + identityStats.invalid_logos).toLocaleString()}</p>
            </div>
            <div style={{ background: 'var(--well)', padding: 14, borderRadius: 12, border: '1px solid color-mix(in srgb, var(--bad) 28%, var(--line))' }}>
              <p style={{ margin: 0, fontSize: 12.5, color: 'var(--faint)' }}>Unresolved</p>
              <p style={{ margin: '6px 0 0', fontSize: 22, fontWeight: 750, color: 'var(--bad)' }}>{identityStats.unresolved_companies.toLocaleString()}</p>
            </div>
          </div>

          {identityStats.job_state.status !== 'idle' && (
            <div style={{ background: 'var(--well)', padding: 16, borderRadius: 12, border: '1px solid var(--line)' }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 13, marginBottom: 8 }}>
                <span style={{ fontWeight: 650, color: 'var(--brand)' }}>Background Job Status: {identityStats.job_state.status.toUpperCase()}</span>
                <span style={{ color: 'var(--muted)' }}>{identityStats.job_state.processed} / {identityStats.job_state.total_companies} Processed</span>
              </div>
              <div style={{ width: '100%', height: 8, background: 'var(--glass)', borderRadius: 999, marginBottom: 10, overflow: 'hidden' }}>
                <div
                  style={{ width: `${identityStats.job_state.total_companies > 0 ? (identityStats.job_state.processed / identityStats.job_state.total_companies) * 100 : 0}%`, height: '100%', background: 'var(--brand)', borderRadius: 999, transition: 'width 0.5s' }}
                />
              </div>
              <div style={{ display: 'flex', gap: 14, flexWrap: 'wrap', fontSize: 12, color: 'var(--muted)' }}>
                <span>Resolved: {identityStats.job_state.resolved}</span>
                <span>Unresolved: {identityStats.job_state.unresolved}</span>
                <span>Merged: {identityStats.job_state.duplicates_merged}</span>
                <span>Errors: {identityStats.job_state.errors}</span>
              </div>
            </div>
          )}
        </SylvaCard>
      )}

      {/* Source Connector Hub */}
      <SylvaCard style={{ padding: 22 }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 12, marginBottom: 18 }}>
          <div>
            <h2 style={{ margin: 0, fontSize: 17, fontWeight: 750, color: 'var(--text)', display: 'flex', alignItems: 'center', gap: 8 }}>
              <span style={{ width: 10, height: 10, borderRadius: '50%', background: 'var(--brand)' }} />
              Source Connector Hub &amp; Orchestration
            </h2>
            <p style={{ margin: '4px 0 0', fontSize: 12.5, color: 'var(--muted)' }}>
              Multi-source data ingestion, reliability weights, and field-level provenance contracts.
            </p>
          </div>
          <SylvaBadge tone="lime" style={{ fontFamily: 'var(--mono)' }}>
            {connectors.length} Connectors Active
          </SylvaBadge>
        </div>

        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))', gap: 12 }}>
          {connectors.map((c) => (
            <div key={c.connector_key} style={{ background: 'var(--well)', border: '1px solid var(--line)', borderRadius: 12, padding: 14 }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', marginBottom: 8 }}>
                <span style={{ fontWeight: 650, fontSize: 13.5, color: 'var(--text)' }}>{c.name}</span>
                <span className="sylva-badge sylva-badge--lime" style={{ fontFamily: 'var(--mono)', fontSize: 11 }}>
                  {Math.round(c.source_reliability * 100)}% Rel
                </span>
              </div>
              <div style={{ fontSize: 12, color: 'var(--muted)', display: 'flex', flexDirection: 'column', gap: 3, fontFamily: 'var(--mono)' }}>
                <div>Type: <span style={{ color: 'var(--text)' }}>{c.auth_type}</span></div>
                <div>Cost/Query: <span style={{ color: 'var(--text)' }}>${c.cost_per_query_usd.toFixed(2)}</span></div>
                <div>RPM Cap: <span style={{ color: 'var(--text)' }}>{c.rate_limit_rpm}</span></div>
              </div>
              <div style={{ marginTop: 10, display: 'flex', flexWrap: 'wrap', gap: 4 }}>
                {(c.supported_data_categories || []).slice(0, 3).map((cat) => (
                  <span key={cat} style={{ fontSize: 10, background: 'var(--glass)', border: '1px solid var(--line)', color: 'var(--muted)', padding: '2px 6px', borderRadius: 6 }}>
                    {cat}
                  </span>
                ))}
              </div>
            </div>
          ))}
        </div>
      </SylvaCard>

      {/* AI Query & Chat Intelligence Ingestion Sandbox */}
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 300px), 1fr))', gap: 16 }}>
        {/* AI Natural Language Query */}
        <SylvaCard style={{ padding: 22, display: 'flex', flexDirection: 'column', gap: 14 }}>
          <div>
            <h3 style={{ margin: 0, fontSize: 16, fontWeight: 700, color: 'var(--text)', display: 'flex', alignItems: 'center', gap: 8 }}>
              <Zap size={16} style={{ color: 'var(--brand)' }} />
              Natural Language Evidence Query
            </h3>
            <p style={{ margin: '4px 0 0', fontSize: 12.5, color: 'var(--muted)' }}>
              Translates recruiting questions into structured SQL queries over multi-source provenance.
            </p>
          </div>
          <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
            <input
              type="text"
              value={aiQuery}
              onChange={(e) => setAiQuery(e.target.value)}
              placeholder="e.g. Find engineers in US with verified email"
              className="sylva-input"
              style={{ flex: '1 1 220px' }}
            />
            <button
              type="button"
              onClick={handleRunAiQuery}
              disabled={aiLoading}
              className="sylva-btn sylva-btn--primary"
            >
              {aiLoading ? 'Querying...' : 'Run Query'}
            </button>
          </div>

          {aiResult && (
            <div style={{ background: 'var(--well)', border: '1px solid var(--line)', borderRadius: 12, padding: 14, fontFamily: 'var(--mono)', fontSize: 12, display: 'flex', flexDirection: 'column', gap: 8 }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', color: 'var(--brand)', borderBottom: '1px solid var(--line)', paddingBottom: 6 }}>
                <span>Matches: {aiResult.total_matches}</span>
                <span>Country Filter: {aiResult.parsed_filters?.country || 'All'}</span>
              </div>
              <div style={{ color: 'var(--muted)' }}>
                Deliverable Email: {aiResult.parsed_filters?.email_deliverable ? 'YES' : 'ANY'} | Mobile Phone: {aiResult.parsed_filters?.has_mobile_phone ? 'YES' : 'ANY'}
              </div>
              {aiResult.results && aiResult.results.length > 0 ? (
                <div style={{ display: 'flex', flexDirection: 'column', gap: 6, maxHeight: 160, overflowY: 'auto' }}>
                  {aiResult.results.slice(0, 5).map((r) => (
                    <div key={r.id} style={{ padding: 8, background: 'var(--glass)', borderRadius: 8, display: 'flex', justifyContent: 'space-between', gap: 8 }}>
                      <span style={{ color: 'var(--text)', fontFamily: 'var(--font)' }}>{r.canonical_name} ({r.current_company || 'N/A'})</span>
                      <span style={{ color: 'var(--brand)' }}>{r.primary_email || r.primary_phone || 'Profile Only'}</span>
                    </div>
                  ))}
                </div>
              ) : (
                <div style={{ color: 'var(--faint)', fontStyle: 'italic' }}>No direct matches found for current filters.</div>
              )}
            </div>
          )}
        </SylvaCard>

        {/* Unstructured Chat Intelligence Ingestion */}
        <SylvaCard style={{ padding: 22, display: 'flex', flexDirection: 'column', gap: 14 }}>
          <div>
            <h3 style={{ margin: 0, fontSize: 16, fontWeight: 700, color: 'var(--text)', display: 'flex', alignItems: 'center', gap: 8 }}>
              <MessageSquare size={16} style={{ color: 'var(--sky)' }} />
              Chat Intelligence Pipeline Tester
            </h3>
            <p style={{ margin: '4px 0 0', fontSize: 12.5, color: 'var(--muted)' }}>
              Ingests messy Google Chat &amp; Microsoft Teams recruiter notes with zero identity fabrication.
            </p>
          </div>
          <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
            <input
              type="text"
              value={chatText}
              onChange={(e) => setChatText(e.target.value)}
              placeholder="e.g. John - 5716175929 - john@abc.com"
              className="sylva-input"
              style={{ flex: '1 1 220px' }}
            />
            <button
              type="button"
              onClick={handleTestChatIngest}
              disabled={chatLoading}
              className="sylva-btn sylva-btn--primary"
            >
              {chatLoading ? 'Ingesting...' : 'Ingest Note'}
            </button>
          </div>

          {chatResult && (
            <div style={{ background: 'var(--well)', border: '1px solid var(--line)', borderRadius: 12, padding: 14, fontFamily: 'var(--mono)', fontSize: 12, display: 'flex', flexDirection: 'column', gap: 8 }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', color: 'var(--brand)', borderBottom: '1px solid var(--line)', paddingBottom: 6 }}>
                <span>Status: {chatResult.status}</span>
                <span>Hash: {chatResult.content_hash?.slice(0, 12)}...</span>
              </div>
              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 8, color: 'var(--muted)' }}>
                <div>Name: <span style={{ color: 'var(--text)', fontFamily: 'var(--font)' }}>{chatResult.analysis?.extracted_fields?.name || 'None'}</span></div>
                <div>Phone: <span style={{ color: 'var(--text)' }}>{chatResult.analysis?.extracted_fields?.primary_phone || 'None'}</span></div>
                <div>Email: <span style={{ color: 'var(--text)' }}>{chatResult.analysis?.extracted_fields?.primary_email || 'None'}</span></div>
                <div>Company: <span style={{ color: 'var(--text)' }}>{chatResult.analysis?.extracted_fields?.current_company || 'None'}</span></div>
              </div>
              <div style={{ fontSize: 11, color: 'var(--faint)' }}>
                Partial Record: <span style={{ color: chatResult.analysis?.is_partial ? 'var(--warning)' : 'var(--good)', fontWeight: 650 }}>{chatResult.analysis?.is_partial ? 'TRUE (Safe Staging)' : 'FALSE (Complete)'}</span> | Score: {Math.round((chatResult.analysis?.confidence_score || 0) * 100)}%
              </div>
            </div>
          )}
        </SylvaCard>
      </div>
    </div>
  );
};

export default DatabaseIntelligenceCenter;
