import React from 'react'
import { useQuery } from '@tanstack/react-query'
import { Activity, Monitor, MapPin, Clock, Fingerprint } from 'lucide-react'
import { formatDistanceToNow } from 'date-fns'
import api from '../../../services/api'
import VisitorProfileDrawer from './VisitorProfileDrawer'
import { SkeletonRow } from '../../../components/ui/Skeleton'
import { EmptyState } from '../../../components/ui/EmptyState'

export default function LiveVisitorsTab() {
  const [selectedSession, setSelectedSession] = React.useState(null)
  
  const { data: activeSessions, isLoading } = useQuery({
    queryKey: ['visitor-analytics-live'],
    queryFn: async () => {
      const res = await api.get('/admin/visitor-analytics/live')
      return res.data
    },
    refetchInterval: 300000
  })

  if (isLoading) return <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 300px), 1fr))', gap: 16 }}><div className="sylva-card" style={{ padding: 20 }}><SkeletonRow rows={4} gap={12} height={20} /></div></div>

  return (
    <>
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 300px), 1fr))', gap: 16 }}>
        {activeSessions?.length === 0 && (
          <div style={{ gridColumn: '1 / -1' }}>
            <EmptyState icon={Activity} title="No active visitors" description="There are no active visitors in the last 10 minutes." />
          </div>
        )}
        
        {activeSessions?.map(s => (
          <div
            key={s.session_id}
            className="sylva-card"
            onClick={() => setSelectedSession(s.session_id)}
            style={{
              padding: 20,
              cursor: 'pointer'
            }}
          >
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', marginBottom: 16 }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
                <div style={{
                  width: 40, height: 40, borderRadius: '50%', background: 'var(--brand-bg)', border: '1px solid var(--brand-border)',
                  display: 'flex', alignItems: 'center', justifyContent: 'center', color: 'var(--brand)', fontWeight: 700,
                }}>
                  {s.user_email ? s.user_email[0].toUpperCase() : <Fingerprint size={20} />}
                </div>
                <div>
                  <div style={{ color: 'var(--text)', fontWeight: 700, fontSize: 14 }}>{s.user_email || 'Anonymous Visitor'}</div>
                  <div style={{ color: 'var(--faint)', fontSize: 12 }}>{s.ip_address}</div>
                </div>
              </div>
              <div style={{ display: 'flex', gap: 8 }}>
                <span className={`sylva-badge ${s.status === 'Active' ? 'sylva-badge--lime' : 'sylva-badge--sand'}`}>
                  {s.status}
                </span>
                {s.session_score === 'Power User' && (
                  <span className="sylva-badge sylva-badge--sky">
                    {s.session_score}
                  </span>
                )}
              </div>
            </div>

            <div style={{ display: 'flex', flexDirection: 'column', gap: 8, fontSize: 12, color: 'var(--muted)' }}>
              {s.current_page && (
                <div style={{ display: 'flex', alignItems: 'center', gap: 8, color: 'var(--text)', fontWeight: 600 }}>
                  <Monitor size={14} style={{ color: 'var(--brand)' }} /> {s.current_page}
                </div>
              )}
              <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                <MapPin size={14} style={{ opacity: 0.65 }} /> {s.city}, {s.country}
              </div>
              <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                <Monitor size={14} style={{ opacity: 0.65 }} /> {s.browser} on {s.os}
              </div>
              <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                <Clock size={14} style={{ opacity: 0.65 }} /> Last seen {formatDistanceToNow(new Date(s.last_activity || s.started_at))} ago
              </div>
            </div>
          </div>
        ))}
      </div>
      
      {selectedSession && (
        <VisitorProfileDrawer 
          sessionId={selectedSession} 
          onClose={() => setSelectedSession(null)} 
        />
      )}
    </>
  )
}
