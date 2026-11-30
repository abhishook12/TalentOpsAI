import { useState, useEffect, useCallback } from 'react'
import { Check, Copy, Puzzle, Radio, Rocket, X, Zap } from 'lucide-react'
import api from '../../services/api'

export default function ExtensionReport() {
  const [days, setDays] = useState(7)
  const [report, setReport] = useState(null)
  const [codes, setCodes] = useState([])
  const [loading, setLoading] = useState(true)
  const [codeLoading, setCodeLoading] = useState(false)
  const [newCodeLabel, setNewCodeLabel] = useState('')
  const [tab, setTab] = useState('overview') // overview | devices | codes
  const [showInstallModal, setShowInstallModal] = useState(false)
  const [copiedCode, setCopiedCode] = useState(false)

  const fetchReport = useCallback(async () => {
    setLoading(true)
    try {
      const res = await api.get(`/recruiters/extension/report?days=${days}`)
      setReport(res.data)
    } catch (e) {
      console.error('Report fetch error:', e)
    } finally {
      setLoading(false)
    }
  }, [days])

  const fetchCodes = useCallback(async () => {
    try {
      const res = await api.get('/recruiters/extension/codes')
      setCodes(res.data || [])
    } catch (e) {
      console.error('Codes fetch error:', e)
    }
  }, [])

  useEffect(() => { fetchReport() }, [fetchReport])
  useEffect(() => { fetchCodes() }, [fetchCodes])

  const createCode = async () => {
    setCodeLoading(true)
    try {
      await api.post('/recruiters/extension/codes', {
        label: newCodeLabel || `Code ${new Date().toLocaleDateString()}`,
        max_uses: -1,
      })
      setNewCodeLabel('')
      await fetchCodes()
    } catch (e) {
      console.error(e)
    } finally {
      setCodeLoading(false)
    }
  }

  const revokeCode = async (id) => {
    try {
      await api.delete(`/recruiters/extension/codes/${id}`)
      await fetchCodes()
    } catch (e) {
      console.error(e)
    }
  }

  const handleDownloadAndInstall = () => {
    // Trigger download
    const downloadUrl = 'https://talentopsai-1.onrender.com/recruiters/extension/download'
    const a = document.createElement('a')
    a.href = downloadUrl
    a.download = 'talentops-scout-extension.zip'
    document.body.appendChild(a)
    a.click()
    document.body.removeChild(a)

    setShowInstallModal(true)
  }

  const activeCode = codes.find(c => c.is_active)?.code || 'TALENTOPS-UUL8MORQ'

  return (
    <div className="page-enter" style={{ padding: '20px 16px', maxWidth: 1120, margin: '0 auto' }}>
      {/* Header */}
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: 14, marginBottom: 20 }}>
        <div>
          <h1 style={{ fontSize: 22, fontWeight: 750, color: 'var(--text)', margin: 0, display: 'flex', alignItems: 'center', gap: 10 }}>
            <Puzzle size={20} style={{ color: 'var(--brand)' }} />
            Extension Activity Report
          </h1>
          <p style={{ color: 'var(--muted)', margin: '4px 0 0', fontSize: 13 }}>
            Universal Scout activity from all installed extension instances
          </p>
        </div>
        <div style={{ display: 'flex', gap: 10, alignItems: 'center', flexWrap: 'wrap' }}>
          <button
            type="button"
            onClick={handleDownloadAndInstall}
            className="sylva-btn sylva-btn--sm sylva-btn--primary"
          >
            <Zap size={14} />
            1-Click Install Extension
          </button>
          <div style={{ display: 'flex', gap: 4, background: 'var(--well)', padding: 3, borderRadius: 10, border: '1px solid var(--line)' }}>
            {[7, 14, 30, 90].map(d => (
              <button
                key={d}
                type="button"
                onClick={() => setDays(d)}
                className={`sylva-btn sylva-btn--sm ${days === d ? 'sylva-btn--primary' : 'sylva-btn--ghost'}`}
                style={{ padding: '4px 10px', fontSize: 12 }}
              >
                {d}d
              </button>
            ))}
          </div>
        </div>
      </div>

      {/* 1-Click Installation Banner */}
      <div className="sylva-card" style={{
        background: 'var(--brand-bg)',
        border: '1px solid var(--brand-border)',
        padding: '16px 20px',
        display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: 14, marginBottom: 22,
      }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 14 }}>
          <div style={{
            background: 'var(--well)', border: '1px solid var(--line)', color: 'var(--brand)', width: 44, height: 44,
            borderRadius: 12, display: 'flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0,
          }}>
            <Radio size={20} />
          </div>
          <div>
            <div style={{ fontSize: 14, fontWeight: 700, color: 'var(--text)' }}>
              Add Talent Scout to your Browser
            </div>
            <div style={{ fontSize: 12.5, color: 'var(--muted)', marginTop: 2 }}>
              Passively enriches your database with verified recruiters from LinkedIn, Gmail, and job sites as you browse.
            </div>
          </div>
        </div>
        <button
          type="button"
          onClick={handleDownloadAndInstall}
          className="sylva-btn sylva-btn--sm sylva-btn--primary"
          style={{ whiteSpace: 'nowrap' }}
        >
          Download &amp; Setup
        </button>
      </div>

      {/* Tabs */}
      <div style={{ display: 'flex', gap: 4, borderBottom: '1px solid var(--line)', marginBottom: 22, overflowX: 'auto' }}>
        {['overview', 'devices', 'codes'].map(t => (
          <button
            key={t}
            type="button"
            onClick={() => setTab(t)}
            style={{
              padding: '9px 16px', border: 'none', background: 'none', fontSize: 13,
              fontWeight: tab === t ? 700 : 500,
              color: tab === t ? 'var(--brand)' : 'var(--muted)',
              borderBottom: tab === t ? '2px solid var(--brand)' : '2px solid transparent',
              cursor: 'pointer', textTransform: 'capitalize', whiteSpace: 'nowrap',
            }}
          >
            {t === 'codes' ? 'Activation Codes' : t.charAt(0).toUpperCase() + t.slice(1)}
          </button>
        ))}
      </div>

      {loading && (
        <div style={{ color: 'var(--muted)', fontSize: 13, textAlign: 'center', padding: 40 }}>
          Loading report...
        </div>
      )}

      {!loading && report && tab === 'overview' && (
        <>
          {/* Totals */}
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(190px, 1fr))', gap: 12, marginBottom: 22 }}>
            {[
              { label: 'Contacts Accepted', val: report.totals.accepted, color: 'var(--brand)' },
              { label: 'Duplicates Skipped', val: report.totals.duplicates, color: 'var(--warning)' },
              { label: 'Total Received', val: report.totals.received, color: 'var(--sky)' },
            ].map(s => (
              <div key={s.label} className="sylva-card" style={{ padding: '18px 22px' }}>
                <div style={{ fontSize: 28, fontWeight: 800, color: s.color }}>
                  {s.val.toLocaleString()}
                </div>
                <div style={{ fontSize: 12, color: 'var(--faint)', marginTop: 4 }}>{s.label}</div>
              </div>
            ))}
          </div>

          {/* Daily Breakdown */}
          <div className="sylva-card" style={{ padding: 20, marginBottom: 22 }}>
            <h3 style={{ margin: '0 0 16px', fontSize: 14, fontWeight: 700, color: 'var(--text)' }}>
              Daily Activity
            </h3>
            <div style={{ overflowX: 'auto' }}>
              <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 13 }}>
                <thead>
                  <tr style={{ color: 'var(--faint)', textAlign: 'left' }}>
                    {['Date', 'Received', 'Accepted', 'Duplicates', 'Active Devices'].map(h => (
                      <th key={h} style={{ padding: '8px 12px', fontWeight: 650, fontSize: 12, borderBottom: '1px solid var(--line)' }}>{h}</th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {report.daily_summary.map((row, i) => (
                    <tr key={i} style={{ borderBottom: '1px solid var(--line)' }}>
                      <td style={{ padding: '10px 12px', color: 'var(--text)', fontWeight: 550 }}>{row.day}</td>
                      <td style={{ padding: '10px 12px', color: 'var(--muted)' }}>{row.received}</td>
                      <td style={{ padding: '10px 12px', color: 'var(--brand)', fontWeight: 700 }}>{row.accepted}</td>
                      <td style={{ padding: '10px 12px', color: 'var(--warning)' }}>{row.duplicates}</td>
                      <td style={{ padding: '10px 12px', color: 'var(--muted)' }}>{row.active_devices}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>

          {/* Top Source Sites */}
          <div className="sylva-card" style={{ padding: 20 }}>
            <h3 style={{ margin: '0 0 16px', fontSize: 14, fontWeight: 700, color: 'var(--text)' }}>
              Top Source Sites
            </h3>
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>
              {report.top_source_sites.map((s, i) => (
                <div key={i} style={{
                  background: 'var(--well)', border: '1px solid var(--line)', borderRadius: 10, padding: '6px 14px',
                  fontSize: 12, color: 'var(--text)', display: 'flex', alignItems: 'center', gap: 8,
                }}>
                  <img src={`https://logos.hunter.io/${s.site}`} style={{ width: 14, height: 14, borderRadius: 3, objectFit: 'contain' }} alt="" />
                  <span>{s.site}</span>
                  <span style={{ color: 'var(--brand)', fontWeight: 700 }}>+{s.contacts}</span>
                </div>
              ))}
              {report.top_source_sites.length === 0 && (
                <span style={{ color: 'var(--muted)', fontSize: 13 }}>No data yet</span>
              )}
            </div>
          </div>
        </>
      )}

      {!loading && report && tab === 'devices' && (
        <div className="sylva-card" style={{ padding: 20 }}>
          <h3 style={{ margin: '0 0 16px', fontSize: 14, fontWeight: 700, color: 'var(--text)' }}>
            {report.devices.length} Registered Device{report.devices.length !== 1 ? 's' : ''}
          </h3>
          <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
            {report.devices.map((d, i) => (
              <div key={i} style={{
                background: 'var(--well)', borderRadius: 12, padding: '14px 18px',
                display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: 12,
                border: '1px solid var(--line)',
              }}>
                <div>
                  <div style={{ fontSize: 12.5, fontFamily: 'var(--mono)', color: 'var(--text)', fontWeight: 600 }}>
                    {d.device_id}
                  </div>
                  <div style={{ fontSize: 11.5, color: 'var(--faint)', marginTop: 3 }}>
                    First seen: {d.first_seen?.slice(0, 19)} · Last active: {d.last_seen?.slice(0, 19)} · v{d.version || '?'}
                  </div>
                </div>
                <div style={{ display: 'flex', gap: 16, alignItems: 'center', textAlign: 'right' }}>
                  <div>
                    <div style={{ fontSize: 18, fontWeight: 800, color: 'var(--brand)' }}>{(d.total_accepted || 0).toLocaleString()}</div>
                    <div style={{ fontSize: 11, color: 'var(--faint)' }}>accepted</div>
                  </div>
                  <div>
                    <div style={{ fontSize: 18, fontWeight: 800, color: 'var(--warning)' }}>{(d.total_duplicates || 0).toLocaleString()}</div>
                    <div style={{ fontSize: 11, color: 'var(--faint)' }}>dupes</div>
                  </div>
                  <div style={{
                    width: 8, height: 8, borderRadius: '50%',
                    background: d.is_active ? 'var(--good)' : 'var(--bad)',
                  }} />
                </div>
              </div>
            ))}
            {report.devices.length === 0 && (
              <p style={{ color: 'var(--muted)', fontSize: 13, textAlign: 'center', padding: '20px 0' }}>
                No devices activated yet. Share an activation code below.
              </p>
            )}
          </div>
        </div>
      )}

      {tab === 'codes' && (
        <div>
          {/* Create Code */}
          <div className="sylva-card" style={{ padding: 20, marginBottom: 20 }}>
            <h3 style={{ margin: '0 0 14px', fontSize: 14, fontWeight: 700, color: 'var(--text)' }}>
              Create New Activation Code
            </h3>
            <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap' }}>
              <input
                value={newCodeLabel}
                onChange={e => setNewCodeLabel(e.target.value)}
                placeholder='Label (e.g. "Shared with recruiting team")'
                className="sylva-input"
                style={{ flex: '1 1 220px' }}
              />
              <button
                type="button"
                onClick={createCode}
                disabled={codeLoading}
                className="sylva-btn sylva-btn--primary"
              >
                {codeLoading ? 'Creating…' : '+ Generate Code'}
              </button>
            </div>
          </div>

          {/* Code list */}
          <div className="sylva-card" style={{ padding: 20 }}>
            <h3 style={{ margin: '0 0 14px', fontSize: 14, fontWeight: 700, color: 'var(--text)' }}>
              Your Activation Codes
            </h3>
            {codes.length === 0 && (
              <p style={{ color: 'var(--muted)', fontSize: 13 }}>No codes yet. Generate one above.</p>
            )}
            <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
              {codes.map(c => (
                <div key={c.id} style={{
                  display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: 10,
                  background: 'var(--well)', borderRadius: 12, padding: '12px 16px',
                  border: `1px solid ${c.is_active ? 'var(--line)' : 'color-mix(in srgb, var(--bad) 26%, transparent)'}`,
                  opacity: c.is_active ? 1 : 0.6,
                }}>
                  <div>
                    <div style={{ fontFamily: 'var(--mono)', fontSize: 14, fontWeight: 700, color: 'var(--text)', letterSpacing: 1 }}>
                      {c.code}
                    </div>
                    <div style={{ fontSize: 11.5, color: 'var(--faint)', marginTop: 2 }}>
                      {c.label} · Used {c.use_count}/{c.max_uses === -1 ? '∞' : c.max_uses} times
                      {c.expires_at ? ` · Expires ${c.expires_at.slice(0, 10)}` : ''}
                    </div>
                  </div>
                  <div style={{ display: 'flex', gap: 8 }}>
                    <button
                      type="button"
                      onClick={() => navigator.clipboard.writeText(c.code)}
                      className="sylva-btn sylva-btn--sm sylva-btn--glass"
                    >
                      Copy
                    </button>
                    {c.is_active && (
                      <button
                        type="button"
                        onClick={() => revokeCode(c.id)}
                        className="sylva-btn sylva-btn--sm sylva-btn--danger"
                      >
                        Revoke
                      </button>
                    )}
                  </div>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}

      {/* 1-Click Setup Modal */}
      {showInstallModal && (
        <div style={{
          position: 'fixed', inset: 0, background: 'var(--scrim)', backdropFilter: 'blur(6px)',
          display: 'flex', alignItems: 'center', justifyContent: 'center', zIndex: 9999, padding: 20,
        }}>
          <div className="sylva-card" style={{
            background: 'var(--float)', border: '1px solid var(--line)', maxWidth: 520, width: '100%',
            padding: 24, boxShadow: 'var(--shadow-lg)',
          }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', marginBottom: 16 }}>
              <div>
                <h2 style={{ margin: 0, fontSize: 18, fontWeight: 750, color: 'var(--text)', display: 'flex', alignItems: 'center', gap: 8 }}>
                  <Rocket size={18} style={{ color: 'var(--brand)' }} />
                  3-Step Quick Setup Guide
                </h2>
                <p style={{ margin: '4px 0 0', fontSize: 12.5, color: 'var(--muted)' }}>
                  Your extension ZIP package is downloading automatically.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setShowInstallModal(false)}
                className="sylva-circle-btn"
                aria-label="Close"
              >
                <X size={16} />
              </button>
            </div>

            <div style={{ display: 'flex', flexDirection: 'column', gap: 14, margin: '20px 0' }}>
              {[
                { step: 1, title: 'Unzip the Package', desc: <>Right-click <code>talentops-scout-extension.zip</code> and extract/unzip it.</> },
                { step: 2, title: 'Open Chrome Extensions', desc: <>Navigate to <code>chrome://extensions/</code> and enable <b>Developer mode</b> (top right).</> },
                { step: 3, title: 'Load Unpacked', desc: <>Click <b>Load unpacked</b> and select the unzipped folder.</> },
              ].map((s) => (
                <div key={s.step} style={{ display: 'flex', gap: 12, alignItems: 'flex-start' }}>
                  <div style={{
                    background: s.step === 3 ? 'var(--accent)' : 'var(--well)',
                    border: s.step === 3 ? 'none' : '1px solid var(--line)',
                    color: s.step === 3 ? 'var(--on-accent)' : 'var(--text)',
                    width: 26, height: 26, borderRadius: '50%',
                    display: 'flex', alignItems: 'center', justifyContent: 'center', fontWeight: 700, fontSize: 12, flexShrink: 0,
                  }}>
                    {s.step}
                  </div>
                  <div>
                    <div style={{ fontSize: 13, fontWeight: 650, color: 'var(--text)' }}>{s.title}</div>
                    <div style={{ fontSize: 12, color: 'var(--muted)' }}>{s.desc}</div>
                  </div>
                </div>
              ))}
            </div>

            {/* Activation Code Copy Box */}
            <div style={{
              background: 'var(--well)', border: '1px solid var(--line)', borderRadius: 12, padding: 14,
              display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: 10,
            }}>
              <div>
                <div style={{ fontSize: 10, color: 'var(--faint)', textTransform: 'uppercase', letterSpacing: 0.5, fontWeight: 650 }}>
                  Your Activation Code
                </div>
                <div style={{ fontSize: 14, fontFamily: 'var(--mono)', fontWeight: 700, color: 'var(--brand)', marginTop: 2 }}>
                  {activeCode}
                </div>
              </div>
              <button
                type="button"
                onClick={() => {
                  navigator.clipboard.writeText(activeCode)
                  setCopiedCode(true)
                  setTimeout(() => setCopiedCode(false), 2000)
                }}
                className="sylva-btn sylva-btn--sm sylva-btn--primary"
              >
                {copiedCode ? <><Check size={13} /> Copied!</> : <><Copy size={13} /> Copy Code</>}
              </button>
            </div>

            <div style={{ marginTop: 20, textAlign: 'right' }}>
              <button
                type="button"
                onClick={() => setShowInstallModal(false)}
                className="sylva-btn sylva-btn--glass"
              >
                Done
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  )
}
