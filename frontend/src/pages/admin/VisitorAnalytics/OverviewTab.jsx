import React from 'react'
import { useQuery } from '@tanstack/react-query'
import { AlertCircle, Users, Activity, Clock, MousePointerClick } from 'lucide-react'
import api from '../../../services/api'
import { Skeleton } from '../../../components/ui/Skeleton'
import { EmptyState } from '../../../components/ui/EmptyState'

export default function OverviewTab() {
  const { data: stats, isLoading, isError } = useQuery({
    queryKey: ['visitor-analytics-overview'],
    queryFn: async () => {
      const res = await api.get('/admin/visitor-analytics/overview')
      return res.data
    },
    refetchInterval: 300000,
    retry: 2
  })

  if (isError) return <EmptyState icon={AlertCircle} title="Failed to load analytics data" description="The backend may still be deploying. Try refreshing in a minute." />

  const formatSecs = (s) => {
    if (!s) return '0s'
    const m = Math.floor(s / 60)
    return m > 0 ? `${m}m ${s % 60}s` : `${s}s`
  }

  const kpis = [
    { label: 'Visitors Today', value: stats?.visitors_today, icon: Users, color: 'var(--text)' },
    { label: 'Active Now', value: stats?.active_now, icon: Activity, color: 'var(--brand)' },
    { label: 'Unique Users', value: stats?.unique_users, icon: Users, color: 'var(--brand)' },
    { label: 'Returning Users', value: stats?.returning_users, icon: MousePointerClick, color: 'var(--sky)' },
    { label: 'Avg Session', value: stats ? formatSecs(stats.avg_session_duration_sec) : null, icon: Clock, color: 'var(--muted)' },
    { label: 'Bounce Rate', value: stats ? `${stats.bounce_rate}%` : null, icon: MousePointerClick, color: 'var(--bad)' },
    { label: 'Avg Pages / Session', value: stats?.avg_pages_per_session, icon: MousePointerClick, color: 'var(--muted)' },
    { label: 'Total Sessions (30d)', value: stats?.total_sessions, icon: Activity, color: 'var(--faint)' }
  ]

  return (
    <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 240px), 1fr))', gap: 16 }}>
      {kpis.map((kpi, idx) => {
        const Icon = kpi.icon
        return (
          <div key={idx} className="sylva-card" style={{
            padding: 20,
            display: 'flex',
            flexDirection: 'column',
            gap: 12,
          }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
              <div style={{
                background: `color-mix(in srgb, ${kpi.color} 14%, transparent)`,
                color: kpi.color,
                padding: 8,
                borderRadius: 10,
              }}>
                <Icon size={18} />
              </div>
              <span style={{ color: 'var(--faint)', fontSize: 13, fontWeight: 600 }}>{kpi.label}</span>
            </div>
            <div style={{ fontSize: 32, fontWeight: 750, color: 'var(--text)', letterSpacing: '-0.02em' }}>
              {isLoading || !stats ? <Skeleton width="50%" height={32} /> : kpi.value}
            </div>
          </div>
        )
      })}
    </div>
  )
}
