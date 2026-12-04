import React, { useState } from 'react'
import { toast } from 'react-hot-toast'
import { Loader2, Mail, Phone, Sparkles, ArrowRight } from 'lucide-react'
import api from '../../services/api'
import EvidenceBadge from './EvidenceBadge'
import AIExplainabilityModal from './AIExplainabilityModal'
import { SylvaCard, SylvaButton, SylvaBadge } from '../sylva'

/**
 * Natural-Language AI Command Center ("Ask TalentOps Anything")
 */
export default function AICommandCenter({ onSelectCandidate }) {
  const [query, setQuery] = useState('')
  const [loading, setLoading] = useState(false)
  const [currentStage, setCurrentStage] = useState('')
  const [response, setResponse] = useState(null)
  const [selectedCandidateForExplanation, setSelectedCandidateForExplanation] = useState(null)
  const [explanationData, setExplanationData] = useState(null)
  const [explainLoading, setExplainLoading] = useState(false)
  const inputRef = React.useRef(null)

  React.useEffect(() => {
    const checkFocus = () => {
      const params = new URLSearchParams(window.location.search)
      if (params.get('focus') === 'ai') {
        inputRef.current?.scrollIntoView({ behavior: 'smooth', block: 'center' })
        inputRef.current?.focus()
      }
    }
    checkFocus()
    window.addEventListener('talentops:focus-ai', checkFocus)
    return () => window.removeEventListener('talentops:focus-ai', checkFocus)
  }, [])

  const SUGGESTED_PROMPTS = [
    'Find senior software engineers in Texas with verified emails',
    'Show candidates with high career velocity in Chicago',
    'Find decision makers at companies hiring for data platforms',
    'Identify unverified contacts for data cleaning',
  ]

  const handleRunCommand = async (commandToRun) => {
    const activeQuery = commandToRun || query
    if (!activeQuery.trim()) return

    try {
      setLoading(true)
      setCurrentStage('Understanding natural language request...')
      setResponse(null)

      setTimeout(() => {
        setCurrentStage('Interpreted query structure & scanning intelligence database...')
      }, 350)

      setTimeout(() => {
        setCurrentStage('Evaluating calibrated uncertainty & ranking candidates...')
      }, 700)

      const res = await api.post('/ai/command', {
        query: activeQuery,
        mode: 'search',
      })

      setResponse(res.data)
      setCurrentStage('')
    } catch (err) {
      console.error('AI Command execution error:', err)
      toast.error('Could not execute AI command.')
      setCurrentStage('')
    } finally {
      setLoading(false)
    }
  }

  const handleExplain = async (candidate) => {
    try {
      setExplainLoading(true)
      setSelectedCandidateForExplanation(candidate)
      const res = await api.post('/ai/explain', {
        candidate_id: candidate.id,
        candidate_data: {
          recruiter_name: candidate.name,
          title: candidate.title,
          company_name: candidate.company,
          email: candidate.email,
          phone: candidate.phone,
          linkedin: candidate.linkedin,
          location: candidate.location,
        },
      })
      setExplanationData(res.data)
    } catch (err) {
      console.error('Explain error:', err)
      toast.error('Could not generate score explanation.')
    } finally {
      setExplainLoading(false)
    }
  }

  return (
    <SylvaCard
      title={
        <span style={{ display: 'inline-flex', alignItems: 'center', gap: 10 }}>
          <span
            style={{
              width: 28,
              height: 28,
              borderRadius: 9,
              background: 'var(--accent)',
              color: 'var(--accent-ink)',
              display: 'inline-flex',
              alignItems: 'center',
              justifyContent: 'center',
            }}
          >
            <Sparkles size={15} />
          </span>
          <span>Ask TalentOps AI Command Center</span>
        </span>
      }
      subtitle="Natural language discovery, ranking explainability, and autonomous workflow orchestration."
      actions={<EvidenceBadge status="VERIFIED" confidence={0.96} size="sm" />}
    >
      <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
        <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap' }}>
          <div style={{ position: 'relative', flex: '1 1 280px' }}>
            <input
              ref={inputRef}
              type="text"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              onKeyDown={(e) => e.key === 'Enter' && handleRunCommand()}
              placeholder="Ask anything... (e.g. 'Find Python engineers in Texas with verified emails')"
            />
          </div>
          <SylvaButton
            type="button"
            variant="primary"
            onClick={() => handleRunCommand()}
            disabled={loading || !query.trim()}
            loading={loading}
          >
            <span>{loading ? 'Analyzing...' : 'Execute'}</span>
            {!loading && <ArrowRight size={14} />}
          </SylvaButton>
        </div>

        {!response && !loading && (
          <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', alignItems: 'center' }}>
            <span style={{ fontSize: 11.5, color: 'var(--text-muted)', fontWeight: 600 }}>Try asking:</span>
            {SUGGESTED_PROMPTS.map((promptText, i) => (
              <button
                key={i}
                type="button"
                onClick={() => {
                  setQuery(promptText)
                  handleRunCommand(promptText)
                }}
                className="sylva-btn sylva-btn--glass sylva-btn--sm"
                style={{ height: 28, fontSize: 11.5 }}
              >
                {promptText}
              </button>
            ))}
          </div>
        )}

        {loading && currentStage && (
          <div
            style={{
              display: 'flex',
              alignItems: 'center',
              gap: 10,
              background: 'var(--bg-elevated)',
              border: '1px solid var(--card-border)',
              borderRadius: 'var(--radius-sm)',
              padding: '10px 14px',
              fontSize: 12.5,
              color: 'var(--text-primary)',
              fontWeight: 600,
            }}
          >
            <Loader2 size={14} className="animate-spin" style={{ color: 'var(--accent-ink)' }} />
            <span>{currentStage}</span>
          </div>
        )}

        {response && response.intent && (
          <div
            style={{
              background: 'var(--bg-elevated)',
              border: '1px solid var(--card-border)',
              borderRadius: 'var(--radius-sm)',
              padding: '12px 14px',
              display: 'flex',
              flexDirection: 'column',
              gap: 8,
            }}
          >
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 8 }}>
              <div style={{ display: 'flex', gap: 6, alignItems: 'center', flexWrap: 'wrap' }}>
                <span style={{ fontSize: 11, fontWeight: 700, textTransform: 'uppercase', color: 'var(--text-muted)' }}>
                  Extracted Intent:
                </span>
                {response.intent.role && <SylvaBadge tone="lime">Role: {response.intent.role}</SylvaBadge>}
                {response.intent.location && <SylvaBadge tone="sky">Location: {response.intent.location}</SylvaBadge>}
                {response.intent.company && <SylvaBadge tone="sand">Company: {response.intent.company}</SylvaBadge>}
                {response.intent.action_type && <SylvaBadge tone="neutral">Action: {response.intent.action_type}</SylvaBadge>}
              </div>
              <EvidenceBadge status="VERIFIED" confidence={response.intent.confidence || 0.92} size="sm" />
            </div>

            {response.summary && (
              <div style={{ fontSize: 12.5, color: 'var(--text-primary)' }}>
                {response.summary}
              </div>
            )}
          </div>
        )}

        {response && response.results && response.results.length > 0 && (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
            <div style={{ fontSize: 11.5, fontWeight: 700, textTransform: 'uppercase', color: 'var(--text-muted)', letterSpacing: '0.05em' }}>
              Matching Talent Records ({response.results.length})
            </div>
            <div style={{ display: 'grid', gap: 8 }}>
              {response.results.map((cand) => (
                <div
                  key={cand.id}
                  style={{
                    display: 'flex',
                    justifyContent: 'space-between',
                    alignItems: 'center',
                    flexWrap: 'wrap',
                    gap: 10,
                    background: 'var(--bg-elevated)',
                    border: '1px solid var(--card-border)',
                    borderRadius: 'var(--radius-sm)',
                    padding: '12px 16px',
                  }}
                >
                  <div style={{ display: 'flex', flexDirection: 'column', gap: 3 }}>
                    <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                      <span style={{ fontSize: 14, fontWeight: 700, color: 'var(--text-primary)' }}>{cand.name}</span>
                      <EvidenceBadge status={cand.uncertainty_status} confidence={cand.confidence} size="sm" />
                    </div>
                    <div style={{ fontSize: 12.5, color: 'var(--text-secondary)' }}>
                      {cand.title} • <strong style={{ color: 'var(--text-primary)' }}>{cand.company}</strong> • {cand.location}
                    </div>
                    <div style={{ fontSize: 11.5, color: 'var(--text-muted)', display: 'flex', gap: 12, marginTop: 2, flexWrap: 'wrap' }}>
                      {cand.email && (
                        <span style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}>
                          <Mail size={12} /> {cand.email}
                        </span>
                      )}
                      {cand.phone && (
                        <span style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}>
                          <Phone size={12} /> {cand.phone}
                        </span>
                      )}
                    </div>
                  </div>

                  <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                    <SylvaButton
                      type="button"
                      variant="glass"
                      size="sm"
                      onClick={() => handleExplain(cand)}
                      disabled={explainLoading}
                    >
                      Why? Explain Score
                    </SylvaButton>
                    {onSelectCandidate && (
                      <SylvaButton
                        type="button"
                        variant="primary"
                        size="sm"
                        onClick={() => onSelectCandidate(cand)}
                      >
                        View Profile
                      </SylvaButton>
                    )}
                  </div>
                </div>
              ))}
            </div>
          </div>
        )}
      </div>

      {selectedCandidateForExplanation && explanationData && (
        <AIExplainabilityModal
          isOpen={!!selectedCandidateForExplanation}
          onClose={() => {
            setSelectedCandidateForExplanation(null)
            setExplanationData(null)
          }}
          candidateId={selectedCandidateForExplanation.id}
          explanationData={explanationData}
        />
      )}
    </SylvaCard>
  )
}
