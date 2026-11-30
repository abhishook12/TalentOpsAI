import React from 'react'
import { useQuery } from '@tanstack/react-query'
import { AlertCircle, Monitor, Smartphone } from 'lucide-react'
import api from '../../../services/api'
import { SkeletonRow } from '../../../components/ui/Skeleton'
import { EmptyState } from '../../../components/ui/EmptyState'

export default function DevicesTab() {
  const { data, isLoading, isError } = useQuery({
    queryKey: ['visitor-analytics-devices'],
    queryFn: async () => {
      const res = await api.get('/admin/visitor-analytics/sessions')
      return res.data
    },
    refetchInterval: 300000
  })

  if (isLoading) return <div className="sylva-card" style={{ padding: 24 }}><SkeletonRow rows={6} gap={16} height={30} /></div>
  if (isError) return <EmptyState icon={AlertCircle} title="Failed to load devices data" />

  const sessions = data?.items || []
  if (sessions.length === 0) return <EmptyState icon={Monitor} title="No device data" description="No visitor data is available yet." />

  const browsers = {}
  const os = {}
  sessions.forEach(s => {
    const b = s.browser || 'Unknown'
    const o = s.os || 'Unknown'
    browsers[b] = (browsers[b] || 0) + 1
    os[o] = (os[o] || 0) + 1
  })

  const sortedBrowsers = Object.entries(browsers).sort((a, b) => b[1] - a[1])
  const sortedOS = Object.entries(os).sort((a, b) => b[1] - a[1])

  return (
    <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 300px), 1fr))', gap: 16 }}>
      <div className="sylva-card" style={{ padding: 24 }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 12, marginBottom: 24 }}>
          <div style={{ background: 'var(--brand-bg)', border: '1px solid var(--brand-border)', color: 'var(--brand)', padding: 8, borderRadius: 10 }}>
            <Monitor size={20} />
          </div>
          <h2 style={{ margin: 0, fontSize: 18, fontWeight: 700, color: 'var(--text)' }}>Top Browsers</h2>
        </div>
        <div style={{ display: 'grid', gap: 16 }}>
          {sortedBrowsers.map(([browser, count]) => (
            <div key={browser} style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', paddingBottom: 16, borderBottom: '1px solid var(--line)' }}>
              <span style={{ fontSize: 14, fontWeight: 600, color: 'var(--text)' }}>{browser}</span>
              <div style={{ fontSize: 14, fontWeight: 700, color: 'var(--muted)' }}>{count}</div>
            </div>
          ))}
        </div>
      </div>

      <div className="sylva-card" style={{ padding: 24 }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 12, marginBottom: 24 }}>
          <div style={{ background: 'var(--well)', border: '1px solid var(--line)', color: 'var(--sky)', padding: 8, borderRadius: 10 }}>
            <Smartphone size={20} />
          </div>
          <h2 style={{ margin: 0, fontSize: 18, fontWeight: 700, color: 'var(--text)' }}>Operating Systems</h2>
        </div>
        <div style={{ display: 'grid', gap: 16 }}>
          {sortedOS.map(([sys, count]) => (
            <div key={sys} style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', paddingBottom: 16, borderBottom: '1px solid var(--line)' }}>
              <span style={{ fontSize: 14, fontWeight: 600, color: 'var(--text)' }}>{sys}</span>
              <div style={{ fontSize: 14, fontWeight: 700, color: 'var(--muted)' }}>{count}</div>
            </div>
          ))}
        </div>
      </div>
    </div>
  )
}
