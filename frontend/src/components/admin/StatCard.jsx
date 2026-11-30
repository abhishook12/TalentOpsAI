export default function StatCard({ icon: Icon, label, value, sub, color = 'var(--brand)', glow }) {
  return (
    <div
      className="sylva-card"
      style={{
        borderColor: glow ? `color-mix(in srgb, ${color} 45%, var(--line))` : 'var(--line)',
        padding: '18px 20px',
        display: 'flex',
        flexDirection: 'column',
        gap: 8,
        transition: 'all 0.2s',
      }}
    >
      <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
        <div
          style={{
            width: 34,
            height: 34,
            borderRadius: 10,
            background: `color-mix(in srgb, ${color} 14%, transparent)`,
            border: `1px solid color-mix(in srgb, ${color} 26%, transparent)`,
            color,
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            flexShrink: 0,
          }}
        >
          {Icon && (typeof Icon === 'function' ? <Icon size={17} /> : Icon)}
        </div>
        <span style={{ fontSize: 11, color: 'var(--faint)', textTransform: 'uppercase', letterSpacing: '0.07em', fontWeight: 650 }}>
          {label}
        </span>
      </div>
      <div style={{ fontSize: 26, fontWeight: 750, color: 'var(--text)', fontVariantNumeric: 'tabular-nums' }}>{value}</div>
      {sub && <div style={{ fontSize: 11.5, color: 'var(--muted)' }}>{sub}</div>}
    </div>
  )
}
