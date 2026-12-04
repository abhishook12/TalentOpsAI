import React from 'react'
import { AlertTriangle, Check } from 'lucide-react'
import EvidenceBadge from './EvidenceBadge'
import { SylvaDialog, SylvaButton, SylvaBadge } from '../sylva'

/**
 * Agentic Action Preview & Approval Gate
 */
export default function AIActionPreviewModal({
  isOpen,
  onClose,
  onConfirm,
  actionTitle = 'Execute Autonomous Operations',
  plannedChanges = [],
  summaryMetrics = { added: 0, updated: 0, merged: 0, flagged: 0 },
}) {
  return (
    <SylvaDialog
      isOpen={isOpen}
      onClose={onClose}
      maxWidth={680}
      title={actionTitle}
      subtitle={
        <span style={{ display: 'inline-flex', alignItems: 'center', gap: 8, marginTop: 2, flexWrap: 'wrap' }}>
          <SylvaBadge tone="sand" icon={AlertTriangle}>AI Autonomy Safety Gate (Level 3 Required)</SylvaBadge>
          <EvidenceBadge status="INFERRED" confidence={0.95} size="sm" />
        </span>
      }
      footer={
        <>
          <SylvaButton type="button" variant="glass" onClick={onClose}>
            Cancel & Abort
          </SylvaButton>
          <SylvaButton type="button" variant="primary" onClick={onConfirm} icon={Check}>
            Sign Off & Execute
          </SylvaButton>
        </>
      }
    >
      <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
        <div
          style={{
            background: 'var(--tone-sand-bg)',
            border: '1px solid color-mix(in srgb, var(--sand) 35%, transparent)',
            borderRadius: 'var(--radius-sm)',
            padding: '12px 14px',
            fontSize: 12.5,
            color: 'var(--text-primary)',
            lineHeight: 1.5,
          }}
        >
          <strong>Human Review Mandate:</strong> The AI engine has staged these operations for execution. Review the affected records and scope below before signing off. An instant Undo token will be minted upon execution.
        </div>

        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(120px, 1fr))', gap: 10 }}>
          <div style={{ background: 'var(--bg-elevated)', border: '1px solid var(--card-border)', borderRadius: 'var(--radius-sm)', padding: 10, textAlign: 'center' }}>
            <div style={{ fontSize: 10.5, color: 'var(--text-muted)', textTransform: 'uppercase' }}>Records Added</div>
            <div style={{ fontSize: 18, fontWeight: 700, color: 'var(--tone-lime-ink)', marginTop: 2 }}>{summaryMetrics.added || 0}</div>
          </div>
          <div style={{ background: 'var(--bg-elevated)', border: '1px solid var(--card-border)', borderRadius: 'var(--radius-sm)', padding: 10, textAlign: 'center' }}>
            <div style={{ fontSize: 10.5, color: 'var(--text-muted)', textTransform: 'uppercase' }}>Updated</div>
            <div style={{ fontSize: 18, fontWeight: 700, color: 'var(--tone-sky-ink)', marginTop: 2 }}>{summaryMetrics.updated || 0}</div>
          </div>
          <div style={{ background: 'var(--bg-elevated)', border: '1px solid var(--card-border)', borderRadius: 'var(--radius-sm)', padding: 10, textAlign: 'center' }}>
            <div style={{ fontSize: 10.5, color: 'var(--text-muted)', textTransform: 'uppercase' }}>Merged</div>
            <div style={{ fontSize: 18, fontWeight: 700, color: 'var(--text-primary)', marginTop: 2 }}>{summaryMetrics.merged || 0}</div>
          </div>
          <div style={{ background: 'var(--bg-elevated)', border: '1px solid var(--card-border)', borderRadius: 'var(--radius-sm)', padding: 10, textAlign: 'center' }}>
            <div style={{ fontSize: 10.5, color: 'var(--text-muted)', textTransform: 'uppercase' }}>Flagged Stale</div>
            <div style={{ fontSize: 18, fontWeight: 700, color: 'var(--tone-coral-ink)', marginTop: 2 }}>{summaryMetrics.flagged || 0}</div>
          </div>
        </div>

        <div>
          <div style={{ fontSize: 11, fontWeight: 700, textTransform: 'uppercase', color: 'var(--text-muted)', marginBottom: 8 }}>
            Operations Staged for Commit
          </div>
          <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
            {(plannedChanges.length > 0
              ? plannedChanges
              : [
                  'Enrich contact intelligence for 14 candidates via Scout companion network',
                  'Auto-harmonize 8 job titles from "Sr. Dev" to "Senior Software Engineer"',
                  'Quarantine 3 bounce-risk email records into Sentinel buffer',
                ]
            ).map((desc, i) => (
              <div
                key={i}
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  gap: 8,
                  background: 'var(--bg-elevated)',
                  border: '1px solid var(--card-border)',
                  borderRadius: 'var(--radius-sm)',
                  padding: '8px 12px',
                  fontSize: 12.5,
                  color: 'var(--text-primary)',
                }}
              >
                <Check size={13} style={{ color: 'var(--tone-lime-ink)', flexShrink: 0 }} />
                <span>{desc}</span>
              </div>
            ))}
          </div>
        </div>
      </div>
    </SylvaDialog>
  )
}
