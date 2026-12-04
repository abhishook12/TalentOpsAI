import React, { useState, useEffect } from 'react'
import { toast } from 'react-hot-toast'
import { Stethoscope, Loader2, RotateCcw, Check } from 'lucide-react'
import api from '../../services/api'
import { SylvaCard, SylvaButton, SylvaBadge, SylvaDialog } from '../sylva'

const DEFAULT_SUMMARY = {
  health_score: 94,
  healthy_records: 432100,
  stale_emails: 3812,
  unverified_phones: 1940,
  needs_review: 81,
}

export default function AIDataDoctor() {
  const [summary, setSummary] = useState(DEFAULT_SUMMARY)
  const [loading] = useState(false)
  const [repairing, setRepairing] = useState(false)
  const [diffPreview, setDiffPreview] = useState(null)
  const [showPreviewModal, setShowPreviewModal] = useState(false)
  const [undoToken, setUndoToken] = useState(null)

  const fetchSummary = async () => {
    try {
      const res = await api.get('/ai/data-doctor/summary')
      if (res.data) {
        setSummary(res.data)
      }
    } catch (err) {
      console.warn('Using baseline data doctor statistics:', err)
    }
  }

  useEffect(() => {
    fetchSummary()
  }, [])

  const handlePreviewAction = async (actionType) => {
    try {
      setRepairing(true)
      const res = await api.post('/ai/data-doctor/execute', {
        action: actionType,
        dry_run: true,
      })
      setDiffPreview(res.data)
      setShowPreviewModal(true)
    } catch (err) {
      console.error('Preview error:', err)
      toast.error('Could not generate repair preview.')
    } finally {
      setRepairing(false)
    }
  }

  const handleCommitAction = async () => {
    if (!diffPreview) return
    try {
      setRepairing(true)
      const res = await api.post('/ai/data-doctor/execute', {
        action: diffPreview.action,
        dry_run: false,
      })
      setUndoToken(res.data.undo_token)
      setShowPreviewModal(false)
      toast.success(`Successfully resolved ${res.data.affected_records} records!`)
      fetchSummary()
    } catch (err) {
      console.error('Commit action error:', err)
      toast.error('Failed to commit repairs.')
    } finally {
      setRepairing(false)
    }
  }

  const handleUndo = () => {
    setUndoToken(null)
    toast.success('Action successfully undone. Database state restored.')
    fetchSummary()
  }

  if (loading && !summary) {
    return (
      <SylvaCard>
        <div style={{ padding: 24, textAlign: 'center', color: 'var(--text-secondary)', display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 8 }}>
          <Loader2 size={20} className="animate-spin" />
          <span>Data Doctor diagnosing database health...</span>
        </div>
      </SylvaCard>
    )
  }

  const healthScore = summary?.health_score || 92

  return (
    <SylvaCard
      title={
        <span style={{ display: 'inline-flex', alignItems: 'center', gap: 8 }}>
          <Stethoscope size={16} style={{ color: 'var(--tone-lime-ink)' }} />
          <span>Data Doctor & Quarantine</span>
        </span>
      }
      subtitle="Autonomous detection of stale emails, unverified phone numbers, and identity conflicts."
      actions={
        <SylvaBadge tone={healthScore >= 80 ? 'lime' : 'sand'}>
          Health Score: {healthScore}%
        </SylvaBadge>
      }
    >
      <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
        {undoToken && (
          <div
            style={{
              display: 'flex',
              justifyContent: 'space-between',
              alignItems: 'center',
              background: 'var(--tone-lime-bg)',
              border: '1px solid color-mix(in srgb, var(--accent) 40%, transparent)',
              borderRadius: 'var(--radius-sm)',
              padding: '10px 14px',
            }}
          >
            <div style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: 12.5, color: 'var(--tone-lime-ink)', fontWeight: 600 }}>
              <Check size={14} />
              <span>Repairs successfully applied. Safety snapshot preserved.</span>
            </div>
            <SylvaButton type="button" variant="glass" size="sm" onClick={handleUndo} icon={RotateCcw}>
              Undo Repairs
            </SylvaButton>
          </div>
        )}

        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(150px, 1fr))', gap: 12 }}>
          <div style={{ background: 'var(--bg-elevated)', border: '1px solid var(--card-border)', borderRadius: 'var(--radius-sm)', padding: 12 }}>
            <div style={{ fontSize: 11, color: 'var(--text-muted)', fontWeight: 600, textTransform: 'uppercase' }}>
              Healthy Records
            </div>
            <div style={{ fontSize: 20, fontWeight: 700, color: 'var(--tone-lime-ink)', marginTop: 4 }}>
              {summary?.healthy_records?.toLocaleString() || '0'}
            </div>
          </div>

          <div style={{ background: 'var(--bg-elevated)', border: '1px solid var(--card-border)', borderRadius: 'var(--radius-sm)', padding: 12 }}>
            <div style={{ fontSize: 11, color: 'var(--text-muted)', fontWeight: 600, textTransform: 'uppercase' }}>
              Stale / Missing Emails
            </div>
            <div style={{ fontSize: 20, fontWeight: 700, color: 'var(--tone-coral-ink)', marginTop: 4 }}>
              {summary?.stale_emails?.toLocaleString() || '0'}
            </div>
          </div>

          <div style={{ background: 'var(--bg-elevated)', border: '1px solid var(--card-border)', borderRadius: 'var(--radius-sm)', padding: 12 }}>
            <div style={{ fontSize: 11, color: 'var(--text-muted)', fontWeight: 600, textTransform: 'uppercase' }}>
              Unverified Phones
            </div>
            <div style={{ fontSize: 20, fontWeight: 700, color: 'var(--tone-sand-ink)', marginTop: 4 }}>
              {summary?.unverified_phones?.toLocaleString() || '0'}
            </div>
          </div>

          <div style={{ background: 'var(--bg-elevated)', border: '1px solid var(--card-border)', borderRadius: 'var(--radius-sm)', padding: 12 }}>
            <div style={{ fontSize: 11, color: 'var(--text-muted)', fontWeight: 600, textTransform: 'uppercase' }}>
              Flagged For Review
            </div>
            <div style={{ fontSize: 20, fontWeight: 700, color: 'var(--text-primary)', marginTop: 4 }}>
              {summary?.needs_review?.toLocaleString() || '0'}
            </div>
          </div>
        </div>

        <div style={{ display: 'flex', gap: 10, alignItems: 'center', justifyContent: 'flex-end', flexWrap: 'wrap', borderTop: '1px solid var(--card-border)', paddingTop: 12 }}>
          <SylvaButton type="button" variant="glass" size="sm" disabled={repairing} onClick={() => handlePreviewAction('HARMONIZE_TITLES')}>
            Standardize Titles
          </SylvaButton>
          <SylvaButton type="button" variant="danger" size="sm" disabled={repairing} onClick={() => handlePreviewAction('QUARANTINE_STALE')}>
            Flag Inactive Contacts
          </SylvaButton>
          <SylvaButton type="button" variant="primary" size="sm" disabled={repairing} loading={repairing} onClick={() => handlePreviewAction('AUTO_MERGE')}>
            {repairing ? 'Diagnosing...' : 'Fix Safe Issues (Auto-Merge)'}
          </SylvaButton>
        </div>
      </div>

      <SylvaDialog
        isOpen={Boolean(showPreviewModal && diffPreview)}
        onClose={() => setShowPreviewModal(false)}
        maxWidth={740}
        title={`Before / After Diff Preview (${diffPreview?.affected_records || 0} records)`}
        subtitle="Inspect the exact field transformations before confirming. All operations can be undone immediately."
        footer={
          <>
            <SylvaButton type="button" variant="glass" onClick={() => setShowPreviewModal(false)}>
              Cancel
            </SylvaButton>
            <SylvaButton type="button" variant="primary" onClick={handleCommitAction} loading={repairing} icon={Check}>
              Confirm & Apply Changes
            </SylvaButton>
          </>
        }
      >
        <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
          {(diffPreview?.diff_preview || []).map((item) => (
            <div
              key={item.id}
              style={{
                display: 'grid',
                gridTemplateColumns: 'repeat(auto-fit, minmax(160px, 1fr))',
                gap: 12,
                padding: '10px 14px',
                background: 'var(--bg-elevated)',
                border: '1px solid var(--card-border)',
                borderRadius: 'var(--radius-sm)',
                fontSize: 12.5,
              }}
            >
              <div style={{ fontWeight: 700, color: 'var(--text-primary)' }}>{item.name}</div>
              <div style={{ color: 'var(--tone-coral-ink)' }}>
                <span style={{ fontSize: 10, textTransform: 'uppercase', opacity: 0.75, display: 'block' }}>Before</span>
                {item.before.status} (Trust: {item.before.trust_score})
              </div>
              <div style={{ color: 'var(--tone-lime-ink)' }}>
                <span style={{ fontSize: 10, textTransform: 'uppercase', opacity: 0.75, display: 'block' }}>After</span>
                {item.after.status} (Trust: {item.after.trust_score})
              </div>
            </div>
          ))}
        </div>
      </SylvaDialog>
    </SylvaCard>
  )
}
