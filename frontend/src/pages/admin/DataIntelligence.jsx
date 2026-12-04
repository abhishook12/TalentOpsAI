import React, { useState, useEffect } from 'react'
import api from '../../services/api'

export default function DataIntelligence({ setToast }) {
  const [stats, setStats] = useState(null)
  const [engineState, setEngineState] = useState(null)
  const [loading, setLoading] = useState(true)

  useEffect(() => {
    let alive = true
    const fetchData = async () => {
      try {
        const res = await api.get('/admin/intelligence-stats')
        if (!alive) return
        setStats(res.data?.metrics || null)
        setEngineState(res.data?.engine_state || null)
      } catch (err) {
        if (alive) setToast({ type: 'error', message: err?.response?.data?.detail || err.message || 'Failed to load Data Intelligence stats' })
      } finally {
        if (alive) setLoading(false)
      }
    }

    fetchData()
    const interval = setInterval(() => {
      if (typeof document !== 'undefined' && document.hidden) return
      fetchData()
    }, 30000)
    return () => {
      alive = false
      clearInterval(interval)
    }
  }, [setToast])

  if (loading && !stats) {
    return <div style={{ padding: '2rem', color: 'var(--text-muted)' }}>Loading Data Intelligence...</div>
  }

  const statCards = [
    { label: 'Total Recruiters', value: stats?.total_recruiters, color: 'var(--brand)' },
    { label: 'Profiles Processed', value: stats?.total_processed, color: 'var(--sky)' },
    { label: 'Profiles Enriched', value: stats?.profiles_enriched, color: 'var(--good)' },
    { label: 'Duplicates Merged', value: stats?.duplicates_merged, color: 'var(--bad)' },
    { label: 'Domains Mapped', value: stats?.domains_mapped, color: 'var(--violet)' },
    { label: 'Logos Assigned', value: stats?.logos_assigned, color: 'var(--sand)' },
    { label: 'Needs Review', value: stats?.records_needing_review, color: 'var(--bad)' },
    { label: 'Avg Completeness', value: stats?.average_completeness != null ? `${stats.average_completeness}%` : null, color: 'var(--text)' },
  ]

  return (
    <div className="page-enter" style={{ padding: '24px 16px', maxWidth: 1200, margin: '0 auto' }}>
      <div style={{ marginBottom: '1.75rem', display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', flexWrap: 'wrap', gap: 12 }}>
        <div>
          <h1 style={{ margin: '0 0 0.4rem 0', color: 'var(--text)', fontSize: 26, fontWeight: 750 }}>Data Intelligence</h1>
          <p style={{ margin: 0, color: 'var(--muted)' }}>Real-time metrics of the Sentinel Engine.</p>
        </div>
        {engineState && (
          <div className="sylva-card" style={{ padding: '8px 14px', fontSize: 13 }}>
            <span style={{ color: 'var(--faint)' }}>Engine: </span>
            <span style={{ color: engineState.status === 'Running' ? 'var(--brand)' : 'var(--muted)', fontWeight: 650 }}>{engineState.status}</span>
            {engineState.current_task && engineState.current_task !== 'No active task' && (
              <span style={{ color: 'var(--faint)', marginLeft: 8 }}>— {engineState.current_task}</span>
            )}
          </div>
        )}
      </div>

      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))', gap: 16 }}>
        {statCards.map((card, i) => (
          <div key={i} className="sylva-card" style={{ padding: '20px 22px' }}>
            <div style={{ color: 'var(--faint)', fontSize: 12, textTransform: 'uppercase', letterSpacing: '0.07em', marginBottom: 12, fontWeight: 650 }}>
              {card.label}
            </div>
            <div style={{ fontSize: 34, fontWeight: 750, color: card.color }}>
              {card.value != null
                ? (typeof card.value === 'string' ? card.value : card.value.toLocaleString())
                : 0}
            </div>
          </div>
        ))}
      </div>
    </div>
  )
}
