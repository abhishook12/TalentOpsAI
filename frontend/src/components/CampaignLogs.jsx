import React, { useState, useMemo } from 'react'
import { useQuery } from '@tanstack/react-query'
import {
  Loader2,
  CheckCircle2,
  XCircle,
  Search,
  RefreshCw,
  Mail,
  AlertCircle,
  Clock,
  Send,
  Download,
  ExternalLink,
} from 'lucide-react'
import toast from 'react-hot-toast'
import api from '../services/api'
import { SylvaCard, SylvaSegmented, SylvaButton, SylvaBadge } from './sylva'

// Detect Google token errors from error strings
function isGoogleTokenError(error) {
  if (!error) return false
  const lower = error.toLowerCase()
  return (
    lower.includes('google token') ||
    lower.includes('invalid_grant') ||
    lower.includes('gmail api error') ||
    (lower.includes('token expired') && lower.includes('google'))
  )
}

export default function CampaignLogs({ campaignId }) {
  const [filter, setFilter] = useState('all')
  const [search, setSearch] = useState('')

  const { data: logsData, isLoading: loading, refetch, isFetching } = useQuery({
    queryKey: ['campaign-logs', campaignId],
    queryFn: async () => {
      if (!campaignId) return []
      const res = await api.get(`/campaigns/${campaignId}/delivery-logs`)
      return res.data.items || []
    },
    enabled: !!campaignId,
    refetchInterval: 15000,
    refetchIntervalInBackground: false,
  })

  const logs = useMemo(() => logsData || [], [logsData])

  const filteredLogs = useMemo(
    () =>
      logs.filter((log) => {
        const statusLower = (log.status || '').toLowerCase()
        if (filter === 'delivered' && !['delivered', 'sent'].includes(statusLower)) return false
        if (filter === 'sending' && !['sending', 'retrying'].includes(statusLower)) return false
        if (filter === 'queued' && !['queued', 'pending'].includes(statusLower)) return false
        if (filter === 'failed' && !['failed', 'bounced'].includes(statusLower)) return false

        if (search.trim()) {
          const q = search.toLowerCase()
          const matchEmail = (log.email || '').toLowerCase().includes(q)
          const matchError = (log.error || '').toLowerCase().includes(q)
          return matchEmail || matchError
        }
        return true
      }),
    [logs, filter, search]
  )

  const exportCsv = () => {
    if (!logs.length) {
      toast.error('No delivery logs to export')
      return
    }
    const headers = ['Recipient Email', 'Status', 'Timestamp', 'Delivery Notes', 'Retry Count']
    const rows = logs.map((l) => [
      `"${l.email || ''}"`,
      `"${l.status || ''}"`,
      `"${l.last_sent ? new Date(l.last_sent).toLocaleString() : ''}"`,
      `"${(l.error || (['delivered', 'sent'].includes((l.status || '').toLowerCase()) ? 'Sent via Direct Cloud API' : '')).replace(/"/g, '""')}"`,
      l.retry_count || 0,
    ])
    const csvContent = 'data:text/csv;charset=utf-8,' + [headers.join(','), ...rows.map((r) => r.join(','))].join('\n')
    const encodedUri = encodeURI(csvContent)
    const link = document.createElement('a')
    link.setAttribute('href', encodedUri)
    link.setAttribute('download', `campaign_${campaignId}_delivery_ledger.csv`)
    document.body.appendChild(link)
    link.click()
    document.body.removeChild(link)
    toast.success(`Exported ${logs.length} delivery records to CSV!`)
  }

  const sentCount = logs.filter((l) => ['sent', 'delivered'].includes((l.status || '').toLowerCase())).length
  const failedCount = logs.filter((l) => ['failed', 'bounced'].includes((l.status || '').toLowerCase())).length
  const inFlightCount = logs.filter((l) => ['sending', 'retrying', 'queued', 'pending'].includes((l.status || '').toLowerCase())).length

  return (
    <SylvaCard style={{ padding: 0, overflow: 'hidden' }}>
      <div style={{ padding: '12px 16px', borderBottom: '1px solid var(--card-border)', display: 'flex', flexWrap: 'wrap', justifyContent: 'space-between', alignItems: 'center', gap: 10 }}>
        <SylvaSegmented
          variant="seg"
          ariaLabel="Delivery filter"
          value={filter}
          onChange={setFilter}
          items={[
            { id: 'all', label: `All (${logs.length})` },
            { id: 'delivered', label: `Sent / Delivered (${sentCount})` },
            { id: 'sending', label: `In-Flight (${inFlightCount})` },
            { id: 'failed', label: `Bounced / Failed (${failedCount})` },
          ]}
        />

        <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
          <div style={{ position: 'relative' }}>
            <Search size={14} style={{ position: 'absolute', left: 10, top: '50%', transform: 'translateY(-50%)', color: 'var(--text-muted)', pointerEvents: 'none' }} />
            <input
              type="text"
              placeholder="Search recipient..."
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              style={{ width: 210, paddingLeft: 32, height: 34, fontSize: 12.5 }}
            />
          </div>
          <SylvaButton type="button" variant="glass" size="sm" icon={Download} onClick={exportCsv}>
            Export CSV
          </SylvaButton>
          <button
            type="button"
            onClick={() => refetch()}
            disabled={isFetching}
            className="sylva-icon-btn"
            style={{ width: 34, height: 34 }}
            title="Refresh logs"
          >
            <RefreshCw size={14} className={isFetching ? 'animate-spin' : ''} />
          </button>
        </div>
      </div>

      <div className="custom-scrollbar" style={{ overflowX: 'auto', maxHeight: 420 }}>
        {loading && logs.length === 0 ? (
          <div style={{ padding: '48px 16px', display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 10, color: 'var(--text-muted)' }}>
            <Loader2 size={26} className="animate-spin" style={{ color: 'var(--tone-sky-ink)' }} />
            <span style={{ fontSize: 12.5 }}>Connecting to live delivery stream...</span>
          </div>
        ) : filteredLogs.length === 0 ? (
          <div style={{ padding: '48px 16px', display: 'flex', flexDirection: 'column', alignItems: 'center', textAlign: 'center', color: 'var(--text-muted)' }}>
            <Mail size={32} style={{ opacity: 0.4, marginBottom: 8 }} />
            <div style={{ fontSize: 13, fontWeight: 600, color: 'var(--text-secondary)' }}>No delivery logs recorded yet</div>
            <p style={{ fontSize: 11.5, marginTop: 4 }}>
              Logs stream in real time as the Outlook Bridge dispatches emails.
            </p>
          </div>
        ) : (
          <table className="sylva-table--stack" style={{ width: '100%', textAlign: 'left', borderCollapse: 'collapse' }}>
            <thead style={{ background: 'var(--table-header-bg)', backdropFilter: 'blur(12px)', position: 'sticky', top: 0, borderBottom: '1px solid var(--card-border)', zIndex: 10 }}>
              <tr>
                <th style={{ padding: '10px 16px', fontWeight: 700, fontSize: 11, color: 'var(--text-muted)', textTransform: 'uppercase', letterSpacing: '0.06em' }}>Recipient</th>
                <th style={{ padding: '10px 16px', fontWeight: 700, fontSize: 11, color: 'var(--text-muted)', textTransform: 'uppercase', letterSpacing: '0.06em' }}>Status</th>
                <th style={{ padding: '10px 16px', fontWeight: 700, fontSize: 11, color: 'var(--text-muted)', textTransform: 'uppercase', letterSpacing: '0.06em' }}>Time</th>
                <th style={{ padding: '10px 16px', fontWeight: 700, fontSize: 11, color: 'var(--text-muted)', textTransform: 'uppercase', letterSpacing: '0.06em' }}>Delivery Notes</th>
              </tr>
            </thead>
            <tbody style={{ fontSize: 12.5 }}>
              {filteredLogs.map((log) => {
                const s = (log.status || '').toLowerCase()
                const isBounced = s === 'bounced'
                const isDelivered = s === 'delivered'
                const isSent = s === 'sent'
                const isFailed = s === 'failed'
                const isSending = ['sending', 'retrying'].includes(s)

                const badgeTone = isBounced || isFailed ? 'coral' : isDelivered ? 'lime' : isSent || isSending ? 'sky' : 'sand'
                const IconComp = isBounced ? XCircle : isDelivered ? CheckCircle2 : isSent ? Send : isFailed ? AlertCircle : isSending ? Loader2 : Clock

                return (
                  <tr key={log.id} style={{ borderBottom: '1px solid var(--card-border)' }}>
                    <td data-label="Recipient" style={{ padding: '11px 16px' }}>
                      <div style={{ fontFamily: 'monospace', fontSize: 12.5, color: 'var(--text-primary)', fontWeight: 600 }}>
                        {log.email}
                      </div>
                    </td>
                    <td data-label="Status" style={{ padding: '11px 16px' }}>
                      <SylvaBadge tone={badgeTone} icon={IconComp}>
                        {log.status || 'Queued'}
                      </SylvaBadge>
                    </td>
                    <td data-label="Time" style={{ padding: '11px 16px', color: 'var(--text-secondary)', fontSize: 12, whiteSpace: 'nowrap' }}>
                      {log.last_sent ? new Date(log.last_sent).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' }) : '—'}
                    </td>
                    <td data-label="Delivery Notes" style={{ padding: '11px 16px', fontSize: 12 }}>
                      {isBounced || log.error ? (
                        <div style={{ display: 'flex', alignItems: 'center', gap: 6, color: 'var(--tone-coral-ink)', fontFamily: 'monospace', fontSize: 11.5 }} title={log.error || 'Undelivered NDR bounce received'}>
                          <AlertCircle size={13} style={{ flexShrink: 0 }} />
                          <span>{log.error || '550 Recipient address rejected (NDR bounce)'}</span>
                          {log.retry_count > 0 && <span style={{ color: 'var(--text-muted)' }}>(Retry {log.retry_count})</span>}
                          {isGoogleTokenError(log.error) && (
                            <a
                              href="/settings?tab=api&reconnect=google"
                              style={{
                                display: 'inline-flex',
                                alignItems: 'center',
                                gap: 4,
                                padding: '2px 10px',
                                borderRadius: 999,
                                fontSize: 11,
                                fontWeight: 700,
                                background: '#f59e0b',
                                color: '#fff',
                                textDecoration: 'none',
                                flexShrink: 0,
                                marginLeft: 4,
                              }}
                              title="Your Google OAuth token was revoked. Click to reconnect."
                            >
                              <ExternalLink size={10} />
                              Reconnect Google
                            </a>
                          )}
                        </div>
                      ) : isDelivered ? (
                        <span style={{ color: 'var(--tone-lime-ink)', fontWeight: 600, display: 'inline-flex', alignItems: 'center', gap: 5 }}>
                          <CheckCircle2 size={13} /> Confirmed delivered to mailbox
                        </span>
                      ) : isSent ? (
                        <span style={{ color: 'var(--tone-sky-ink)', fontWeight: 600, display: 'inline-flex', alignItems: 'center', gap: 5 }}>
                          <Send size={12} /> Dispatched — Settling feedback (1-2m)
                        </span>
                      ) : isSending ? (
                        <span style={{ color: 'var(--tone-sky-ink)', fontWeight: 600, display: 'inline-flex', alignItems: 'center', gap: 5 }}>
                          <Loader2 size={12} className="animate-spin" />
                          {log.sent_via?.startsWith('api_')
                            ? `Dispatching via ${log.sent_via.replace('api_', '').toUpperCase()} API...`
                            : log.sent_via === 'direct_api'
                              ? 'Dispatching via Direct Cloud API...'
                              : 'Transferring to Outlook...'}
                        </span>
                      ) : (
                        <span style={{ color: 'var(--text-muted)' }}>Queued in dispatch pipeline</span>
                      )}
                    </td>
                  </tr>
                )
              })}
            </tbody>
          </table>
        )}
      </div>
    </SylvaCard>
  )
}
