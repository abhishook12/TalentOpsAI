import React, { useState, useEffect } from 'react'
import api from '../../services/api'

export default function SentinelDashboard({ setToast }) {
  const [health, setHealth] = useState(null)
  const [queue, setQueue] = useState(null)
  const [audit, setAudit] = useState([])
  const [loading, setLoading] = useState(true)

  useEffect(() => {
    let alive = true
    const fetchData = async () => {
      try {
        const [hRes, qRes, aRes] = await Promise.all([
          api.get('/sentinel/health'),
          api.get('/sentinel/queue'),
          api.get('/sentinel/audit')
        ])
        if (!alive) return
        setHealth(hRes.data)
        setQueue(qRes.data)
        setAudit(aRes.data)
      } catch (err) {
        if (alive) setToast({ type: 'error', message: err?.response?.data?.detail || err.message || 'Failed to load Sentinel data' })
      } finally {
        if (alive) setLoading(false)
      }
    }

    fetchData()
    const interval = setInterval(() => {
      if (typeof document !== 'undefined' && document.hidden) return;
      fetchData()
    }, 25000)
    return () => {
      alive = false
      clearInterval(interval)
    }
  }, [setToast])

  const toggleEngine = async (action) => {
    try {
      await api.post(`/sentinel/toggle?action=${action}`)
      setToast({ type: 'success', message: `Engine ${action}ed` })
    } catch (err) {
      setToast({ type: 'error', message: 'Failed to toggle engine' })
    }
  }

  if (loading && !health) {
    return <div style={{ padding: '2rem', color: 'var(--text-muted)' }}>Loading Sentinel Database Health...</div>
  }

  const progressPct = queue?.total_profiles > 0 
    ? Math.min(100, (queue.profiles_analyzed / queue.total_profiles) * 100).toFixed(1) 
    : 0

  return (
    <div className="page-enter" style={{ padding: '24px 16px', maxWidth: 1200, margin: '0 auto' }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-end', flexWrap: 'wrap', gap: 14, marginBottom: 24 }}>
        <div>
          <h1 style={{ margin: '0 0 0.4rem 0', color: 'var(--text)', fontSize: 26, fontWeight: 750 }}>SENTINEL</h1>
          <p style={{ margin: 0, color: 'var(--muted)' }}>Strategic Enterprise Normalization, Trust, Integrity & Lifecycle Engine</p>
        </div>
        <div style={{ display: 'flex', gap: '0.75rem', alignItems: 'center', flexWrap: 'wrap' }}>
          <span className={`sylva-badge ${queue?.status === 'Running' ? 'sylva-badge--lime' : ''}`} style={{ padding: '6px 12px', fontSize: 12.5 }}>
            <span className="sylva-dot" style={{ background: queue?.status === 'Running' ? 'var(--brand)' : 'var(--faint)' }} />
            Engine: {queue?.status || 'Unknown'}
          </span>
          {queue?.status === 'Running' ? (
            <button type="button" className="sylva-btn sylva-btn--sm sylva-btn--glass" onClick={() => toggleEngine('stop')}>Pause Engine</button>
          ) : (
            <button type="button" className="sylva-btn sylva-btn--sm sylva-btn--primary" onClick={() => toggleEngine('start')}>Start Engine</button>
          )}
        </div>
      </div>

      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 280px), 1fr))', gap: 16, marginBottom: 16 }}>
        {/* Overall Health Card */}
        <div className="sylva-card" style={{ padding: 24, display: 'flex', flexDirection: 'column', justifyContent: 'center' }}>
          <div style={{ color: 'var(--faint)', fontSize: 12, textTransform: 'uppercase', letterSpacing: '0.08em', marginBottom: 14, fontWeight: 650 }}>
            Overall Quality Score
          </div>
          <div style={{ display: 'flex', alignItems: 'flex-end', gap: 12 }}>
            <span style={{ fontSize: '3.5rem', fontWeight: 800, lineHeight: 1, color: 'var(--brand)' }}>
              {health?.overall_quality_score}
            </span>
            <span style={{ fontSize: '1.35rem', color: 'var(--muted)', paddingBottom: '0.35rem' }}>/ 100</span>
          </div>
          <p style={{ marginTop: 14, color: 'var(--muted)', fontSize: 13.5 }}>
            Average completeness and integrity score across {health?.total_profiles.toLocaleString()} recruiter profiles.
          </p>
        </div>

        {/* Engine Progress Card */}
        <div className="sylva-card" style={{ padding: 24 }}>
          <div style={{ color: 'var(--faint)', fontSize: 12, textTransform: 'uppercase', letterSpacing: '0.08em', marginBottom: 18, fontWeight: 650 }}>
            Engine Progress
          </div>
          
          <div style={{ marginBottom: 18 }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: 8, fontSize: 13.5 }}>
              <span style={{ color: 'var(--text)' }}>Scanning Database</span>
              <span style={{ color: 'var(--muted)' }}>{progressPct}%</span>
            </div>
            <div style={{ width: '100%', height: 6, background: 'var(--well)', borderRadius: 99, overflow: 'hidden' }}>
              <div style={{
                width: `${progressPct}%`,
                height: '100%',
                background: 'var(--brand)',
                transition: 'width 1s ease',
              }} />
            </div>
          </div>

          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 14 }}>
            <div>
              <div style={{ fontSize: 12, color: 'var(--faint)' }}>Profiles Analyzed</div>
              <div style={{ fontSize: 22, fontWeight: 700, color: 'var(--text)' }}>{queue?.profiles_analyzed.toLocaleString()}</div>
            </div>
            <div>
              <div style={{ fontSize: 12, color: 'var(--faint)' }}>Anomalies Repaired</div>
              <div style={{ fontSize: 22, fontWeight: 700, color: 'var(--brand)' }}>{queue?.profiles_repaired.toLocaleString()}</div>
            </div>
          </div>
          <div style={{ marginTop: 14, fontSize: 12, color: 'var(--muted)', fontFamily: 'var(--mono)' }}>
            &gt; {queue?.current_task_description || 'Idle'}
          </div>
        </div>
      </div>

      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 300px), 1fr))', gap: 16 }}>
        {/* Missing Info Breakdown */}
        <div className="sylva-card" style={{ padding: 22 }}>
          <h3 style={{ margin: '0 0 18px 0', fontSize: 15, fontWeight: 700, color: 'var(--text)' }}>Missing Information Tracker</h3>
          <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
            {[
              { label: 'Missing Email', val: health?.missing_breakdown?.email },
              { label: 'Missing Phone', val: health?.missing_breakdown?.phone },
              { label: 'Missing LinkedIn', val: health?.missing_breakdown?.linkedin },
              { label: 'Missing Location', val: health?.missing_breakdown?.location },
              { label: 'Missing Company', val: health?.missing_breakdown?.company }
            ].map(item => (
              <div key={item.label} style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                <span style={{ color: 'var(--text)', fontSize: 13.5 }}>{item.label}</span>
                <span className={`sylva-badge ${item.val > 0 ? 'sylva-badge--coral' : 'sylva-badge--lime'}`}>
                  {item.val?.toLocaleString() || 0}
                </span>
              </div>
            ))}
          </div>
        </div>

        {/* Audit Log */}
        <div className="sylva-card" style={{ padding: 22, display: 'flex', flexDirection: 'column' }}>
          <h3 style={{ margin: '0 0 18px 0', fontSize: 15, fontWeight: 700, color: 'var(--text)' }}>Live Audit Log</h3>
          <div style={{ flex: 1, overflowY: 'auto', maxHeight: 400, paddingRight: 6 }}>
            {audit.length === 0 ? (
              <div style={{ color: 'var(--muted)', textAlign: 'center', padding: 28 }}>No repairs made yet.</div>
            ) : (
              <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                {audit.map(log => (
                  <div key={log.id} style={{
                    padding: 14,
                    background: 'var(--well)',
                    border: '1px solid var(--line)',
                    borderRadius: 10,
                    fontSize: 13,
                  }}>
                    <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: 6 }}>
                      <span style={{ color: 'var(--text)', fontWeight: 650 }}>{log.recruiter_name}</span>
                      <span style={{ color: 'var(--faint)', fontSize: 11.5 }}>{new Date(log.timestamp + 'Z').toLocaleTimeString()}</span>
                    </div>
                    <div style={{ color: 'var(--brand)', marginBottom: 4, fontWeight: 600 }}>Fixed {log.field_changed} ({log.reason})</div>
                    <div style={{ display: 'flex', gap: 8, color: 'var(--muted)', fontFamily: 'var(--mono)', fontSize: 12 }}>
                      <span style={{ textDecoration: 'line-through', opacity: 0.6 }}>{log.previous_value || 'NULL'}</span>
                      <span>&rarr;</span>
                      <span style={{ color: 'var(--text)' }}>{log.new_value || 'NULL'}</span>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  )
}
