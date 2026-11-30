import { useState, useEffect, useCallback } from 'react'
import {
  Layers,
  Database,
  CheckCircle2,
  AlertTriangle,
  RefreshCw,
  Play,
  Clock,
  UserCheck,
  ShieldAlert,
  ArrowRight,
  Sparkles,
  ExternalLink,
  ChevronRight,
  Filter,
  Radio,
} from 'lucide-react'
import api from '../services/api'
import ScoutNodesPanel from '../components/ScoutNodesPanel'
import SourceProvenanceBadge from '../components/common/SourceProvenanceBadge'

export default function StagingPipeline() {
  const [summary, setSummary] = useState(null)
  const [records, setRecords] = useState([])
  const [reviewQueue, setReviewQueue] = useState([])
  const [distribution, setDistribution] = useState([])
  const [knowledgeStats, setKnowledgeStats] = useState(null)
  const [knowledgeEntities, setKnowledgeEntities] = useState([])
  const [knowledgeSignals, setKnowledgeSignals] = useState([])
  const [knowledgeObservations, setKnowledgeObservations] = useState([])
  const [loading, setLoading] = useState(true)
  const [processing, setProcessing] = useState(false)
  const [filterStatus, setFilterStatus] = useState('ALL')
  const [activeTab, setActiveTab] = useState('pipeline') // 'pipeline', 'graph', 'review'

  const fetchData = useCallback(async () => {
    try {
      setLoading(true)
      const [sumRes, recRes, revRes, distRes, kStats, kEnts, kSigs, kObs] = await Promise.all([
        api.get('/staging/summary'),
        api.get('/staging/records?limit=30' + (filterStatus !== 'ALL' ? `&status=${filterStatus}` : '')),
        api.get('/staging/review-queue?limit=20'),
        api.get('/staging/decision-distribution'),
        api.get('/knowledge/stats').catch(() => ({ data: null })),
        api.get('/knowledge/entities?limit=20').catch(() => ({ data: { entities: [] } })),
        api.get('/knowledge/signals?limit=20').catch(() => ({ data: { signals: [] } })),
        api.get('/knowledge/observations?limit=20').catch(() => ({ data: { observations: [] } })),
      ])

      setSummary(sumRes.data)
      setRecords(recRes.data?.records || [])
      setReviewQueue(revRes.data?.items || [])
      setDistribution(distRes.data?.distribution || [])
      setKnowledgeStats(kStats?.data)
      setKnowledgeEntities(kEnts?.data?.entities || [])
      setKnowledgeSignals(kSigs?.data?.signals || [])
      setKnowledgeObservations(kObs?.data?.observations || [])
    } catch (err) {
      console.error('Failed to load staging data:', err)
    } finally {
      setLoading(false)
    }
  }, [filterStatus])

  useEffect(() => {
    fetchData()
    const interval = setInterval(() => {
      if (typeof document !== 'undefined' && document.hidden) return;
      fetchData();
    }, 30000)
    return () => clearInterval(interval)
  }, [fetchData])

  const handleProcessNow = async () => {
    try {
      setProcessing(true)
      await api.post('/staging/process-now')
      await fetchData()
    } catch (err) {
      alert('Error triggering batch processor: ' + (err.response?.data?.detail || err.message))
    } finally {
      setProcessing(false)
    }
  }

  const handleApprove = async (stagingId) => {
    try {
      await api.post(`/staging/review/${stagingId}/approve`)
      await fetchData()
    } catch (err) {
      alert('Error approving item: ' + err.message)
    }
  }

  const handleReject = async (stagingId) => {
    try {
      await api.post(`/staging/review/${stagingId}/reject`)
      await fetchData()
    } catch (err) {
      alert('Error rejecting item: ' + err.message)
    }
  }

  const handleCorrect = async (stagingId, currentItem) => {
    const raw_name = prompt('Correct Candidate Name:', currentItem.raw_name || '')
    if (raw_name === null) return
    const raw_company = prompt('Correct Company:', currentItem.raw_company || '')
    if (raw_company === null) return
    const raw_email = prompt('Correct Email (or leave empty):', currentItem.raw_email || '')
    if (raw_email === null) return

    try {
      await api.post(`/staging/review/${stagingId}/correct`, {
        raw_name: raw_name.trim() || undefined,
        raw_company: raw_company.trim() || undefined,
        raw_email: raw_email.trim() || undefined,
      })
      await fetchData()
    } catch (err) {
      alert('Error saving correction: ' + (err.response?.data?.detail || err.message))
    }
  }

  const handleNeverAccept = async (stagingId, pattern, patternType = 'company') => {
    const userPattern = prompt(`Permanently blacklist pattern for future auto-rejections:`, pattern || '')
    if (!userPattern) return
    try {
      await api.post(`/staging/review/${stagingId}/never-accept-pattern`, {
        pattern: userPattern.trim(),
        pattern_type: patternType,
        reason: 'Reviewer flagged as never accept',
      })
      await fetchData()
    } catch (err) {
      alert('Error blacklisting pattern: ' + (err.response?.data?.detail || err.message))
    }
  }

  return (
    <div style={{ padding: '24px 32px 100px', maxWidth: 1400, margin: '0 auto', color: 'var(--text-primary)' }}>
      {/* Header */}
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', marginBottom: 28 }}>
        <div>
          <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap', marginBottom: 6 }}>
            <div style={{ padding: 8, background: 'var(--brand-bg)', border: '1px solid var(--brand-border)', borderRadius: 10, color: 'var(--brand)' }}>
              <Layers size={22} />
            </div>
            <h1 style={{ fontSize: 22, fontWeight: 750, margin: 0, letterSpacing: '-0.02em', color: 'var(--text)' }}>
              Discovery Staging &amp; Intelligence Pipeline
            </h1>
            <span className="sylva-badge sylva-badge--lime" style={{ fontSize: 10.5 }}>
              MEDALLION ARCHITECTURE
            </span>
          </div>
          <p style={{ margin: 0, fontSize: 13.5, color: 'var(--muted)' }}>
            Raw scraper observations &rarr; Staging bucket &rarr; Batch identity resolution &rarr; Master database
          </p>
        </div>

        <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
          <button
            type="button"
            onClick={fetchData}
            disabled={loading}
            className="sylva-btn sylva-btn--sm sylva-btn--glass"
          >
            <RefreshCw size={14} className={loading ? 'animate-spin' : ''} />
            Refresh
          </button>

          <button
            type="button"
            onClick={handleProcessNow}
            disabled={processing}
            className="sylva-btn sylva-btn--sm sylva-btn--primary"
          >
            <Play size={14} />
            {processing ? 'Processing Batch...' : 'Process Staging Batch'}
          </button>
        </div>
      </div>

      {/* Medallion Architecture Cards */}
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(240px, 1fr))', gap: 16, marginBottom: 24 }}>
        {/* Bronze: Raw Staging */}
        <div className="sylva-card" style={{ padding: 20, position: 'relative', overflow: 'hidden' }}>
          <div style={{ position: 'absolute', top: 0, left: 0, right: 0, height: 4, background: 'var(--sand)' }} />
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', marginBottom: 12 }}>
            <div>
              <div style={{ fontSize: 11.5, fontWeight: 700, color: 'var(--sand)', textTransform: 'uppercase', letterSpacing: '0.06em' }}>
                Bronze Layer
              </div>
              <div style={{ fontSize: 15.5, fontWeight: 650, color: 'var(--text)' }}>Raw Discovery Staging</div>
            </div>
            <div style={{ padding: 7, background: 'var(--well)', border: '1px solid var(--line)', borderRadius: 8, color: 'var(--sand)' }}>
              <Database size={17} />
            </div>
          </div>
          <div style={{ fontSize: 30, fontWeight: 750, marginBottom: 4, color: 'var(--text)' }}>
            {(summary?.pending || 0) + (summary?.batched || 0)}
          </div>
          <div style={{ fontSize: 12.5, color: 'var(--muted)' }}>
            Unprocessed scraper observations waiting in buffer
          </div>
        </div>

        {/* Silver: Resolution & Validation */}
        <div className="sylva-card" style={{ padding: 20, position: 'relative', overflow: 'hidden' }}>
          <div style={{ position: 'absolute', top: 0, left: 0, right: 0, height: 4, background: 'var(--sky)' }} />
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', marginBottom: 12 }}>
            <div>
              <div style={{ fontSize: 11.5, fontWeight: 700, color: 'var(--sky)', textTransform: 'uppercase', letterSpacing: '0.06em' }}>
                Silver Layer
              </div>
              <div style={{ fontSize: 15.5, fontWeight: 650, color: 'var(--text)' }}>Resolved Entity Clusters</div>
            </div>
            <div style={{ padding: 7, background: 'var(--well)', border: '1px solid var(--line)', borderRadius: 8, color: 'var(--sky)' }}>
              <UserCheck size={17} />
            </div>
          </div>
          <div style={{ fontSize: 30, fontWeight: 750, marginBottom: 4, color: 'var(--text)' }}>
            {summary?.resolved_persons || 0}
          </div>
          <div style={{ fontSize: 12.5, color: 'var(--muted)' }}>
            Consolidated individuals resolved across observations
          </div>
        </div>

        {/* Gold: Master Database */}
        <div className="sylva-card" style={{ padding: 20, position: 'relative', overflow: 'hidden' }}>
          <div style={{ position: 'absolute', top: 0, left: 0, right: 0, height: 4, background: 'var(--brand)' }} />
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', marginBottom: 12 }}>
            <div>
              <div style={{ fontSize: 11.5, fontWeight: 700, color: 'var(--brand)', textTransform: 'uppercase', letterSpacing: '0.06em' }}>
                Gold Layer
              </div>
              <div style={{ fontSize: 15.5, fontWeight: 650, color: 'var(--text)' }}>Committed Master Entities</div>
            </div>
            <div style={{ padding: 7, background: 'var(--brand-bg)', border: '1px solid var(--brand-border)', borderRadius: 8, color: 'var(--brand)' }}>
              <CheckCircle2 size={17} />
            </div>
          </div>
          <div style={{ fontSize: 30, fontWeight: 750, marginBottom: 4, color: 'var(--text)' }}>
            {summary?.committed || 0}
          </div>
          <div style={{ fontSize: 12.5, color: 'var(--muted)' }}>
            Verified candidates promoted to master directory
          </div>
        </div>
      </div>

      {/* Decision Distribution Bar */}
      <div className="sylva-card" style={{ padding: '16px 20px', marginBottom: 24 }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 8, marginBottom: 12 }}>
          <div style={{ fontSize: 12.5, fontWeight: 700, color: 'var(--faint)', letterSpacing: '0.05em' }}>
            DECISION ENGINE METRICS
          </div>
          <div style={{ fontSize: 12, color: 'var(--muted)' }}>
            Last Batch Run: {summary?.last_processed_at ? new Date(summary.last_processed_at).toLocaleTimeString() : 'Awaiting triggers'}
          </div>
        </div>

        <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap' }}>
          {distribution.map((d) => {
            const colors = {
              NEW: { bg: 'var(--brand-bg)', text: 'var(--brand)' },
              ENRICH: { bg: 'color-mix(in srgb, var(--sky) 14%, transparent)', text: 'var(--sky)' },
              DUPLICATE: { bg: 'var(--well)', text: 'var(--muted)' },
              REVIEW: { bg: 'color-mix(in srgb, var(--warning) 14%, transparent)', text: 'var(--warning)' },
              CONFLICT: { bg: 'color-mix(in srgb, var(--bad) 14%, transparent)', text: 'var(--bad)' },
              IGNORE: { bg: 'var(--well)', text: 'var(--faint)' },
            }
            const c = colors[d.decision] || { bg: 'var(--well)', text: 'var(--muted)' }
            return (
              <div
                key={d.decision}
                style={{
                  padding: '6px 14px',
                  borderRadius: 10,
                  background: c.bg,
                  color: c.text,
                  border: '1px solid var(--line)',
                  fontSize: 12.5,
                  fontWeight: 650,
                  display: 'flex',
                  alignItems: 'center',
                  gap: 8,
                }}
              >
                <span>{d.decision}</span>
                <span style={{ background: 'rgba(0,0,0,0.2)', padding: '1px 6px', borderRadius: 6, fontSize: 12 }}>
                  {d.count}
                </span>
              </div>
            )
          })}
        </div>
      </div>

      {/* Tabs */}
      <div style={{ display: 'flex', gap: 8, borderBottom: '1px solid var(--line)', marginBottom: 20, overflowX: 'auto' }}>
        <button
          type="button"
          onClick={() => setActiveTab('pipeline')}
          style={{
            padding: '10px 16px',
            border: 'none',
            background: 'none',
            color: activeTab === 'pipeline' ? 'var(--brand)' : 'var(--muted)',
            fontWeight: activeTab === 'pipeline' ? 650 : 500,
            borderBottom: activeTab === 'pipeline' ? '2px solid var(--brand)' : '2px solid transparent',
            cursor: 'pointer',
            fontSize: 13.5,
            whiteSpace: 'nowrap',
          }}
        >
          Recent Staging Records ({records.length})
        </button>

        <button
          type="button"
          onClick={() => setActiveTab('graph')}
          style={{
            padding: '10px 16px',
            border: 'none',
            background: 'none',
            color: activeTab === 'graph' ? 'var(--brand)' : 'var(--muted)',
            fontWeight: activeTab === 'graph' ? 650 : 500,
            borderBottom: activeTab === 'graph' ? '2px solid var(--brand)' : '2px solid transparent',
            cursor: 'pointer',
            fontSize: 13.5,
            display: 'flex',
            alignItems: 'center',
            gap: 6,
            whiteSpace: 'nowrap',
          }}
        >
          <Sparkles size={14} />
          Knowledge Graph &amp; Signals
        </button>

        <button
          type="button"
          onClick={() => setActiveTab('nodes')}
          style={{
            padding: '10px 16px',
            border: 'none',
            background: 'none',
            color: activeTab === 'nodes' ? 'var(--brand)' : 'var(--muted)',
            fontWeight: activeTab === 'nodes' ? 650 : 500,
            borderBottom: activeTab === 'nodes' ? '2px solid var(--brand)' : '2px solid transparent',
            cursor: 'pointer',
            fontSize: 13.5,
            display: 'flex',
            alignItems: 'center',
            gap: 6,
            whiteSpace: 'nowrap',
          }}
        >
          <Radio size={14} />
          Connected Scout Nodes
        </button>

        <button
          type="button"
          onClick={() => setActiveTab('review')}
          style={{
            padding: '10px 16px',
            border: 'none',
            background: 'none',
            color: activeTab === 'review' ? 'var(--brand)' : 'var(--muted)',
            fontWeight: activeTab === 'review' ? 650 : 500,
            borderBottom: activeTab === 'review' ? '2px solid var(--brand)' : '2px solid transparent',
            cursor: 'pointer',
            fontSize: 13.5,
            display: 'flex',
            alignItems: 'center',
            gap: 6,
            whiteSpace: 'nowrap',
          }}
        >
          <span>Human Review Queue</span>
          {reviewQueue.length > 0 && (
            <span className="sylva-badge sylva-badge--sand" style={{ fontSize: 11 }}>
              {reviewQueue.length}
            </span>
          )}
        </button>
      </div>

      {/* Tab: Recent Records Table */}
      {activeTab === 'pipeline' && (
        <div className="sylva-card" style={{ padding: 0, overflow: 'hidden' }}>
          <div style={{ padding: '14px 20px', borderBottom: '1px solid var(--line)', display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 10 }}>
            <div style={{ fontSize: 13.5, fontWeight: 650, color: 'var(--text)' }}>Staged Observations</div>
            <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
              <Filter size={14} style={{ color: 'var(--faint)' }} />
              <select
                value={filterStatus}
                onChange={(e) => setFilterStatus(e.target.value)}
                className="sylva-input"
                style={{ padding: '4px 10px', height: 'auto', fontSize: 12.5, width: 'auto' }}
              >
                <option value="ALL">All Statuses</option>
                <option value="pending">Pending</option>
                <option value="batched">Batched</option>
                <option value="committed">Committed</option>
                <option value="review">Review</option>
                <option value="rejected">Rejected</option>
              </select>
            </div>
          </div>

          <div style={{ overflowX: 'auto' }}>
          <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 13 }}>
            <thead>
              <tr style={{ background: 'var(--well)', textAlign: 'left', color: 'var(--faint)' }}>
                <th style={{ padding: '10px 16px', fontSize: 12 }}>Status</th>
                <th style={{ padding: '10px 16px', fontSize: 12 }}>Candidate Name</th>
                <th style={{ padding: '10px 16px', fontSize: 12 }}>Current Employer</th>
                <th style={{ padding: '10px 16px', fontSize: 12 }}>Title</th>
                <th style={{ padding: '10px 16px', fontSize: 12 }}>Decision</th>
                <th style={{ padding: '10px 16px', fontSize: 12 }}>Confidence</th>
                <th style={{ padding: '10px 16px', fontSize: 12 }}>Staged At</th>
              </tr>
            </thead>
            <tbody>
              {records.length === 0 ? (
                <tr>
                  <td colSpan={7} style={{ padding: 32, textAlign: 'center', color: 'var(--muted)' }}>
                    No staged records found in buffer.
                  </td>
                </tr>
              ) : (
                records.map((r) => (
                  <tr key={r.id} style={{ borderBottom: '1px solid var(--line)' }}>
                    <td style={{ padding: '12px 16px' }}>
                      <span
                        className={`sylva-badge ${
                          r.processing_status === 'committed'
                            ? 'sylva-badge--lime'
                            : r.processing_status === 'review'
                            ? 'sylva-badge--sand'
                            : r.processing_status === 'pending'
                            ? 'sylva-badge--sky'
                            : ''
                        }`}
                        style={{ fontSize: 11, textTransform: 'uppercase' }}
                      >
                        {r.processing_status}
                      </span>
                    </td>
                    <td style={{ padding: '12px 16px', fontWeight: 600, color: 'var(--text)' }}>
                      <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
                        <span>{r.raw_name || 'Anonymous Recruiter'}</span>
                        <SourceProvenanceBadge source={r.extraction_source || 'scout'} size="xs" />
                      </div>
                    </td>
                    <td style={{ padding: '12px 16px', color: 'var(--text)' }}>{r.raw_company || '—'}</td>
                    <td style={{ padding: '12px 16px', color: 'var(--muted)' }}>{r.raw_title || '—'}</td>
                    <td style={{ padding: '12px 16px' }}>
                      {r.decision ? (
                        <span style={{ fontWeight: 650, fontSize: 12, color: 'var(--text)' }}>{r.decision}</span>
                      ) : (
                        <span style={{ color: 'var(--faint)' }}>Pending Batch</span>
                      )}
                    </td>
                    <td style={{ padding: '12px 16px', color: 'var(--text)' }}>
                      {Math.round((r.identity_confidence || 0) * 100)}%
                    </td>
                    <td style={{ padding: '12px 16px', color: 'var(--muted)', fontSize: 12 }}>
                      {r.created_at ? new Date(r.created_at).toLocaleTimeString() : '—'}
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
          </div>
        </div>
      )}

      {/* Tab: Open Knowledge Graph & Signals */}
      {activeTab === 'graph' && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 20 }}>
          {/* Knowledge Graph Metrics Banner */}
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(200px, 1fr))', gap: 14 }}>
            <div className="sylva-card" style={{ padding: '16px 20px' }}>
              <div style={{ fontSize: 11.5, fontWeight: 650, color: 'var(--faint)', marginBottom: 4 }}>TOTAL ENTITIES</div>
              <div style={{ fontSize: 24, fontWeight: 750, color: 'var(--sky)' }}>{knowledgeStats?.total_entities || knowledgeEntities.length}</div>
              <div style={{ fontSize: 11.5, color: 'var(--muted)', marginTop: 4 }}>Persons, Companies, Jobs, Schools</div>
            </div>
            <div className="sylva-card" style={{ padding: '16px 20px' }}>
              <div style={{ fontSize: 11.5, fontWeight: 650, color: 'var(--faint)', marginBottom: 4 }}>RELATIONSHIPS</div>
              <div style={{ fontSize: 24, fontWeight: 750, color: 'var(--brand)' }}>{knowledgeStats?.total_relationships || 0}</div>
              <div style={{ fontSize: 11.5, color: 'var(--muted)', marginTop: 4 }}>Employed By, Posted By, Attended</div>
            </div>
            <div className="sylva-card" style={{ padding: '16px 20px' }}>
              <div style={{ fontSize: 11.5, fontWeight: 650, color: 'var(--faint)', marginBottom: 4 }}>STAFFING &amp; HIRING SIGNALS</div>
              <div style={{ fontSize: 24, fontWeight: 750, color: 'var(--violet)' }}>{knowledgeStats?.total_signals || knowledgeSignals.length}</div>
              <div style={{ fontSize: 11.5, color: 'var(--muted)', marginTop: 4 }}>Hiring Surges, Certifications, Capabilities</div>
            </div>
            <div className="sylva-card" style={{ padding: '16px 20px' }}>
              <div style={{ fontSize: 11.5, fontWeight: 650, color: 'var(--faint)', marginBottom: 4 }}>EXTENSIBLE OBSERVATIONS</div>
              <div style={{ fontSize: 24, fontWeight: 750, color: 'var(--sand)' }}>{knowledgeStats?.total_observations || knowledgeObservations.length}</div>
              <div style={{ fontSize: 11.5, color: 'var(--muted)', marginTop: 4 }}>Zero-Loss Typed Observation Triples</div>
            </div>
          </div>

          {/* Active Knowledge Entities & Signals Grid */}
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 300px), 1fr))', gap: 16 }}>
            {/* Entities List */}
            <div className="sylva-card" style={{ padding: 0, overflow: 'hidden' }}>
              <div style={{ padding: '14px 20px', borderBottom: '1px solid var(--line)', fontWeight: 650, fontSize: 14, color: 'var(--text)' }}>
                Canonical Knowledge Entities ({knowledgeEntities.length})
              </div>
              <div style={{ maxHeight: 400, overflowY: 'auto' }}>
                {knowledgeEntities.length === 0 ? (
                  <div style={{ padding: 32, textAlign: 'center', color: 'var(--muted)', fontSize: 13 }}>
                    No knowledge entities extracted yet.
                  </div>
                ) : (
                  knowledgeEntities.map((e) => (
                    <div key={e.id} style={{ padding: '12px 20px', borderBottom: '1px solid var(--line)', display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                      <div>
                        <div style={{ fontWeight: 650, fontSize: 13, color: 'var(--text)' }}>{e.canonical_name}</div>
                        <div style={{ fontSize: 11.5, color: 'var(--faint)' }}>{e.primary_identifier}</div>
                      </div>
                      <span
                        className={`sylva-badge ${
                          e.entity_type === 'PERSON'
                            ? 'sylva-badge--sky'
                            : e.entity_type === 'COMPANY'
                            ? 'sylva-badge--lime'
                            : 'sylva-badge--sand'
                        }`}
                        style={{ fontSize: 11 }}
                      >
                        {e.entity_type}
                      </span>
                    </div>
                  ))
                )}
              </div>
            </div>

            {/* Staffing Signals & Capabilities */}
            <div className="sylva-card" style={{ padding: 0, overflow: 'hidden' }}>
              <div style={{ padding: '14px 20px', borderBottom: '1px solid var(--line)', fontWeight: 650, fontSize: 14, color: 'var(--text)' }}>
                Business &amp; Staffing Signals ({knowledgeSignals.length})
              </div>
              <div style={{ maxHeight: 400, overflowY: 'auto' }}>
                {knowledgeSignals.length === 0 ? (
                  <div style={{ padding: 32, textAlign: 'center', color: 'var(--muted)', fontSize: 13 }}>
                    No active hiring signals or certifications detected.
                  </div>
                ) : (
                  knowledgeSignals.map((s) => (
                    <div key={s.id} style={{ padding: '14px 20px', borderBottom: '1px solid var(--line)' }}>
                      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 4 }}>
                        <span style={{ fontWeight: 650, fontSize: 13, color: 'var(--text)' }}>{s.title}</span>
                        <span className="sylva-badge sylva-badge--sky" style={{ fontSize: 10 }}>
                          {s.signal_type}
                        </span>
                      </div>
                      <div style={{ fontSize: 12.5, color: 'var(--muted)' }}>{s.description}</div>
                    </div>
                  ))
                )}
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Tab: Multi-User Connected Scout Nodes Telemetry */}
      {activeTab === 'nodes' && (
        <ScoutNodesPanel />
      )}

      {/* Tab: Review Queue */}
      {activeTab === 'review' && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
          {reviewQueue.length === 0 ? (
            <div className="sylva-card" style={{ padding: 36, textAlign: 'center', color: 'var(--muted)' }}>
              <CheckCircle2 size={32} style={{ margin: '0 auto 12px', color: 'var(--good)' }} />
              <div style={{ fontSize: 16, fontWeight: 650, color: 'var(--text)', marginBottom: 4 }}>
                Review Queue is Clean
              </div>
              <div>No conflict or ambiguous identity records requiring manual review.</div>
            </div>
          ) : (
            reviewQueue.map((item) => (
              <div
                key={item.staging_id}
                className="sylva-card"
                style={{
                  padding: 20,
                  display: 'flex',
                  flexDirection: 'column',
                  gap: 12,
                }}
              >
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', flexWrap: 'wrap', gap: 12 }}>
                  <div>
                    <div style={{ display: 'flex', alignItems: 'center', gap: 10, marginBottom: 6, flexWrap: 'wrap' }}>
                      <span style={{ fontWeight: 700, fontSize: 16, color: 'var(--text)' }}>{item.raw_name || 'Anonymous Candidate'}</span>
                      <span className="sylva-badge sylva-badge--coral" style={{ fontSize: 11 }}>
                        {item.decision || 'REVIEW_REQUIRED'}
                      </span>
                    </div>
                    <div style={{ display: 'flex', gap: 16, flexWrap: 'wrap', fontSize: 12.5, color: 'var(--muted)' }}>
                      <span>Title: <strong style={{ color: 'var(--text)' }}>{item.raw_title || '—'}</strong></span>
                      <span>Company: <strong style={{ color: 'var(--text)' }}>{item.raw_company || '—'}</strong></span>
                      <span>Email: <strong style={{ color: 'var(--text)' }}>{item.raw_email || '—'}</strong></span>
                      <span>LinkedIn: <strong style={{ color: 'var(--text)' }}>{item.raw_linkedin ? 'Present' : 'None'}</strong></span>
                    </div>
                  </div>

                  <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                    <button
                      type="button"
                      onClick={() => handleReject(item.staging_id)}
                      className="sylva-btn sylva-btn--sm sylva-btn--glass"
                      style={{ color: 'var(--bad)' }}
                    >
                      Dismiss
                    </button>
                    <button
                      type="button"
                      onClick={() => handleCorrect(item.staging_id, item)}
                      className="sylva-btn sylva-btn--sm sylva-btn--glass"
                    >
                      Correct
                    </button>
                    <button
                      type="button"
                      onClick={() => handleNeverAccept(item.staging_id, item.raw_company || item.raw_name)}
                      className="sylva-btn sylva-btn--sm sylva-btn--danger"
                    >
                      Never Accept Pattern
                    </button>
                    <button
                      type="button"
                      onClick={() => handleApprove(item.staging_id)}
                      className="sylva-btn sylva-btn--sm sylva-btn--primary"
                    >
                      Approve
                    </button>
                  </div>
                </div>

                {/* Why Was This Held? Forensic Panel */}
                <div style={{ background: 'rgba(234, 179, 8, 0.06)', border: '1px solid rgba(234, 179, 8, 0.25)', borderRadius: 8, padding: '10px 14px' }}>
                  <div style={{ fontSize: 11, fontWeight: 800, color: 'var(--faint)', textTransform: 'uppercase', letterSpacing: '0.05em', marginBottom: 4, display: 'flex', alignItems: 'center', gap: 6 }}>
                    <span>🛡️ WHY WAS THIS HELD?</span>
                  </div>
                  <div style={{ fontSize: 13, color: 'var(--text-primary)', fontWeight: 500 }}>
                    {item.decision_reason || 'Awaiting stable profile URL, verified email anchor, or manual human corroboration'}
                  </div>
                </div>
              </div>
            ))
          )}
        </div>
      )}
    </div>
  )
}
