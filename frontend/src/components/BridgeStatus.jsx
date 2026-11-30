import React, { useState, useEffect, useCallback } from 'react'
import { Database, Loader2 } from 'lucide-react'
import api from '../services/api'
import ConnectOutlookModal from './ConnectOutlookModal'
import { SylvaButton } from './sylva'

export default function BridgeStatus({ onStatusChange, compact = false }) {
  const [status, setStatus] = useState(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState(null)
  const [isModalOpen, setIsModalOpen] = useState(false)

  const checkHealth = useCallback(async () => {
    try {
      const res = await api.get('/health/outlook')
      setStatus(res.data)
      setError(null)
      if (onStatusChange) onStatusChange(res.data.status === 'ok')
    } catch {
      setStatus({ status: 'offline', message: 'Bridge unreachable' })
      setError('Bridge unreachable')
      if (onStatusChange) onStatusChange(false)
    } finally {
      setLoading(false)
    }
  }, [onStatusChange])

  useEffect(() => {
    checkHealth()
    const interval = setInterval(() => {
      if (typeof document !== 'undefined' && document.hidden) return
      checkHealth()
    }, 25000)
    return () => clearInterval(interval)
  }, [checkHealth])

  if (loading && !status) {
    return (
      <div
        style={{
          display: 'flex',
          alignItems: 'center',
          gap: 8,
          fontSize: 12,
          color: 'var(--text-muted)',
          padding: '8px 12px',
          background: 'var(--bg-elevated)',
          border: '1px solid var(--card-border)',
          borderRadius: 'var(--radius-sm)',
        }}
      >
        <Loader2 size={14} className="animate-spin" style={{ color: 'var(--tone-lime-ink)' }} />
        <span>Checking Outlook Bridge connection...</span>
      </div>
    )
  }

  const isHealthy = status?.status === 'ok'

  if (compact) {
    return (
      <>
        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            padding: '8px 14px',
            borderRadius: 'var(--radius-sm)',
            border: `1px solid ${
              isHealthy
                ? 'color-mix(in srgb, var(--accent) 40%, transparent)'
                : 'color-mix(in srgb, var(--coral) 40%, transparent)'
            }`,
            background: isHealthy ? 'var(--tone-lime-bg)' : 'var(--tone-coral-bg)',
            color: isHealthy ? 'var(--tone-lime-ink)' : 'var(--tone-coral-ink)',
            fontSize: 12.5,
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            <span
              style={{
                width: 8,
                height: 8,
                borderRadius: '50%',
                background: isHealthy ? 'var(--accent)' : 'var(--coral)',
              }}
            />
            <strong>{isHealthy ? 'Bridge Online & Healthy' : 'Bridge Offline'}</strong>
            <span style={{ color: 'var(--text-secondary)', fontSize: 11.5 }}>
              — {isHealthy ? 'Local COM dispatch active' : 'Launch local bridge to send emails'}
            </span>
          </div>
          {!isHealthy && (
            <SylvaButton type="button" variant="glass" size="sm" onClick={() => setIsModalOpen(true)}>
              Connect Outlook
            </SylvaButton>
          )}
        </div>
        <ConnectOutlookModal
          isOpen={isModalOpen}
          onClose={() => setIsModalOpen(false)}
          onSuccess={checkHealth}
        />
      </>
    )
  }

  return (
    <div
      className="sylva-card"
      style={{
        padding: 20,
        height: '100%',
        display: 'flex',
        flexDirection: 'column',
        justifyContent: 'center',
        gap: 12,
      }}
    >
      <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
        <div
          style={{
            width: 44,
            height: 44,
            borderRadius: 12,
            background: isHealthy ? 'var(--tone-lime-bg)' : 'var(--tone-sand-bg)',
            color: isHealthy ? 'var(--tone-lime-ink)' : 'var(--tone-sand-ink)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            flexShrink: 0,
          }}
        >
          <Database size={22} />
        </div>
        <div>
          <h4 style={{ margin: 0, fontSize: 15.5, fontWeight: 700, color: 'var(--text-primary)' }}>
            {isHealthy ? 'Bridge Online & Healthy' : 'Bridge Offline / Error'}
          </h4>
          <p style={{ margin: '2px 0 0', fontSize: 12.5, color: 'var(--text-secondary)' }}>
            {isHealthy ? 'Local SMTP proxy is running' : 'Unable to connect to bridge'}
          </p>
        </div>
      </div>

      <ConnectOutlookModal
        isOpen={isModalOpen}
        onClose={() => setIsModalOpen(false)}
        onSuccess={checkHealth}
      />

      {!isHealthy && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 10, marginTop: 'auto' }}>
          <div style={{ fontSize: 12.5, fontWeight: 600, color: 'var(--tone-coral-ink)' }}>
            {status?.error || status?.message || error || 'Bridge unreachable'}
          </div>
          <SylvaButton type="button" variant="danger" size="sm" onClick={() => setIsModalOpen(true)}>
            Connect your Outlook
          </SylvaButton>
        </div>
      )}
    </div>
  )
}
