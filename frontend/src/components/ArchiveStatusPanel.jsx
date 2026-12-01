import React, { useEffect, useState, useCallback } from 'react'
import { Archive, CheckCircle2, XCircle, AlertTriangle, Download, RefreshCw, Eye, EyeOff, FileSpreadsheet } from 'lucide-react'
import api from '../services/api'
import toast from 'react-hot-toast'

const STATUS_STYLES = {
  archived: { bg: 'rgba(16, 185, 129, 0.12)', color: '#10b981', label: 'Archived' },
  normalized: { bg: 'rgba(59, 130, 246, 0.12)', color: '#3b82f6', label: 'Normalized' },
  visible_in_site: { bg: 'rgba(34, 197, 94, 0.15)', color: '#22c55e', label: 'Visible in Site' },
  validated: { bg: 'rgba(245, 158, 11, 0.12)', color: '#f59e0b', label: 'Validated' },
  rejected: { bg: 'rgba(239, 68, 68, 0.12)', color: '#ef4444', label: 'Rejected' },
  failed: { bg: 'rgba(239, 68, 68, 0.18)', color: '#dc2626', label: 'Failed' },
}

export default function ArchiveStatusPanel({ initialData = null }) {
  const [state, setState] = useState(
    initialData || {
      configured: false,
      items: [],
      bucket: 'talentops-archive',
      current_usage_bytes: 0,
      max_bucket_bytes: 943718400,
    }
  )
  const [loading, setLoading] = useState(!initialData)
  const [filter, setFilter] = useState('all')

  const fetchManifests = useCallback(async () => {
    setLoading(true)
    try {
      const res = await api.get('/archive/manifests')
      if (res?.data) {
        setState(res.data)
      }
    } catch {
      toast.error('Failed to load TalentOps Archive manifests')
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => {
    if (!initialData) {
      fetchManifests()
    }
  }, [initialData, fetchManifests])

  const handleSignedDownload = async (manifestId) => {
    try {
      const res = await api.post(`/archive/manifests/${manifestId}/signed-url`)
      if (res?.data?.signed_url) {
        window.open(res.data.signed_url, '_blank', 'noopener,noreferrer')
        fetchManifests()
      }
    } catch (err) {
      toast.error(err?.response?.data?.detail || 'Failed to generate signed download URL')
    }
  }

  const items = state.items || []
  const acceptedCount = items.filter((i) => ['archived', 'normalized', 'visible_in_site'].includes(i.ingestion_status)).length
  const rejectedCount = items.filter((i) => ['rejected', 'failed'].includes(i.ingestion_status)).length
  const filteredItems = items.filter((i) => {
    if (filter === 'accepted') return ['archived', 'normalized', 'visible_in_site'].includes(i.ingestion_status)
    if (filter === 'rejected') return ['rejected', 'failed'].includes(i.ingestion_status)
    return true
  })

  const usageMb = ((state.current_usage_bytes || 0) / (1024 * 1024)).toFixed(2)
  const capMb = ((state.max_bucket_bytes || 943718400) / (1024 * 1024)).toFixed(0)

  return (
    <div className="sylva-card" style={{ padding: '1.25rem', display: 'flex', flexDirection: 'column', gap: '1rem' }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 12 }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
          <Archive size={18} />
          <div>
            <h3 style={{ margin: 0, fontSize: 15, fontWeight: 700 }}>TalentOps Archive Import Status</h3>
            <div style={{ fontSize: 12, color: 'var(--text-muted)' }}>
              Private bucket: <code>{state.bucket || 'talentops-archive'}</code> · Usage: {usageMb} MB / {capMb} MB
            </div>
          </div>
        </div>

        <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
          <button type="button" onClick={() => setFilter('all')} className="sylva-btn sylva-btn--glass sylva-btn--sm">
            All ({items.length})
          </button>
          <button type="button" onClick={() => setFilter('accepted')} className="sylva-btn sylva-btn--glass sylva-btn--sm">
            Accepted ({acceptedCount})
          </button>
          <button type="button" onClick={() => setFilter('rejected')} className="sylva-btn sylva-btn--glass sylva-btn--sm">
            Rejected / Failed ({rejectedCount})
          </button>
          <button type="button" onClick={fetchManifests} className="sylva-icon-btn" title="Refresh archive manifests">
            <RefreshCw size={14} className={loading ? 'animate-spin' : ''} />
          </button>
        </div>
      </div>

      {!state.configured && (
        <div style={{ padding: '10px 14px', borderRadius: 8, background: 'rgba(245, 158, 11, 0.1)', border: '1px solid rgba(245, 158, 11, 0.3)', display: 'flex', alignItems: 'center', gap: 8, fontSize: 12.5 }}>
          <AlertTriangle size={15} style={{ color: '#f59e0b', flexShrink: 0 }} />
          <span>Archive project credentials are not yet configured on the backend environment. No Desktop files have been uploaded.</span>
        </div>
      )}

      {filteredItems.length === 0 ? (
        <div style={{ padding: '2rem', textAlign: 'center', color: 'var(--text-muted)', fontSize: 13 }}>
          No archive manifests recorded yet.
        </div>
      ) : (
        <div style={{ overflowX: 'auto' }}>
          <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 12.5 }}>
            <thead>
              <tr style={{ borderBottom: '1px solid var(--card-border)', textAlign: 'left', color: 'var(--text-muted)', fontSize: 11, textTransform: 'uppercase' }}>
                <th style={{ padding: '8px 10px' }}>Source File & Provenance</th>
                <th style={{ padding: '8px 10px' }}>Archive Status</th>
                <th style={{ padding: '8px 10px' }}>Rows / Cols</th>
                <th style={{ padding: '8px 10px' }}>Site Visibility</th>
                <th style={{ padding: '8px 10px' }}>Rejection / Notes</th>
                <th style={{ padding: '8px 10px' }}>Retrieval</th>
              </tr>
            </thead>
            <tbody>
              {filteredItems.map((m) => {
                const st = STATUS_STYLES[m.ingestion_status] || STATUS_STYLES.validated
                const canDownload = Boolean(m.storage_object_path) && ['archived', 'normalized', 'visible_in_site'].includes(m.ingestion_status)
                return (
                  <tr key={m.id} style={{ borderBottom: '1px solid var(--card-border)' }}>
                    <td style={{ padding: '10px' }}>
                      <div style={{ display: 'flex', alignItems: 'center', gap: 6, fontWeight: 600 }}>
                        <FileSpreadsheet size={14} />
                        <span>{m.source_filename}</span>
                        {m.sheet_name && <span style={{ color: 'var(--text-muted)', fontWeight: 400 }}>({m.sheet_name})</span>}
                      </div>
                      <div style={{ fontSize: 11, color: 'var(--text-muted)', marginTop: 2 }}>
                        {m.source_path_or_label} · SHA256: <code>{String(m.sha256_hash || '').slice(0, 12)}</code> · By {m.imported_by}
                      </div>
                    </td>
                    <td style={{ padding: '10px' }}>
                      <span style={{ display: 'inline-flex', alignItems: 'center', gap: 5, padding: '3px 9px', borderRadius: 999, fontSize: 11, fontWeight: 700, background: st.bg, color: st.color }}>
                        {['rejected', 'failed'].includes(m.ingestion_status) ? <XCircle size={12} /> : <CheckCircle2 size={12} />}
                        {st.label}
                      </span>
                    </td>
                    <td style={{ padding: '10px', whiteSpace: 'nowrap' }}>
                      {m.total_rows ?? 0} rows / {m.total_columns ?? 0} cols
                    </td>
                    <td style={{ padding: '10px' }}>
                      {m.is_visible_in_site ? (
                        <span style={{ display: 'inline-flex', alignItems: 'center', gap: 4, color: '#22c55e', fontWeight: 600 }}>
                          <Eye size={13} /> Visible ({m.staged_record_count || 0})
                        </span>
                      ) : (
                        <span style={{ display: 'inline-flex', alignItems: 'center', gap: 4, color: 'var(--text-muted)' }}>
                          <EyeOff size={13} /> Not in live site
                        </span>
                      )}
                    </td>
                    <td style={{ padding: '10px', color: m.rejection_reason ? '#ef4444' : 'var(--text-muted)', maxWidth: 280 }}>
                      {m.rejection_reason || '—'}
                    </td>
                    <td style={{ padding: '10px' }}>
                      {canDownload ? (
                        <button
                          type="button"
                          onClick={() => handleSignedDownload(m.id)}
                          className="sylva-btn sylva-btn--glass sylva-btn--sm"
                          style={{ display: 'inline-flex', alignItems: 'center', gap: 5 }}
                        >
                          <Download size={12} /> Signed URL ({m.retrieval_count || 0})
                        </button>
                      ) : (
                        <span style={{ color: 'var(--text-muted)' }}>—</span>
                      )}
                    </td>
                  </tr>
                )
              })}
            </tbody>
          </table>
        </div>
      )}
    </div>
  )
}
