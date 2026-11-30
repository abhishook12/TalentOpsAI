export default function Badge({ children, color = 'var(--text)' }) {
  return (
    <span
      style={{
        background: `color-mix(in srgb, ${color} 13%, transparent)`,
        border: `1px solid color-mix(in srgb, ${color} 26%, transparent)`,
        color,
        fontSize: 10.5,
        fontWeight: 650,
        padding: '2px 8px',
        borderRadius: 99,
        display: 'inline-flex',
        alignItems: 'center',
        gap: 4,
      }}
    >
      {children}
    </span>
  )
}
