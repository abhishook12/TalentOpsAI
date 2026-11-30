import { ChevronDown, ChevronUp, Globe } from 'lucide-react'

export default function SessionRow({ session, isOpen, onToggle }) {
  const mins = Math.floor(session.total_seconds / 60)
  const secs = session.total_seconds % 60
  const duration = session.total_seconds > 0
    ? (mins > 0 ? `${mins}m ${secs}s` : `${secs}s`)
    : `${session.page_count} pages`

  return (
    <div style={{ flexShrink: 0, background: 'var(--glass)', border: `1px solid ${isOpen ? 'var(--line-2)' : 'var(--line)'}`, borderRadius: 12, overflow: 'hidden' }}>
      <div
        onClick={onToggle}
        style={{ padding: '10px 12px', display: 'flex', alignItems: 'center', gap: 10, cursor: 'pointer' }}
      >
        <div style={{ width: 28, height: 28, borderRadius: 8, background: 'var(--well)', border: '1px solid var(--line)', display: 'flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0, color: 'var(--brand)' }}>
          <Globe size={14} />
        </div>
        <div style={{ flex: 1, minWidth: 0 }}>
          <div style={{ fontSize: 12, fontWeight: 600, color: session.user_email === 'Anonymous' ? 'var(--muted)' : 'var(--text)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
            {session.user_email}
          </div>
          <div style={{ fontSize: 10.5, color: 'var(--faint)', marginTop: 2 }}>
            {String(session.session_start).slice(0, 16).replace('T', ' ')} · {session.browser}
          </div>
        </div>
        <div style={{ textAlign: 'right', flexShrink: 0 }}>
          <div style={{ fontSize: 12, fontWeight: 600, color: 'var(--text)', fontFamily: 'var(--mono)' }}>{duration}</div>
          <div style={{ fontSize: 10, color: 'var(--faint)' }}>{session.page_count} pg</div>
        </div>
        {isOpen ? <ChevronUp size={14} style={{ color: 'var(--faint)' }} /> : <ChevronDown size={14} style={{ color: 'var(--faint)' }} />}
      </div>
      {isOpen && (
        <div style={{ borderTop: '1px solid var(--line)', padding: '10px 12px', display: 'flex', flexDirection: 'column', gap: 5, background: 'var(--well)' }}>
          <div style={{ fontSize: 10.5, color: 'var(--faint)', fontFamily: 'var(--mono)' }}>{session.ip_address}</div>
          {session.pages.map((p, pi) => (
            <div key={pi} style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: 11.5, color: 'var(--muted)' }}>
              <span style={{ color: 'var(--faint)', minWidth: 16 }}>{pi + 1}.</span>
              <span style={{ flex: 1 }}>{p}</span>
              <span style={{ color: 'var(--faint)', fontFamily: 'var(--mono)' }}>{String(session.timestamps[pi] || '').slice(11, 19)}</span>
            </div>
          ))}
        </div>
      )}
    </div>
  )
}
