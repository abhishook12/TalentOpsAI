import { useState, useRef, useCallback, useEffect } from 'react'
import { AlertCircle, AlertTriangle, ArrowRight, Delete, Loader2, Lock, Terminal, X } from 'lucide-react'
import api from '../../services/api'

export default function AdminLock({ onUnlock, errorMessage }) {
  const [pin, setPin] = useState('')
  const [shake, setShake] = useState(false)
  const [attempts, setAttempts] = useState(0)
  const [verifying, setVerifying] = useState(false)
  const [lockedMsg, setLockedMsg] = useState('')
  const [remember, setRemember] = useState(false)
  const [healthOpen, setHealthOpen] = useState(false)
  const [healthData, setHealthData] = useState(null)
  const [healthLoading, setHealthLoading] = useState(false)
  const pinRef = useRef(pin)
  pinRef.current = pin
  const inputRef = useRef(null)

  const submit = useCallback(async () => {
    if (verifying) return
    if (pinRef.current.length === 0) return
    setVerifying(true)
    setLockedMsg('')
    try {
      await onUnlock(pinRef.current, { remember })
    } catch (e) {
      const status = e?.response?.status
      if (status === 429) {
        setLockedMsg('Too many failed attempts. Please wait before retrying.')
      } else {
        setShake(true)
        setAttempts(a => a + 1)
        setPin('')
        setTimeout(() => setShake(false), 600)
      }
    } finally {
      setVerifying(false)
    }
  }, [onUnlock, remember, verifying])

  const pressKey = useCallback((k) => {
    if (k === 'backspace') setPin(p => p.slice(0, -1))
    else if (k === 'enter') submit()
    else setPin(p => (p.length < 32 ? p + k : p))
  }, [submit])

  useEffect(() => {
    const onKeyDown = (e) => {
      if (e.key === 'Backspace' || e.key === 'Delete') {
        e.preventDefault()
        pressKey('backspace')
        return
      }
      if (e.key === 'Enter') {
        e.preventDefault()
        submit()
        return
      }
      // Allow typing any visible characters for non-numeric admin passwords.
      if (e.key && e.key.length === 1 && !e.ctrlKey && !e.metaKey && !e.altKey) {
        pressKey(e.key)
      }
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [pressKey, submit])

  return (
    <div style={{
      position: 'fixed',
      inset: 0,
      zIndex: 100000,
      display: 'grid',
      gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 340px), 1fr))',
      background: 'var(--bg)',
      color: 'var(--text)',
      fontFamily: 'var(--font)',
      overflowY: 'auto',
    }}>
      {/* Left brand panel */}
      <div style={{
        padding: 44,
        background: 'radial-gradient(900px 600px at 25% 20%, color-mix(in srgb, var(--accent) 12%, transparent), transparent 60%), var(--glass)',
        borderRight: '1px solid var(--line)',
        display: 'flex',
        flexDirection: 'column',
        gap: 22,
      }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 14 }}>
          <div style={{ width: 52, height: 52, borderRadius: 14, background: 'var(--accent)', color: 'var(--on-accent)', display: 'grid', placeItems: 'center' }}>
            <Terminal size={22} />
          </div>
          <div style={{ fontSize: 30, fontWeight: 800, letterSpacing: '-0.02em', color: 'var(--text)' }}>TALENTOPS ADMIN</div>
        </div>
        <div style={{ fontSize: 14, color: 'var(--brand)', fontWeight: 600 }}>Recruitment Intelligence Platform</div>
        <div style={{ fontSize: 18, lineHeight: 1.55, color: 'var(--muted)', maxWidth: 580 }}>
          Manage recruiter intelligence, company data, state directories, ETL operations, analytics, and platform administration within our unified operational command center.
        </div>
        <div style={{ marginTop: 'auto', display: 'flex', gap: 14, alignItems: 'center', flexWrap: 'wrap' }}>
          <div className="sylva-card" style={{ padding: 16, width: 220 }}>
            <div style={{ fontSize: 10, color: 'var(--faint)', fontWeight: 700, letterSpacing: '0.1em', textTransform: 'uppercase' }}>Security Gate</div>
            <div style={{ marginTop: 10, height: 6, borderRadius: 999, background: 'var(--well)', overflow: 'hidden' }}>
              <div style={{ width: '100%', height: '100%', background: 'var(--brand)' }} />
            </div>
            <div style={{ marginTop: 10, fontSize: 12, color: 'var(--muted)' }}>Hardware Session Lock Active</div>
          </div>
          <div className="sylva-card" style={{ padding: 16, width: 220 }}>
            <div style={{ fontSize: 10, color: 'var(--faint)', fontWeight: 700, letterSpacing: '0.1em', textTransform: 'uppercase' }}>Telemetry</div>
            <div style={{ marginTop: 8, fontSize: 20, fontWeight: 800, color: 'var(--text)' }}>Protected</div>
            <div style={{ marginTop: 2, fontSize: 12, color: 'var(--brand)' }}>PIN verification required</div>
          </div>
        </div>
      </div>

      {/* Right access panel */}
      <div style={{ display: 'grid', placeItems: 'center', padding: 28 }}>
        <div style={{ position: 'relative', width: '100%', maxWidth: 360, animation: shake ? 'shake 0.5s' : 'none' }}>
        <style>{`
          @keyframes shake { 0%,100%{transform:translateX(0)} 20%,60%{transform:translateX(-8px)} 40%,80%{transform:translateX(8px)} }
          @keyframes pulse-ring { 0%{transform:scale(1);opacity:0.4} 100%{transform:scale(1.5);opacity:0} }
          @keyframes blink { 0%,100%{opacity:1} 50%{opacity:0} }
        `}</style>

        <div className="sylva-card" style={{
          background: 'var(--float)',
          border: '1px solid var(--line)',
          padding: '36px 32px',
          display: 'flex', flexDirection: 'column', gap: 24, alignItems: 'center',
          position: 'relative',
        }}>
          {/* Icon */}
          <div style={{ position: 'relative' }}>
            <div style={{ width: 60, height: 60, borderRadius: 16, background: 'var(--brand-bg)', border: '1px solid var(--brand-border)', display: 'flex', alignItems: 'center', justifyContent: 'center', color: 'var(--brand)' }}>
              <Terminal size={28} />
            </div>
            <div style={{ position: 'absolute', top: -5, right: -5, width: 20, height: 20, borderRadius: '50%', background: 'var(--bad)', color: '#fff', border: '2px solid var(--float)', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
              <Lock size={10} />
            </div>
          </div>

          {/* Title */}
          <div style={{ textAlign: 'center' }}>
            <div style={{ fontSize: 19, fontWeight: 750, color: 'var(--text)', letterSpacing: '-0.02em', marginBottom: 6 }}>ADMIN TERMINAL</div>
            <div style={{ fontSize: 12, color: 'var(--muted)', fontFamily: 'var(--mono)' }}>
              <span style={{ color: 'var(--brand)', animation: 'blink 1.2s step-end infinite' }}>▌</span> Restricted access. Authorisation required.
            </div>
          </div>

          {/* Hidden input to support full keyboard passwords (not just numeric keypad). */}
          <input
            ref={inputRef}
            type="password"
            value={pin}
            onChange={(e) => setPin(String(e.target.value || '').slice(0, 32))}
            autoFocus
            inputMode="text"
            autoComplete="current-password"
            aria-label="Admin password"
            style={{ position: 'absolute', opacity: 0, pointerEvents: 'none' }}
          />

          {/* PIN dots */}
          <div style={{ display: 'flex', gap: 12 }}>
            {[0,1,2,3].map(i => (
              <div key={i} style={{ width: 14, height: 14, borderRadius: '50%', border: '2px solid', borderColor: pin.length > i ? 'var(--brand)' : 'var(--line-2)', background: pin.length > i ? 'var(--brand)' : 'transparent', transition: 'all 0.15s' }} />
            ))}
          </div>

          {/* Keypad */}
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: 10, width: '100%' }}>
            {[
              { key: '1', label: '1' },
              { key: '2', label: '2' },
              { key: '3', label: '3' },
              { key: '4', label: '4' },
              { key: '5', label: '5' },
              { key: '6', label: '6' },
              { key: '7', label: '7' },
              { key: '8', label: '8' },
              { key: '9', label: '9' },
              { key: 'backspace', label: <Delete size={18} /> },
              { key: '0', label: '0' },
              { key: 'enter', label: <ArrowRight size={18} /> },
            ].map((k) => (
              <button
                key={k.key}
                type="button"
                onClick={() => { inputRef.current?.focus(); pressKey(k.key) }}
                disabled={verifying}
                className={k.key === 'enter' ? 'sylva-btn sylva-btn--primary' : 'sylva-btn sylva-btn--glass'}
                style={{
                  height: 48,
                  fontSize: 17,
                  fontWeight: 650,
                  justifyContent: 'center',
                  opacity: verifying ? 0.65 : 1,
                }}
              >
                {k.label}
              </button>
            ))}
          </div>

          <div style={{ width: '100%', display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 10 }}>
            <button
              type="button"
              onClick={() => { setPin(''); setAttempts(0); setLockedMsg('') }}
              style={{ background: 'transparent', border: 'none', color: 'var(--faint)', cursor: 'pointer', fontSize: 12 }}
              title="Emergency Reset (clears PIN input only)"
              disabled={verifying}
            >
              Emergency Reset
            </button>
            <button
              type="button"
              onClick={async () => {
                setHealthOpen(true)
                setHealthLoading(true)
                try {
                  const { data } = await api.get('/health')
                  setHealthData(data)
                } catch {
                  setHealthData({ status: 'degraded', database: 'unknown', detail: 'Cannot reach API' })
                } finally {
                  setHealthLoading(false)
                }
              }}
              style={{ background: 'transparent', border: 'none', color: 'var(--faint)', cursor: 'pointer', fontSize: 12 }}
              title="System Health"
              disabled={verifying}
            >
              System Health
            </button>
            <label style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: 12, color: 'var(--muted)', cursor: verifying ? 'not-allowed' : 'pointer', opacity: verifying ? 0.7 : 1 }} title="Remember this admin session on this device">
              <input type="checkbox" checked={remember} onChange={(e) => setRemember(e.target.checked)} disabled={verifying} />
              Remember
            </label>
          </div>

          {verifying && (
            <div style={{ fontSize: 12, color: 'var(--brand)', display: 'flex', alignItems: 'center', gap: 6 }}>
              <Loader2 size={14} className="animate-spin" />
              Verifying credentials…
            </div>
          )}

          {(lockedMsg || errorMessage || attempts > 0) && (
            <div style={{ fontSize: 12, color: lockedMsg ? 'var(--warning)' : 'var(--bad)', display: 'flex', alignItems: 'center', gap: 6 }}>
              {lockedMsg ? <AlertCircle size={14} /> : <AlertTriangle size={14} />}
              {lockedMsg || errorMessage || 'Invalid PIN'}
            </div>
          )}
        </div>
      </div>
      </div>

      {healthOpen && (
        <div
          onClick={() => setHealthOpen(false)}
          style={{
            position: 'fixed',
            inset: 0,
            background: 'var(--scrim)',
            backdropFilter: 'blur(6px)',
            display: 'grid',
            placeItems: 'center',
            zIndex: 100001,
            padding: 20,
          }}
        >
          <div
            className="sylva-card"
            onClick={(e) => e.stopPropagation()}
            style={{
              width: '100%',
              maxWidth: 520,
              padding: 20,
              background: 'var(--float)',
              border: '1px solid var(--line)',
              display: 'flex',
              flexDirection: 'column',
              gap: 14,
            }}
          >
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
              <div style={{ fontSize: 14, fontWeight: 700, color: 'var(--text)' }}>
                System Health
              </div>
              <button type="button" onClick={() => setHealthOpen(false)} className="sylva-circle-btn" aria-label="Close">
                <X size={15} />
              </button>
            </div>

            {healthLoading ? (
              <div style={{ color: 'var(--muted)', fontSize: 12.5, display: 'flex', gap: 8, alignItems: 'center' }}>
                <Loader2 size={14} className="animate-spin" />
                Checking services…
              </div>
            ) : (
              <div style={{ display: 'grid', gap: 10 }}>
                {[
                  { label: 'API Service', value: healthData?.status || 'unknown', ok: healthData?.status === 'healthy' },
                  { label: 'Database', value: healthData?.database || 'unknown', ok: healthData?.database === 'connected' },
                  { label: 'ETL Service', value: 'No Data Available', ok: null },
                  { label: 'Search Engine', value: 'No Data Available', ok: null },
                ].map((r) => (
                  <div key={r.label} style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', padding: '10px 12px', borderRadius: 10, background: 'var(--well)', border: '1px solid var(--line)' }}>
                    <div style={{ fontSize: 12.5, color: 'var(--text)', fontWeight: 650 }}>{r.label}</div>
                    <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                      {r.ok === true && <span className="sylva-badge sylva-badge--lime">Healthy</span>}
                      {r.ok === false && <span className="sylva-badge sylva-badge--coral">Degraded</span>}
                      {r.ok === null && <span className="sylva-badge">N/A</span>}
                      <span style={{ fontSize: 12, color: 'var(--faint)', fontFamily: 'var(--mono)' }}>{String(r.value)}</span>
                    </div>
                  </div>
                ))}
                {healthData?.detail && (
                  <div style={{ fontSize: 12, color: 'var(--muted)' }}>{healthData.detail}</div>
                )}
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  )
}
