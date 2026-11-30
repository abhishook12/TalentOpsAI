import { useState } from 'react'
import { Send, ChevronDown } from 'lucide-react'
import { SylvaDialog, SylvaButton, SylvaBadge } from './sylva'

export function OutlookComposeOverlay({ recipients, onClose, onSend }) {
  const [fromEmail, setFromEmail] = useState('abhishek.jadon@technovion.com')
  const [toStr, setToStr] = useState(
    recipients.map((r) => `${r.recruiter_name || ''} <${r.email || ''}>`.trim()).join('; ')
  )
  const [editingTo, setEditingTo] = useState(false)
  const [cc, setCc] = useState('')
  const [bcc, setBcc] = useState('')
  const [subject, setSubject] = useState('')
  const [body, setBody] = useState('')

  const parseToChips = (str) =>
    str
      .split(';')
      .map((s) => s.trim())
      .filter(Boolean)
      .map((s) => {
        const match = s.match(/(.*)<(.*)>/)
        if (match) return { name: match[1].trim() || match[2].trim(), email: match[2].trim() }
        return { name: s, email: s }
      })

  const handleSend = () => {
    if (onSend) {
      const finalRecipients = parseToChips(toStr).map((c) => ({ recruiter_name: c.name, email: c.email }))
      onSend({ recipients: finalRecipients, from: fromEmail, cc, bcc, subject, body, signature: '' })
    }
  }

  return (
    <SylvaDialog
      isOpen={true}
      onClose={onClose}
      maxWidth={840}
      title="Quick Outlook Dispatch"
      subtitle="Send personalized email directly through your connected local Outlook client"
      footer={
        <>
          <SylvaButton type="button" variant="glass" onClick={onClose}>
            Cancel
          </SylvaButton>
          <SylvaButton type="button" variant="primary" icon={Send} onClick={handleSend}>
            Send Email
          </SylvaButton>
        </>
      }
    >
      <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 12, paddingBottom: 8, borderBottom: '1px solid var(--card-border)' }}>
          <span
            style={{
              display: 'inline-flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              gap: 6,
              padding: '5px 10px',
              borderRadius: 'var(--radius-xs)',
              background: 'var(--pill-bg)',
              border: '1px solid var(--card-border)',
              color: 'var(--text-secondary)',
              fontSize: 12.5,
              width: 78,
              flexShrink: 0,
            }}
          >
            From <ChevronDown size={11} />
          </span>
          <input
            value={fromEmail}
            onChange={(e) => setFromEmail(e.target.value)}
            style={{ flex: 1, background: 'transparent', border: 'none', boxShadow: 'none' }}
          />
        </div>

        <div style={{ display: 'flex', alignItems: 'center', gap: 12, paddingBottom: 8, borderBottom: '1px solid var(--card-border)' }}>
          <span
            style={{
              display: 'inline-flex',
              alignItems: 'center',
              justifyContent: 'center',
              padding: '5px 10px',
              borderRadius: 'var(--radius-xs)',
              background: 'var(--pill-bg)',
              border: '1px solid var(--card-border)',
              color: 'var(--text-secondary)',
              fontSize: 12.5,
              width: 78,
              flexShrink: 0,
            }}
          >
            To
          </span>
          <div
            onClick={() => setEditingTo(true)}
            style={{ flex: 1, display: 'flex', gap: 6, flexWrap: 'wrap', cursor: editingTo ? 'text' : 'pointer', minHeight: 28, alignItems: 'center' }}
          >
            {editingTo ? (
              <input
                autoFocus
                value={toStr}
                onChange={(e) => setToStr(e.target.value)}
                onBlur={() => setEditingTo(false)}
                style={{ flex: 1, background: 'transparent', border: 'none', boxShadow: 'none' }}
              />
            ) : (
              parseToChips(toStr).map((chip, idx) => (
                <SylvaBadge key={idx} tone="neutral" title={chip.email}>
                  {chip.name}
                </SylvaBadge>
              ))
            )}
          </div>
        </div>

        <div style={{ display: 'flex', alignItems: 'center', gap: 12, paddingBottom: 8, borderBottom: '1px solid var(--card-border)' }}>
          <span
            style={{
              display: 'inline-flex',
              alignItems: 'center',
              justifyContent: 'center',
              padding: '5px 10px',
              borderRadius: 'var(--radius-xs)',
              background: cc ? 'var(--tone-sky-bg)' : 'var(--pill-bg)',
              border: '1px solid var(--card-border)',
              color: cc ? 'var(--tone-sky-ink)' : 'var(--text-secondary)',
              fontSize: 12.5,
              fontWeight: 600,
              width: 78,
              flexShrink: 0,
            }}
          >
            Cc {cc ? `(${cc.split(/[,;]+/).filter(Boolean).length})` : ''}
          </span>
          <input
            value={cc}
            onChange={(e) => setCc(e.target.value)}
            placeholder="colleague@company.com, manager@company.com (comma-separated)"
            style={{ flex: 1, background: 'transparent', border: 'none', boxShadow: 'none' }}
          />
        </div>

        <div style={{ display: 'flex', alignItems: 'center', gap: 12, paddingBottom: 8, borderBottom: '1px solid var(--card-border)' }}>
          <span
            style={{
              display: 'inline-flex',
              alignItems: 'center',
              justifyContent: 'center',
              padding: '5px 10px',
              borderRadius: 'var(--radius-xs)',
              background: bcc ? 'var(--tone-sky-bg)' : 'var(--pill-bg)',
              border: '1px solid var(--card-border)',
              color: bcc ? 'var(--tone-sky-ink)' : 'var(--text-secondary)',
              fontSize: 12.5,
              fontWeight: 600,
              width: 78,
              flexShrink: 0,
            }}
          >
            Bcc {bcc ? `(${bcc.split(/[,;]+/).filter(Boolean).length})` : ''}
          </span>
          <input
            value={bcc}
            onChange={(e) => setBcc(e.target.value)}
            placeholder="audit@company.com (comma-separated)"
            style={{ flex: 1, background: 'transparent', border: 'none', boxShadow: 'none' }}
          />
        </div>

        <div style={{ display: 'flex', alignItems: 'center', gap: 12, paddingBottom: 8, borderBottom: '1px solid var(--card-border)' }}>
          <span style={{ color: 'var(--text-muted)', fontSize: 12.5, width: 78, paddingLeft: 10, fontWeight: 600, flexShrink: 0 }}>
            Subject
          </span>
          <input
            value={subject}
            onChange={(e) => setSubject(e.target.value)}
            placeholder="Enter email subject..."
            style={{ flex: 1, background: 'transparent', border: 'none', boxShadow: 'none' }}
          />
        </div>

        <textarea
          value={body}
          onChange={(e) => setBody(e.target.value)}
          placeholder="Write your message..."
          rows={10}
          style={{ width: '100%', minHeight: 220, resize: 'vertical', marginTop: 4 }}
        />

        <div style={{ fontSize: 12, color: 'var(--text-muted)', fontStyle: 'italic' }}>
          (Your native Outlook signature will be automatically attached when sent)
        </div>
      </div>
    </SylvaDialog>
  )
}
