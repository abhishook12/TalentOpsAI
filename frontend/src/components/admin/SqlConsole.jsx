import { useState } from 'react'
import { Code2, Loader2, Play } from 'lucide-react'
import api from '../../services/api'
import Section from './Section'
import Badge from './Badge'

export default function SqlConsole() {
  const [sql, setSql] = useState('SELECT name, email, location FROM recruiters LIMIT 10')
  const [result, setResult] = useState(null)
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState(null)

  const run = async () => {
    setLoading(true); setError(null); setResult(null)
    try {
      const res = await api.post('/admin/sql', { sql })
      setResult(res.data)
    } catch (e) {
      setError(e.response?.data?.detail || 'Query failed.')
    }
    setLoading(false)
  }

  const PRESET_QUERIES = [
    { label: 'Recruiters by state', sql: "SELECT TRIM(SPLIT_PART(location,',',-1)) AS state, COUNT(*) AS n FROM recruiters WHERE location IS NOT NULL GROUP BY state ORDER BY n DESC LIMIT 20" },
    { label: 'Top companies', sql: "SELECT c.company_name, COUNT(r.recruiter_id) AS recruiters FROM companies c LEFT JOIN recruiters r ON r.company_id=c.company_id GROUP BY c.company_name ORDER BY recruiters DESC LIMIT 20" },
    { label: 'Missing emails', sql: "SELECT name, phone, location FROM recruiters WHERE email IS NULL OR email='' ORDER BY created_at DESC LIMIT 50" },
    { label: 'Recent additions', sql: "SELECT name, email, location, created_at FROM recruiters ORDER BY created_at DESC LIMIT 25" },
    { label: 'Duplicate emails', sql: "SELECT LOWER(TRIM(email)) AS email, COUNT(*) AS n FROM recruiters WHERE email IS NOT NULL GROUP BY LOWER(TRIM(email)) HAVING COUNT(*)>1 ORDER BY n DESC LIMIT 30" },
  ]

  const fmt = (n) => n?.toLocaleString?.() ?? '—';

  return (
    <Section title="SQL Read Console" icon={Code2} action={
      <div style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
        <Badge color="var(--brand)">READ-ONLY</Badge>
        <Badge color="var(--muted)">SELECT only</Badge>
      </div>
    }>
      {/* Presets */}
      <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', marginBottom: 12 }}>
        {PRESET_QUERIES.map(q => (
          <button
            key={q.label}
            type="button"
            onClick={() => setSql(q.sql)}
            className="sylva-btn sylva-btn--sm sylva-btn--glass"
          >
            {q.label}
          </button>
        ))}
      </div>

      {/* Editor */}
      <textarea
        value={sql}
        onChange={e => setSql(e.target.value)}
        rows={5}
        style={{
          width: '100%', fontFamily: 'var(--mono)', fontSize: 12.5,
          background: 'var(--well)', border: '1px solid var(--line)', color: 'var(--text)',
          borderRadius: 12, padding: 16, resize: 'vertical', outline: 'none',
          lineHeight: 1.7,
        }}
      />

      <div style={{ display: 'flex', gap: 10, marginTop: 10, alignItems: 'center' }}>
        <button
          type="button"
          onClick={run}
          disabled={loading}
          className="sylva-btn sylva-btn--primary"
        >
          {loading ? <Loader2 size={15} className="animate-spin" /> : <Play size={14} />}
          {loading ? 'Running...' : 'Run Query'}
        </button>
        {result && <span style={{ fontSize: 12, color: 'var(--muted)' }}>{result.total} row{result.total !== 1 ? 's' : ''} in {result.query_ms}ms</span>}
      </div>

      {error && (
        <div style={{ marginTop: 12, background: 'color-mix(in srgb, var(--bad) 12%, transparent)', border: '1px solid color-mix(in srgb, var(--bad) 28%, transparent)', color: 'var(--bad)', padding: '10px 14px', borderRadius: 10, fontSize: 12, fontFamily: 'var(--mono)' }}>
          {error}
        </div>
      )}

      {result && result.rows.length > 0 && (
        <div style={{ marginTop: 14, overflowX: 'auto' }}>
          <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 12, fontFamily: 'var(--mono)' }}>
            <thead>
              <tr style={{ background: 'var(--well)' }}>
                {result.columns.map(c => (
                  <th key={c} style={{ padding: '8px 14px', textAlign: 'left', color: 'var(--text)', fontSize: 10.5, letterSpacing: '0.06em', textTransform: 'uppercase', borderBottom: '1px solid var(--line)', whiteSpace: 'nowrap' }}>{c}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {result.rows.map((row, i) => (
                <tr key={i} style={{ borderBottom: '1px solid var(--line)' }}
                  onMouseEnter={e => { e.currentTarget.style.background = 'var(--hover-bg)' }}
                  onMouseLeave={e => { e.currentTarget.style.background = 'transparent' }}
                >
                  {result.columns.map(c => (
                    <td key={c} style={{ padding: '7px 14px', color: 'var(--muted)', maxWidth: 280, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                      {String(row[c] ?? '—')}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
          {result.total > 200 && <div style={{ fontSize: 11, color: 'var(--faint)', marginTop: 8 }}>Showing first 200 of {fmt(result.total)} rows</div>}
        </div>
      )}
    </Section>
  )
}
