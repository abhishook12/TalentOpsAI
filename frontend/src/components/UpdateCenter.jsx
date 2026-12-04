import React, { useState, useEffect, useMemo, useCallback } from 'react'
import { Check, AlertTriangle, AlertCircle, Info } from 'lucide-react'
import api from '../services/api'
import { SylvaDrawer, SylvaBadge } from './sylva'

export default function UpdateCenter() {
  const [open, setOpen] = useState(false)
  const [status, setStatus] = useState(null)
  const [changelog, setChangelog] = useState([])
  const [loaded, setLoaded] = useState(false)
  const [lastSyncedAt, setLastSyncedAt] = useState(null)

  const fallbackStatus = useMemo(
    () => ({
      version: 'v4.0-local',
      date: new Date().toISOString(),
      status: 'Local Preview',
      features: [
        { id: 1, name: 'Duplicate review preview available', status: 'Verified' },
        { id: 2, name: 'One person, one entry rule shown', status: 'Verified' },
        { id: 3, name: 'Canonical copy kept for duplicates', status: 'Verified' },
        { id: 4, name: 'Backend fallback still visible on localhost', status: 'Pending Verification' },
      ],
    }),
    []
  )

  const fetchStatus = useCallback(async () => {
    try {
      const res = await api.get('/updates/status')
      setStatus(res.data)
      setLastSyncedAt(new Date().toISOString())
      setLoaded(true)
    } catch (e) {
      if (import.meta.env.DEV) {
        console.error('Failed to fetch update status', e)
      }
    }
  }, [])

  const fetchChangelog = useCallback(async () => {
    try {
      const res = await api.get('/updates/changelog')
      setChangelog(res.data)
      setLastSyncedAt(new Date().toISOString())
      setLoaded(true)
    } catch (e) {
      if (import.meta.env.DEV) {
        console.error('Failed to fetch changelog', e)
      }
    }
  }, [])

  useEffect(() => {
    if (!open) return undefined

    if (!loaded) {
      fetchStatus()
      fetchChangelog()
    }

    const intv = setInterval(fetchStatus, 300000)
    const changelogIntv = setInterval(fetchChangelog, 600000)
    return () => {
      clearInterval(intv)
      clearInterval(changelogIntv)
    }
  }, [open, loaded, fetchStatus, fetchChangelog])

  useEffect(() => {
    const handleToggle = () => setOpen((o) => !o)
    window.addEventListener('toggle-update-center', handleToggle)
    return () => window.removeEventListener('toggle-update-center', handleToggle)
  }, [])

  const activeStatus = status || fallbackStatus

  const latestUpdate = useMemo(() => {
    if (!activeStatus) return null
    const entry = changelog?.[0]
    if (entry) return entry
    return {
      version: activeStatus.version,
      title: 'Platform Status',
      date: activeStatus.date,
      status: activeStatus.status,
      features: activeStatus.features || [],
    }
  }, [activeStatus, changelog])

  const updateTime = lastSyncedAt
    ? new Date(lastSyncedAt).toLocaleString([], { dateStyle: 'medium', timeStyle: 'short' })
    : latestUpdate?.date
      ? new Date(latestUpdate.date).toLocaleString([], { dateStyle: 'medium', timeStyle: 'short' })
      : 'Never'

  const compactSummary = latestUpdate?.features?.length
    ? `${latestUpdate.features.slice(0, 2).map((f) => f.name).join(' • ')}${latestUpdate.features.length > 2 ? ` +${latestUpdate.features.length - 2} more` : ''}`
    : 'No detailed updates available yet'

  const briefHeadline = latestUpdate?.title || 'Local duplicate review preview'

  const simpleStatus = String(activeStatus.status || '').toLowerCase().includes('verified')
    ? 'Ready'
    : String(activeStatus.status || '').toLowerCase().includes('pending')
      ? 'Waiting'
      : String(activeStatus.status || '').toLowerCase().includes('failed')
        ? 'Needs attention'
        : 'Updated'

  const currentLocalChanges = [
    'Sidebar now shows the latest update badge.',
    'A review panel is now available from Admin Ops.',
    'Phone numbers are normalized safely before save.',
    'Update and review screens now open from clear buttons.',
  ]

  const localRefreshLabel = lastSyncedAt
    ? new Date(lastSyncedAt).toLocaleString([], { dateStyle: 'medium', timeStyle: 'short' })
    : 'Not refreshed yet'

  let tone = 'sky'
  if (activeStatus.status === 'Verified & Operational' || activeStatus.status === 'Verified') {
    tone = 'lime'
  } else if (activeStatus.status === 'Pending Verification') {
    tone = 'sand'
  } else if (activeStatus.status === 'Failed Verification') {
    tone = 'coral'
  }

  return (
    <SylvaDrawer
      isOpen={open}
      onClose={() => setOpen(false)}
      title="Updates"
      subtitle="Simple summary of what changed"
    >
      <div style={{ display: 'flex', flexDirection: 'column', gap: 18 }}>
        <div style={{ background: 'var(--bg-elevated)', border: '1px solid var(--card-border)', borderRadius: 'var(--radius-sm)', padding: 16 }}>
          <div style={{ fontSize: 11, fontWeight: 700, color: 'var(--text-muted)', textTransform: 'uppercase', letterSpacing: '0.07em', marginBottom: 8 }}>
            Current local changes
          </div>
          <div style={{ fontSize: 14, fontWeight: 700, color: 'var(--text-primary)', marginBottom: 6 }}>
            What is new right now
          </div>
          <div style={{ fontSize: 12, color: 'var(--text-muted)', marginBottom: 10 }}>
            Last refreshed: {localRefreshLabel}
          </div>
          <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
            {currentLocalChanges.map((item) => (
              <div key={item} style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: 13, color: 'var(--text-secondary)' }}>
                <Check size={14} style={{ color: 'var(--tone-lime-ink)', flexShrink: 0 }} />
                <span>{item}</span>
              </div>
            ))}
          </div>
        </div>

        <div style={{ background: 'var(--bg-elevated)', border: '1px solid var(--card-border)', borderRadius: 'var(--radius-sm)', padding: 16 }}>
          <div style={{ fontSize: 11, fontWeight: 700, color: 'var(--text-muted)', textTransform: 'uppercase', letterSpacing: '0.07em', marginBottom: 8 }}>
            Duplicate review preview
          </div>
          <div style={{ fontSize: 14, fontWeight: 700, color: 'var(--text-primary)', marginBottom: 6 }}>
            One person, one entry
          </div>
          <div style={{ fontSize: 13, color: 'var(--text-secondary)', lineHeight: 1.55 }}>
            Exact email and phone matches are merged into one canonical entry, while weaker matches stay flagged for review.
          </div>
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10, marginTop: 12 }}>
            <div style={{ padding: 12, borderRadius: 'var(--radius-xs)', background: 'var(--tone-lime-bg)', border: '1px solid color-mix(in srgb, var(--accent) 35%, transparent)' }}>
              <div style={{ fontSize: 10.5, color: 'var(--text-muted)', textTransform: 'uppercase', fontWeight: 700 }}>Auto-merge</div>
              <div style={{ fontSize: 19, fontWeight: 700, color: 'var(--tone-lime-ink)', marginTop: 3 }}>Exact</div>
              <div style={{ fontSize: 11.5, color: 'var(--text-secondary)', marginTop: 3 }}>Same email or same phone</div>
            </div>
            <div style={{ padding: 12, borderRadius: 'var(--radius-xs)', background: 'var(--tone-sand-bg)', border: '1px solid color-mix(in srgb, var(--sand) 35%, transparent)' }}>
              <div style={{ fontSize: 10.5, color: 'var(--text-muted)', textTransform: 'uppercase', fontWeight: 700 }}>Review</div>
              <div style={{ fontSize: 19, fontWeight: 700, color: 'var(--tone-sand-ink)', marginTop: 3 }}>Safe</div>
              <div style={{ fontSize: 11.5, color: 'var(--text-secondary)', marginTop: 3 }}>Same name + company, inspect first</div>
            </div>
          </div>
        </div>

        <div style={{ background: 'var(--bg-elevated)', border: '1px solid var(--card-border)', borderRadius: 'var(--radius-sm)', padding: 16 }}>
          <div style={{ fontSize: 11, fontWeight: 700, color: 'var(--text-muted)', textTransform: 'uppercase', letterSpacing: '0.07em', marginBottom: 8 }}>
            What changed
          </div>
          <div style={{ fontSize: 17, fontWeight: 700, color: 'var(--text-primary)', lineHeight: 1.3 }}>{briefHeadline}</div>
          <div style={{ marginTop: 6, fontSize: 13, color: 'var(--text-secondary)', lineHeight: 1.5 }}>{compactSummary}</div>
          <div style={{ marginTop: 12, display: 'flex', gap: 8, flexWrap: 'wrap' }}>
            <SylvaBadge tone="sky">{activeStatus.version}</SylvaBadge>
            <SylvaBadge tone="neutral">{updateTime}</SylvaBadge>
            <SylvaBadge tone={tone} dot>{simpleStatus}</SylvaBadge>
          </div>
        </div>

        <div>
          <h3 style={{ margin: '0 0 12px', fontSize: 14, fontWeight: 700, color: 'var(--text-primary)' }}>
            What changed in each update
          </h3>
          <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
            {changelog.length === 0 && (
              <div style={{ color: 'var(--text-muted)', fontSize: 13, fontStyle: 'italic' }}>No updates recorded yet.</div>
            )}
            {changelog.map((update) => {
              const upTone = update.status.includes('Verified')
                ? 'lime'
                : update.status.includes('Failed')
                  ? 'coral'
                  : 'sand'
              return (
                <div key={update.id} style={{ borderLeft: '2px solid var(--card-border)', paddingLeft: 14, position: 'relative' }}>
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: 8 }}>
                    <div>
                      <div style={{ fontSize: 13.5, fontWeight: 700, color: 'var(--text-primary)' }}>
                        {update.title}
                        <span style={{ color: 'var(--text-muted)', fontWeight: 500, fontSize: 12, marginLeft: 8 }}>{update.version}</span>
                      </div>
                      <div style={{ fontSize: 11.5, color: 'var(--text-muted)', marginTop: 2 }}>
                        {new Date(update.date).toLocaleDateString()} · By {update.developer}
                      </div>
                    </div>
                    <SylvaBadge tone={upTone}>{update.status.toUpperCase()}</SylvaBadge>
                  </div>

                  {update.features && update.features.length > 0 && (
                    <div style={{ marginTop: 10, display: 'flex', flexDirection: 'column', gap: 6 }}>
                      {update.features.map((f) => (
                        <div key={f.id} style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: 12.5, color: 'var(--text-secondary)' }}>
                          {f.status.includes('Verified') ? (
                            <Check size={13} style={{ color: 'var(--tone-lime-ink)', flexShrink: 0 }} />
                          ) : f.status.includes('Failed') ? (
                            <AlertTriangle size={13} style={{ color: 'var(--tone-coral-ink)', flexShrink: 0 }} />
                          ) : (
                            <AlertCircle size={13} style={{ color: 'var(--tone-sand-ink)', flexShrink: 0 }} />
                          )}
                          <span>{f.name}</span>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              )
            })}
          </div>
        </div>

        <div style={{ background: 'var(--bg-elevated)', border: '1px solid var(--card-border)', borderRadius: 'var(--radius-sm)', padding: 16 }}>
          <div style={{ fontSize: 11, fontWeight: 700, color: 'var(--text-muted)', textTransform: 'uppercase', letterSpacing: '0.07em', marginBottom: 8, display: 'inline-flex', alignItems: 'center', gap: 5 }}>
            <Info size={12} /> Quick take
          </div>
          <div style={{ fontSize: 14, fontWeight: 700, color: 'var(--text-primary)', marginBottom: 8 }}>
            Here&apos;s the short version
          </div>
          <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
            {(latestUpdate?.features?.length
              ? latestUpdate.features.slice(0, 4).map((f) =>
                  String(f?.name || '')
                    .replace(/\bindexing\b/gi, 'search speed')
                    .replace(/\boptimization\b/gi, 'speed')
                    .replace(/\bpagination\b/gi, 'loading')
                )
              : ['Local duplicate review preview is available.']
            ).map((item, index) => (
              <div key={`${index}-${item}`} style={{ display: 'flex', alignItems: 'center', gap: 8, color: 'var(--text-secondary)', fontSize: 12.5 }}>
                <Check size={13} style={{ color: 'var(--tone-lime-ink)', flexShrink: 0 }} />
                <span>{item || 'A small change was made.'}</span>
              </div>
            ))}
          </div>
        </div>
      </div>
    </SylvaDrawer>
  )
}
