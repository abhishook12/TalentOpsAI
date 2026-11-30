import React, { useState } from 'react'
import { Sparkles, ChevronUp, ChevronDown } from 'lucide-react'
import EvidenceBadge from './EvidenceBadge'
import { SylvaButton, SylvaBadge } from '../sylva'

/**
 * AI Insight & Evidence Card
 */
export default function AIInsightCard({
  title,
  claim,
  confidence = 0.9,
  provenanceStatus = 'OBSERVED',
  source = 'TalentOps Scout',
  evidence = [],
  onExplain,
  category = 'TALENT_SIGNAL',
}) {
  const [expanded, setExpanded] = useState(false)

  return (
    <div
      className="sylva-card"
      style={{
        padding: 16,
        display: 'flex',
        flexDirection: 'column',
        gap: 12,
      }}
    >
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
          <Sparkles size={13} style={{ color: 'var(--tone-lime-ink)' }} />
          <span style={{ fontSize: 11, fontWeight: 700, textTransform: 'uppercase', letterSpacing: '0.05em', color: 'var(--text-muted)' }}>
            {title || category}
          </span>
        </div>
        <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
          <EvidenceBadge status={provenanceStatus} confidence={confidence} size="sm" />
          <SylvaBadge tone="neutral">{source}</SylvaBadge>
        </div>
      </div>

      <div style={{ fontSize: 13.5, fontWeight: 600, lineHeight: 1.5, color: 'var(--text-primary)' }}>
        {claim}
      </div>

      {evidence && evidence.length > 0 && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
          {(expanded ? evidence : evidence.slice(0, 2)).map((ev, i) => (
            <div
              key={i}
              style={{
                display: 'flex',
                alignItems: 'flex-start',
                gap: 6,
                fontSize: 11.5,
                color: 'var(--text-secondary)',
                lineHeight: 1.45,
              }}
            >
              <span style={{ color: 'var(--tone-lime-ink)', fontWeight: 700 }}>•</span>
              <span>{ev}</span>
            </div>
          ))}
          {evidence.length > 2 && (
            <button
              type="button"
              onClick={() => setExpanded(!expanded)}
              style={{
                background: 'transparent',
                border: 'none',
                color: 'var(--tone-sky-ink)',
                fontSize: 11.5,
                fontWeight: 600,
                cursor: 'pointer',
                textAlign: 'left',
                padding: '2px 0',
                display: 'inline-flex',
                alignItems: 'center',
                gap: 4,
              }}
            >
              {expanded ? <ChevronUp size={13} /> : <ChevronDown size={13} />}
              <span>{expanded ? 'Show less' : `+${evidence.length - 2} more corroborating facts`}</span>
            </button>
          )}
        </div>
      )}

      {onExplain && (
        <div style={{ display: 'flex', justifyContent: 'flex-end', borderTop: '1px solid var(--card-border)', paddingTop: 10 }}>
          <SylvaButton type="button" variant="glass" size="sm" onClick={onExplain}>
            Why? Inspect Evidence
          </SylvaButton>
        </div>
      )}
    </div>
  )
}
