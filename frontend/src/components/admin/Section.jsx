export default function Section({ title, icon: Icon, children, action, style }) {
  return (
    <div className="sylva-card" style={{ padding: 0, overflow: 'hidden', marginBottom: 20, ...style }}>
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 12, flexWrap: 'wrap', padding: '14px 20px', borderBottom: '1px solid var(--line)', background: 'var(--well)' }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
          {Icon && (
            typeof Icon === 'function'
              ? <Icon size={17} style={{ color: 'var(--brand)', flexShrink: 0 }} />
              : <span style={{ color: 'var(--brand)', display: 'inline-flex', alignItems: 'center' }}>{Icon}</span>
          )}
          <span style={{ fontSize: 13.5, fontWeight: 650, color: 'var(--text)', letterSpacing: '-0.01em' }}>{title}</span>
        </div>
        {action}
      </div>
      <div style={{ padding: 20 }}>{children}</div>
    </div>
  )
}
