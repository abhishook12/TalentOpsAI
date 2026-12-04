import React from 'react'
import { Inbox } from 'lucide-react'

export function EmptyState({ icon: CustomIcon, title = 'No data available', description, action }) {
  const IconComp = typeof CustomIcon === 'function' ? CustomIcon : Inbox
  return (
    <div
      style={{
        display: 'flex',
        flexDirection: 'column',
        alignItems: 'center',
        justifyContent: 'center',
        padding: '44px 24px',
        textAlign: 'center',
        background: 'var(--glass)',
        border: '1px dashed var(--line-2)',
        borderRadius: 'var(--r-card)',
        color: 'var(--muted)'
      }}
    >
      <div
        style={{
          width: 48,
          height: 48,
          borderRadius: 16,
          background: 'var(--well)',
          border: '1px solid var(--line)',
          display: 'grid',
          placeItems: 'center',
          marginBottom: 14,
          color: 'var(--brand)',
        }}
      >
        <IconComp size={22} strokeWidth={1.9} />
      </div>
      <h3 style={{ margin: '0 0 6px', fontSize: 16, fontWeight: 650, color: 'var(--text)' }}>{title}</h3>
      {description && (
        <p style={{ margin: '0 0 18px', fontSize: 13.5, maxWidth: 380, lineHeight: 1.5, color: 'var(--faint)' }}>
          {description}
        </p>
      )}
      {action && <div>{action}</div>}
    </div>
  )
}
