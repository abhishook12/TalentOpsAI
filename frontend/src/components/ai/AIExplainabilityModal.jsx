import React, { useState } from 'react'
import { toast } from 'react-hot-toast'
import { Sparkles, Check, ThumbsUp, ThumbsDown } from 'lucide-react'
import api from '../../services/api'
import EvidenceBadge from './EvidenceBadge'
import { SylvaDialog, SylvaButton } from '../sylva'

/**
 * Deep Explainability Modal ("Why?" Engine)
 */
export default function AIExplainabilityModal({ isOpen, onClose, explanationData, candidateId }) {
  const [submitting, setSubmitting] = useState(false)
  const [feedbackSent, setFeedbackSent] = useState(false)
  const [feedbackCategory, setFeedbackCategory] = useState('')
  const [feedbackNotes] = useState('')

  if (!isOpen || !explanationData) return null

  const {
    candidate_name = 'Candidate',
    overall_score = 88,
    confidence = 0.92,
    confidence_tier = 'High',
    breakdown = {},
    evidence = [],
    provenance = {},
  } = explanationData

  const handleFeedback = async (isPositive) => {
    try {
      setSubmitting(true)
      await api.post('/ai/feedback', {
        entity_type: 'candidate',
        entity_id: String(candidateId || candidate_name),
        is_positive: isPositive,
        feedback_category: feedbackCategory || (isPositive ? 'USEFUL' : 'INCORRECT'),
        user_notes: feedbackNotes || undefined,
        original_data: explanationData,
      })
      setFeedbackSent(true)
      toast.success(isPositive ? 'Feedback recorded: Marked useful!' : 'Feedback recorded: AI will adjust future recommendations.')
    } catch (err) {
      console.error('Feedback submission error:', err)
      toast.error('Could not submit feedback.')
    } finally {
      setSubmitting(false)
    }
  }

  return (
    <SylvaDialog
      isOpen={isOpen}
      onClose={onClose}
      maxWidth={680}
      title={`Why was ${candidate_name} ranked here?`}
      subtitle={
        <span style={{ display: 'inline-flex', alignItems: 'center', gap: 8, marginTop: 2 }}>
          <Sparkles size={13} style={{ color: 'var(--tone-lime-ink)' }} />
          <span>Explainability Engine</span>
          <EvidenceBadge status={provenance.profile_status || 'OBSERVED'} confidence={confidence} />
        </span>
      }
    >
      <div style={{ display: 'flex', flexDirection: 'column', gap: 18 }}>
        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            background: 'var(--tone-lime-bg)',
            border: '1px solid color-mix(in srgb, var(--accent) 35%, transparent)',
            borderRadius: 'var(--radius-sm)',
            padding: '14px 18px',
          }}
        >
          <div>
            <div style={{ fontSize: 11.5, color: 'var(--text-secondary)', fontWeight: 600, textTransform: 'uppercase' }}>
              Overall Calibrated Match Score
            </div>
            <div style={{ fontSize: 28, fontWeight: 700, color: 'var(--text-primary)', marginTop: 2 }}>
              {overall_score}<span style={{ fontSize: 15, color: 'var(--text-muted)' }}>/100</span>
            </div>
          </div>
          <div style={{ textAlign: 'right' }}>
            <div style={{ fontSize: 11, color: 'var(--text-secondary)', fontWeight: 600, textTransform: 'uppercase' }}>
              Confidence Tier
            </div>
            <div style={{ fontSize: 15, fontWeight: 700, color: 'var(--tone-lime-ink)', marginTop: 2 }}>
              {confidence_tier} ({Math.round(confidence * 100)}%)
            </div>
          </div>
        </div>

        <div>
          <div style={{ fontSize: 11.5, fontWeight: 700, textTransform: 'uppercase', letterSpacing: '0.06em', color: 'var(--text-muted)', marginBottom: 10 }}>
            Multidimensional Score Decomposition
          </div>
          <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
            {Object.entries(breakdown).map(([key, item]) => (
              <div key={key} style={{ display: 'grid', gridTemplateColumns: 'minmax(130px, 180px) 1fr 44px', alignItems: 'center', gap: 12, fontSize: 12.5 }}>
                <div style={{ display: 'flex', flexDirection: 'column' }}>
                  <span style={{ fontWeight: 600, color: 'var(--text-primary)' }}>{item.label}</span>
                  <span style={{ fontSize: 10.5, color: 'var(--text-muted)' }}>Weight: {item.weight}</span>
                </div>
                <div style={{ height: 8, background: 'var(--pill-bg)', borderRadius: 999, overflow: 'hidden' }}>
                  <div
                    style={{
                      height: '100%',
                      width: `${item.score}%`,
                      background: item.score >= 90 ? 'var(--accent)' : 'var(--sky)',
                      borderRadius: 999,
                      transition: 'width 0.5s ease',
                    }}
                  />
                </div>
                <div style={{ textAlign: 'right', fontWeight: 700, color: 'var(--text-primary)' }}>
                  {item.score}%
                </div>
              </div>
            ))}
          </div>
        </div>

        <div>
          <div style={{ fontSize: 11.5, fontWeight: 700, textTransform: 'uppercase', letterSpacing: '0.06em', color: 'var(--text-muted)', marginBottom: 8 }}>
            Concrete Corroborating Evidence
          </div>
          <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
            {evidence.map((fact, idx) => (
              <div
                key={idx}
                style={{
                  display: 'flex',
                  alignItems: 'flex-start',
                  gap: 8,
                  fontSize: 12.5,
                  lineHeight: 1.5,
                  background: 'var(--bg-elevated)',
                  border: '1px solid var(--card-border)',
                  borderRadius: 'var(--radius-sm)',
                  padding: '8px 12px',
                }}
              >
                <Check size={14} style={{ color: 'var(--tone-lime-ink)', flexShrink: 0, marginTop: 2 }} />
                <span style={{ color: 'var(--text-secondary)' }}>{fact}</span>
              </div>
            ))}
          </div>
        </div>

        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center' }}>
          <span style={{ fontSize: 11.5, fontWeight: 600, color: 'var(--text-muted)' }}>Attribution:</span>
          <EvidenceBadge status={provenance.email_status || 'VERIFIED'} size="sm" />
          <EvidenceBadge status={provenance.phone_status || 'INFERRED'} size="sm" />
          <span style={{ fontSize: 11.5, color: 'var(--text-muted)', marginLeft: 'auto' }}>
            Source: {provenance.source || 'TalentOps Scout Fusion'}
          </span>
        </div>

        <div style={{ borderTop: '1px solid var(--card-border)', paddingTop: 14, display: 'flex', flexDirection: 'column', gap: 10 }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 8 }}>
            <span style={{ fontSize: 12.5, fontWeight: 600, color: 'var(--text-secondary)' }}>
              Is this score evaluation accurate?
            </span>
            {feedbackSent ? (
              <span style={{ fontSize: 12.5, color: 'var(--tone-lime-ink)', fontWeight: 700, display: 'inline-flex', alignItems: 'center', gap: 5 }}>
                <Check size={14} /> Evaluation recorded.
              </span>
            ) : (
              <div style={{ display: 'flex', gap: 8 }}>
                <SylvaButton type="button" variant="glass" size="sm" disabled={submitting} onClick={() => handleFeedback(true)} icon={ThumbsUp}>
                  Useful
                </SylvaButton>
                <SylvaButton type="button" variant="danger" size="sm" disabled={submitting} onClick={() => handleFeedback(false)} icon={ThumbsDown}>
                  Needs Correction
                </SylvaButton>
              </div>
            )}
          </div>

          {!feedbackSent && (
            <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
              {['Wrong Seniority', 'Wrong Company', 'Outdated Profile', 'Missing Skills', 'Location Mismatch'].map((reason) => (
                <button
                  key={reason}
                  type="button"
                  onClick={() => setFeedbackCategory(reason)}
                  style={{
                    padding: '4px 10px',
                    fontSize: 11,
                    borderRadius: 999,
                    border: feedbackCategory === reason ? '1px solid var(--accent)' : '1px solid var(--card-border)',
                    background: feedbackCategory === reason ? 'var(--tone-lime-bg)' : 'transparent',
                    color: feedbackCategory === reason ? 'var(--tone-lime-ink)' : 'var(--text-secondary)',
                    cursor: 'pointer',
                  }}
                >
                  {reason}
                </button>
              ))}
            </div>
          )}
        </div>
      </div>
    </SylvaDialog>
  )
}
