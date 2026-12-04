import React, { useEffect, useState, useCallback, useRef } from 'react'
import { CheckCircle2, XCircle, Clock, Loader2, Pause, Play, RefreshCw, AlertTriangle, ExternalLink } from 'lucide-react'
import api from '../services/api'
import toast from 'react-hot-toast'
import { SylvaCard, SylvaButton, SylvaBadge } from './sylva'

export default function CampaignProgress({ campaignId, onStatusChange }) {
  const [data, setData] = useState({
    status: 'queued',
    total: 0,
    sent: 0,
    failed: 0,
    pending: 0,
    queued: 0,
    sending: 0,
    retrying: 0,
    progress_percent: 0,
    has_auth_error: false,
  })
  const [, setLoading] = useState(true)
  const [actionLoading, setActionLoading] = useState(false)
  const prevStatusRef = useRef(null)
  const isFirstFetchRef = useRef(true)

  const fetchProgress = useCallback(async () => {
    if (!campaignId) return
    try {
      const res = await api.get(`/campaigns/${campaignId}/progress`)
      if (res.data) {
        setData((prev) => ({ ...prev, ...res.data }))
        setLoading(false)
        const newStatus = res.data.status
        const oldStatus = prevStatusRef.current
        if (onStatusChange && !isFirstFetchRef.current && oldStatus && newStatus !== oldStatus) {
          onStatusChange(newStatus, oldStatus)
        }
        prevStatusRef.current = newStatus
        isFirstFetchRef.current = false
      }
    } catch (err) {
      console.warn('Progress fetch fallback polling:', err)
      setLoading(false)
    }
  }, [campaignId, onStatusChange])

  useEffect(() => {
    fetchProgress()
    const isTerminal = ['completed', 'failed', 'cancelled'].includes(data.status)
    const intervalMs = isTerminal ? 10000 : 1500
    const timer = setInterval(() => {
      fetchProgress()
    }, intervalMs)
    return () => clearInterval(timer)
  }, [fetchProgress, data.status])

  const handlePause = async () => {
    setActionLoading(true)
    try {
      await api.post(`/campaigns/${campaignId}/pause`)
      toast.success('Campaign paused')
      fetchProgress()
    } catch {
      toast.error('Failed to pause campaign')
    } finally {
      setActionLoading(false)
    }
  }

  const handleResume = async () => {
    setActionLoading(true)
    try {
      await api.post(`/campaigns/${campaignId}/resume`)
      toast.success('Campaign resumed')
      fetchProgress()
    } catch {
      toast.error('Failed to resume campaign')
    } finally {
      setActionLoading(false)
    }
  }

  const processed = (data.sent || 0) + (data.failed || 0)
  const percent = data.total > 0 ? Math.min(100, Math.round((processed / data.total) * 100)) : 0
  const isCompleted = data.status === 'completed' || (data.total > 0 && processed >= data.total)
  const isActive = data.status === 'active' || data.status === 'sending'
  const isPaused = data.status === 'paused'

  return (
    <SylvaCard>
      <div style={{ display: 'flex', flexDirection: 'column', gap: 18 }}>
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: 12 }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
            <div
              style={{
                width: 40,
                height: 40,
                borderRadius: 12,
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                background: isCompleted ? 'var(--tone-lime-bg)' : isPaused ? 'var(--tone-sand-bg)' : 'var(--tone-sky-bg)',
                color: isCompleted ? 'var(--tone-lime-ink)' : isPaused ? 'var(--tone-sand-ink)' : 'var(--tone-sky-ink)',
                border: '1px solid var(--card-border)',
              }}
            >
              {isCompleted ? (
                <CheckCircle2 size={18} />
              ) : isPaused ? (
                <Pause size={18} />
              ) : (
                <Loader2 size={18} className="animate-spin" />
              )}
            </div>
            <div>
              <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                <h3 style={{ fontSize: 16, fontWeight: 700, color: 'var(--text-primary)', margin: 0 }}>
                  {isCompleted ? 'Campaign Completed' : isPaused ? 'Campaign Paused' : data.status === 'queued' ? 'Campaign Queued' : data.status === 'failed' ? 'Campaign Failed' : 'Live Delivery in Progress'}
                </h3>
                <SylvaBadge tone={isCompleted ? 'lime' : isPaused ? 'sand' : 'sky'} dot>
                  {(data.status || 'Active').toUpperCase()}
                </SylvaBadge>
              </div>
              <p style={{ fontSize: 12.5, color: 'var(--text-secondary)', margin: '3px 0 0' }}>
                {isCompleted
                  ? `All ${data.total} recipients have been processed.`
                  : isPaused
                  ? 'Queue is paused. Resuming will continue remaining recipients.'
                  : data.status === 'queued' ? 'Preparing recipients for dispatch.'
                  : data.status === 'failed' ? 'Review the campaign before trying again.'
                  : 'Dispatching outreach in real-time via high-speed Cloud Direct API.'}
              </p>
            </div>
          </div>

          <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            {isActive && (
              <SylvaButton type="button" variant="glass" size="sm" icon={Pause} onClick={handlePause} disabled={actionLoading}>
                Pause
              </SylvaButton>
            )}
            {isPaused && (
              <SylvaButton type="button" variant="primary" size="sm" icon={Play} onClick={handleResume} disabled={actionLoading}>
                Resume
              </SylvaButton>
            )}
            <button
              type="button"
              onClick={fetchProgress}
              className="sylva-icon-btn"
              title="Refresh Progress"
              aria-label="Refresh Progress"
            >
              <RefreshCw size={15} />
            </button>
          </div>
        </div>

        {/* ── Google Re-auth Warning Banner ── */}
        {data.has_auth_error && (
          <div style={{
            display: 'flex',
            alignItems: 'center',
            gap: 12,
            padding: '11px 16px',
            borderRadius: 'var(--radius-sm)',
            background: 'color-mix(in oklab, #f59e0b 12%, transparent)',
            border: '1px solid color-mix(in oklab, #f59e0b 35%, transparent)',
          }}>
            <AlertTriangle size={16} style={{ color: '#f59e0b', flexShrink: 0 }} />
            <div style={{ flex: 1 }}>
              <div style={{ fontSize: 12.5, fontWeight: 700, color: '#f59e0b' }}>Google Account Authorization Expired</div>
              <div style={{ fontSize: 11.5, color: 'var(--text-secondary)', marginTop: 2 }}>
                Your Google token was revoked. Reconnect your Google account in Settings to resume delivery.
              </div>
            </div>
            <a
              href="/settings?tab=api&reconnect=google"
              style={{
                display: 'inline-flex',
                alignItems: 'center',
                gap: 5,
                padding: '6px 14px',
                borderRadius: 999,
                fontSize: 12,
                fontWeight: 700,
                background: '#f59e0b',
                color: '#fff',
                textDecoration: 'none',
                whiteSpace: 'nowrap',
                flexShrink: 0,
              }}
            >
              <ExternalLink size={12} />
              Reconnect Google
            </a>
          </div>
        )}

        <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', fontSize: 12 }}>
            <span style={{ fontWeight: 700, color: 'var(--text-muted)', textTransform: 'uppercase', letterSpacing: '0.05em', fontSize: 11 }}>
              Delivery Progress
            </span>
            <span style={{ fontWeight: 700, color: 'var(--text-primary)', fontSize: 13.5 }}>
              {percent}%{' '}
              <span style={{ fontSize: 12, fontWeight: 500, color: 'var(--text-muted)' }}>
                ({data.sent} of {data.total} Sent)
              </span>
            </span>
          </div>
          <div style={{ width: '100%', height: 10, borderRadius: 999, background: 'var(--pill-bg)', border: '1px solid var(--card-border)', overflow: 'hidden', padding: 2 }}>
            <div
              style={{
                height: '100%',
                borderRadius: 999,
                width: `${Math.max(2, percent)}%`,
                background: isCompleted ? 'var(--accent)' : 'var(--sky)',
                transition: 'width 0.3s ease',
              }}
            />
          </div>
        </div>

        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(150px, 1fr))', gap: 10 }}>
          <div style={{ padding: 14, borderRadius: 'var(--radius-sm)', background: 'var(--bg-elevated)', border: '1px solid var(--card-border)' }}>
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
              <span style={{ fontSize: 10.5, fontWeight: 700, color: 'var(--text-muted)', textTransform: 'uppercase' }}>Sent / Delivered</span>
              <CheckCircle2 size={15} style={{ color: 'var(--tone-lime-ink)' }} />
            </div>
            <div style={{ fontSize: 22, fontWeight: 700, color: 'var(--text-primary)', marginTop: 6 }}>{data.sent}</div>
            <div style={{ fontSize: 11, color: 'var(--text-muted)', marginTop: 2 }}>
              {data.delivered > 0 ? `${data.delivered} verified delivered` : 'Successfully dispatched'}
            </div>
          </div>

          <div style={{ padding: 14, borderRadius: 'var(--radius-sm)', background: 'var(--bg-elevated)', border: '1px solid var(--card-border)' }}>
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
              <span style={{ fontSize: 10.5, fontWeight: 700, color: 'var(--text-muted)', textTransform: 'uppercase' }}>In-Flight</span>
              <Loader2 size={15} className="animate-spin" style={{ color: 'var(--tone-sky-ink)' }} />
            </div>
            <div style={{ fontSize: 22, fontWeight: 700, color: 'var(--tone-sky-ink)', marginTop: 6 }}>{data.sending || 0}</div>
            <div style={{ fontSize: 11, color: 'var(--text-muted)', marginTop: 2 }}>Currently sending</div>
          </div>

          <div style={{ padding: 14, borderRadius: 'var(--radius-sm)', background: 'var(--bg-elevated)', border: '1px solid var(--card-border)' }}>
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
              <span style={{ fontSize: 10.5, fontWeight: 700, color: 'var(--text-muted)', textTransform: 'uppercase' }}>Pending</span>
              <Clock size={15} style={{ color: 'var(--tone-sand-ink)' }} />
            </div>
            <div style={{ fontSize: 22, fontWeight: 700, color: 'var(--tone-sand-ink)', marginTop: 6 }}>
              {data.pending ?? Math.max(0, data.total - data.sent - data.failed)}
            </div>
            <div style={{ fontSize: 11, color: 'var(--text-muted)', marginTop: 2 }}>Remaining in queue</div>
          </div>

          <div style={{ padding: 14, borderRadius: 'var(--radius-sm)', background: 'var(--bg-elevated)', border: '1px solid var(--card-border)' }}>
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
              <span style={{ fontSize: 10.5, fontWeight: 700, color: 'var(--text-muted)', textTransform: 'uppercase' }}>Bounced / Failed</span>
              <XCircle size={15} style={{ color: 'var(--tone-coral-ink)' }} />
            </div>
            <div style={{ fontSize: 22, fontWeight: 700, color: 'var(--tone-coral-ink)', marginTop: 6 }}>{data.failed || data.bounced || 0}</div>
            <div style={{ fontSize: 11, color: 'var(--tone-coral-ink)', opacity: 0.85, marginTop: 2 }}>
              {data.bounced > 0 ? `${data.bounced} NDR bounces detected` : 'Quarantined'}
            </div>
          </div>
        </div>
      </div>
    </SylvaCard>
  )
}
