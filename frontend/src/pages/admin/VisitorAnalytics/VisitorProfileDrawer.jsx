import React from 'react'
import { useQuery } from '@tanstack/react-query'
import { format } from 'date-fns'
import { X, User, MapPin, Monitor, Clock, FileText, Activity } from 'lucide-react'
import api from '../../../services/api'

export default function VisitorProfileDrawer({ sessionId, onClose }) {
  const { data, isLoading } = useQuery({
    queryKey: ['visitor-analytics-session', sessionId],
    queryFn: async () => {
      const res = await api.get(`/admin/visitor-analytics/sessions/${sessionId}`)
      return res.data
    }
  })

  return (
    <div style={{
      position: 'fixed',
      top: 0, right: 0, bottom: 0,
      width: 'min(480px, 100vw)',
      background: 'var(--float)',
      backdropFilter: 'blur(18px)',
      borderLeft: '1px solid var(--line)',
      zIndex: 100,
      boxShadow: 'var(--shadow-lg)',
      display: 'flex',
      flexDirection: 'column'
    }}>
      <div style={{
        padding: '20px 24px',
        borderBottom: '1px solid var(--line)',
        display: 'flex',
        justifyContent: 'space-between',
        alignItems: 'center'
      }}>
        <h2 style={{ margin: 0, fontSize: 18, fontWeight: 700, color: 'var(--text)' }}>Session Details</h2>
        <button
          type="button"
          onClick={onClose}
          className="sylva-circle-btn"
          aria-label="Close session drawer"
        >
          <X size={16} />
        </button>
      </div>

      <div style={{ flex: 1, overflowY: 'auto', padding: 24 }}>
        {isLoading ? (
          <div style={{ color: 'var(--muted)' }}>Loading timeline...</div>
        ) : !data || data.error ? (
          <div style={{ color: 'var(--bad)' }}>{data?.error || 'Failed to load'}</div>
        ) : (
          <>
            <div style={{
              background: 'var(--well)',
              border: '1px solid var(--line)',
              borderRadius: 12,
              padding: 16,
              marginBottom: 28,
              display: 'flex',
              flexDirection: 'column',
              gap: 12,
              fontSize: 13
            }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: 12, color: 'var(--text)' }}>
                <User size={16} style={{ color: 'var(--brand)' }}/>
                {data.profile.user_email || 'Anonymous'}
              </div>
              <div style={{ display: 'flex', alignItems: 'center', gap: 12, color: 'var(--muted)' }}>
                <MapPin size={16} style={{ color: 'var(--sky)' }}/>
                {data.profile.location} ({data.profile.ip_address})
              </div>
              <div style={{ display: 'flex', alignItems: 'center', gap: 12, color: 'var(--muted)' }}>
                <Monitor size={16} style={{ color: 'var(--brand)' }}/>
                {data.profile.system}
              </div>
              <div style={{ display: 'flex', alignItems: 'center', gap: 12, color: 'var(--muted)' }}>
                <Clock size={16} style={{ color: 'var(--violet)' }}/>
                Started {format(new Date(data.profile.started_at), 'MMM d, h:mm:ss a')}
              </div>
            </div>

            <h3 style={{ fontSize: 13, fontWeight: 700, color: 'var(--text)', marginBottom: 16, textTransform: 'uppercase', letterSpacing: '0.06em' }}>Timeline</h3>
            
            <div style={{ position: 'relative', paddingLeft: 16, borderLeft: '2px solid var(--line)', marginLeft: 8 }}>
              {data.timeline.length === 0 && <div style={{ color: 'var(--muted)' }}>No events recorded.</div>}
              {data.timeline.map((event, idx) => (
                <div key={idx} style={{ position: 'relative', marginBottom: 22 }}>
                  <div style={{
                    position: 'absolute',
                    left: -25,
                    top: 2,
                    width: 16,
                    height: 16,
                    borderRadius: '50%',
                    background: 'var(--float)',
                    border: `2px solid ${event.type === 'page_view' ? 'var(--sky)' : 'var(--brand)'}`,
                    display: 'flex', alignItems: 'center', justifyContent: 'center'
                  }}>
                  </div>
                  
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'baseline', marginBottom: 4 }}>
                    <div style={{ fontWeight: 600, color: event.type === 'page_view' ? 'var(--sky)' : 'var(--brand)', fontSize: 13, display: 'flex', alignItems: 'center', gap: 6 }}>
                      {event.type === 'page_view' ? <FileText size={14}/> : <Activity size={14}/>}
                      {event.type === 'page_view' ? 'Page View' : 'Action'}
                    </div>
                    <div style={{ fontSize: 11, color: 'var(--faint)' }}>
                      {format(new Date(event.timestamp), 'h:mm:ss a')}
                    </div>
                  </div>
                  
                  <div style={{ color: 'var(--text)', fontSize: 13, background: 'var(--well)', border: '1px solid var(--line)', padding: '8px 12px', borderRadius: 10 }}>
                    {event.type === 'page_view' ? (
                      <>{event.page} <span style={{ color: 'var(--faint)' }}>({event.path})</span></>
                    ) : (
                      <>
                        <div style={{ fontWeight: 600 }}>{event.action_type}</div>
                        {event.details && <div style={{ color: 'var(--muted)', marginTop: 4, fontFamily: 'var(--mono)', fontSize: 11 }}>{event.details}</div>}
                      </>
                    )}
                  </div>
                </div>
              ))}
            </div>
          </>
        )}
      </div>
    </div>
  )
}
