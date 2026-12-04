import React, { useState } from 'react'
import { AlertCircle, CheckCircle, ShieldAlert, X, Zap } from 'lucide-react'

const ACTION_CONFIG = {
  Trusted: {
    title: 'Approve device',
    consequence: 'Device signs in without further approval.',
    icon: CheckCircle,
    color: 'var(--brand)',
    requireReason: false,
    showDuration: true,
    showTerminate: false
  },
  Blocked: {
    title: 'Block device',
    consequence: 'Sign-ins refused, existing sessions killed.',
    icon: ShieldAlert,
    color: 'var(--brand-strong)',
    requireReason: true,
    showDuration: false,
    showTerminate: true
  },
  Revoked: {
    title: 'Revoke trust',
    consequence: 'Returns to pending on next sign-in.',
    icon: ShieldAlert,
    color: 'var(--brand)',
    requireReason: true,
    showDuration: false,
    showTerminate: true
  },
  Pending: {
    title: 'Restore to pending',
    consequence: 'Un-blocked, back in the queue for review.',
    icon: AlertCircle,
    color: 'var(--text-primary)',
    requireReason: true,
    showDuration: false,
    showTerminate: false
  },
  ReVerify: {
    title: 'Force re-verification',
    consequence: 'Sessions stay, next sign-in needs MFA.',
    icon: Zap,
    color: 'var(--brand)',
    requireReason: false,
    showDuration: false,
    showTerminate: false
  },
  Terminate: {
    title: 'Terminate sessions',
    consequence: 'Active sessions end, trust status unchanged.',
    icon: X,
    color: 'var(--brand-strong)',
    requireReason: false,
    showDuration: false,
    showTerminate: false
  }
}

const REASON_PRESETS = [
  'Suspected phishing',
  'User offboarded',
  'Device lost/stolen',
  'Unrecognised location',
  'Routine review'
]

export default function DeviceActionModal({ isOpen, onClose, onConfirm, actionType, count = 1 }) {
  const [reason, setReason] = useState('')
  const [duration, setDuration] = useState('90')
  const [terminateSessions, setTerminateSessions] = useState(true)

  if (!isOpen || !actionType) return null

  const config = ACTION_CONFIG[actionType]
  if (!config) return null
  
  const Icon = config.icon

  const handleConfirm = () => {
    onConfirm({
      reason,
      duration: config.showDuration ? parseInt(duration) : null,
      terminateSessions: config.showTerminate ? terminateSessions : false
    })
    setReason('')
  }

  const isValid = !config.requireReason || reason.trim().length > 0

  const isDangerAction = actionType === 'Blocked' || actionType === 'Terminate'
  const accentColor = isDangerAction ? 'var(--bad)' : 'var(--brand)'

  return (
    <>
      <div
        className="fixed inset-0 z-50 flex items-center justify-center p-4 animate-in fade-in duration-200"
        style={{ background: 'var(--scrim)', backdropFilter: 'blur(6px)' }}
        onClick={onClose}
      >
        <div
          className="sylva-card max-w-md w-full animate-in zoom-in-95 duration-200"
          style={{ background: 'var(--float)', border: '1px solid var(--line)', padding: 0, overflow: 'hidden' }}
          onClick={e => e.stopPropagation()}
        >
          <div className="p-6 flex items-start gap-4" style={{ borderBottom: '1px solid var(--line)' }}>
            <div className="p-3 rounded-full" style={{ background: `color-mix(in srgb, ${accentColor} 14%, transparent)`, border: `1px solid color-mix(in srgb, ${accentColor} 28%, transparent)` }}>
              <Icon size={22} style={{ color: accentColor }} />
            </div>
            <div className="flex-1 pt-0.5">
              <h2 className="text-lg font-bold" style={{ color: 'var(--text)' }}>
                {config.title} {count > 1 ? `(${count} devices)` : ''}
              </h2>
              <p className="text-sm mt-1" style={{ color: 'var(--muted)' }}>{config.consequence}</p>
            </div>
          </div>

          <div className="p-6 space-y-5">
            
            {config.showDuration && (
              <div>
                <label className="block text-xs font-bold uppercase tracking-wider mb-2" style={{ color: 'var(--faint)' }}>Trust Duration</label>
                <div className="flex gap-2">
                  {['30', '90', '365', 'permanent'].map(val => (
                    <button
                      key={val}
                      type="button"
                      onClick={() => setDuration(val)}
                      className={`sylva-btn sylva-btn--sm flex-1 justify-center ${
                        duration === val ? 'sylva-btn--primary' : 'sylva-btn--glass'
                      }`}
                    >
                      {val === 'permanent' ? 'Forever' : `${val} Days`}
                    </button>
                  ))}
                </div>
              </div>
            )}

            {config.showTerminate && (
              <label className="flex items-center gap-3 p-3 rounded-xl cursor-pointer" style={{ border: '1px solid var(--line)', background: 'var(--well)' }}>
                <input
                  type="checkbox"
                  checked={terminateSessions}
                  onChange={e => setTerminateSessions(e.target.checked)}
                  className="w-4 h-4 rounded"
                />
                <span className="text-sm font-semibold" style={{ color: 'var(--text)' }}>Terminate active sessions immediately</span>
              </label>
            )}

            <div>
              <label className="flex items-center justify-between text-xs font-bold uppercase tracking-wider mb-2" style={{ color: 'var(--faint)' }}>
                Reason {config.requireReason ? <span style={{ color: 'var(--bad)' }}>*Required</span> : '(Optional)'}
              </label>
              
              <div className="flex flex-wrap gap-2 mb-3">
                {REASON_PRESETS.map(preset => (
                  <button
                    key={preset}
                    type="button"
                    onClick={() => setReason(preset)}
                    className="sylva-btn sylva-btn--sm sylva-btn--glass"
                    style={{ fontSize: 11.5 }}
                  >
                    {preset}
                  </button>
                ))}
              </div>
              
              <textarea
                value={reason}
                onChange={e => setReason(e.target.value)}
                placeholder="Type additional details here..."
                rows={3}
                className="sylva-input w-full p-3 text-sm resize-none"
                style={{ minHeight: 84 }}
              />
            </div>
          </div>

          <div className="p-4 flex gap-3" style={{ borderTop: '1px solid var(--line)', background: 'var(--well)' }}>
            <button
              type="button"
              onClick={onClose}
              className="sylva-btn sylva-btn--glass flex-1 justify-center"
            >
              Cancel
            </button>
            <button
              type="button"
              onClick={handleConfirm}
              disabled={!isValid}
              className={`sylva-btn flex-1 justify-center ${isDangerAction ? 'sylva-btn--danger' : 'sylva-btn--primary'}`}
              style={{ opacity: isValid ? 1 : 0.5 }}
            >
              Confirm {actionType}
            </button>
          </div>
        </div>
      </div>
    </>
  )
}
