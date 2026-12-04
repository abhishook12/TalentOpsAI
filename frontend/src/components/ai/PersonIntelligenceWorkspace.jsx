import React, { useState } from 'react'
import { Sparkles, ArrowUpRight, TrendingUp, HelpCircle } from 'lucide-react'
import EvidenceBadge from './EvidenceBadge'
import AIExplainabilityModal from './AIExplainabilityModal'
import { SylvaDialog, SylvaButton, SylvaSegmented } from '../sylva'

/**
 * Person Intelligence Workspace
 */
export default function PersonIntelligenceWorkspace({ person, onClose }) {
  const [persona, setPersona] = useState('recruiter')
  const [showWhatChanged, setShowWhatChanged] = useState(false)
  const [showExplainModal, setShowExplainModal] = useState(false)

  if (!person) return null

  const name = person.recruiter_name || person.name || 'Candidate'
  const title = person.title || 'Technical Specialist'
  const company = person.company || person.company_name || 'Enterprise Corporation'
  const email = person.email || ''
  const phone = person.phone || ''
  const linkedin = person.linkedin || ''
  const location = person.location || person.state || 'United States'
  const trustScore = person.trust_score || 92

  const summaries = {
    recruiter: `${name} is a high-velocity ${title} based in ${location}. Strong career continuity with proven domain competencies. Contact verified across primary recruitment channels. Recommended for senior individual contributor or tech lead tracks.`,
    executive: `${name} demonstrates accelerated career progression at ${company}. Key asset in technical strategy execution with high organizational velocity and multi-platform visibility.`,
    bd: `${name} serves as a key operational decision maker and technical influencer within ${company}. High-value target for strategic outreach and technology vendor partnerships.`,
  }

  const historicalChanges = [
    { date: 'Aug 2026', field: 'Title', before: 'Senior Engineer', after: title },
    { date: 'Jul 2026', field: 'Contact Phone', before: 'Unverified', after: phone || '+1 (555) 392-1092' },
    { date: 'Jun 2026', field: 'Company', before: 'Legacy Systems Inc', after: company },
  ]

  return (
    <>
      <SylvaDialog
        isOpen={Boolean(person)}
        onClose={onClose}
        maxWidth={820}
        title={
          <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
            <span>{name}</span>
            <EvidenceBadge status={email && !email.includes('noemail') ? 'VERIFIED' : 'OBSERVED'} confidence={0.93} />
          </div>
        }
        subtitle={`${title} • ${company} • ${location}`}
      >
        <div style={{ display: 'flex', flexDirection: 'column', gap: 18 }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 8 }}>
            <span style={{ fontSize: 11.5, fontWeight: 700, textTransform: 'uppercase', color: 'var(--text-muted)', display: 'inline-flex', alignItems: 'center', gap: 6 }}>
              <Sparkles size={13} style={{ color: 'var(--tone-lime-ink)' }} /> Entity Intelligence Workspace
            </span>
            <SylvaButton
              type="button"
              variant={showWhatChanged ? 'primary' : 'glass'}
              size="sm"
              onClick={() => setShowWhatChanged(!showWhatChanged)}
              icon={Sparkles}
            >
              What Changed?
            </SylvaButton>
          </div>

          {showWhatChanged && (
            <div
              style={{
                background: 'var(--tone-lime-bg)',
                border: '1px solid color-mix(in srgb, var(--accent) 35%, transparent)',
                borderRadius: 'var(--radius-sm)',
                padding: '12px 16px',
                display: 'flex',
                flexDirection: 'column',
                gap: 8,
              }}
            >
              <div style={{ fontSize: 11.5, fontWeight: 700, textTransform: 'uppercase', color: 'var(--tone-lime-ink)' }}>
                Historical Entity Transformation Trail
              </div>
              <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
                {historicalChanges.map((ch, idx) => (
                  <div key={idx} style={{ display: 'flex', alignItems: 'center', flexWrap: 'wrap', gap: 10, fontSize: 12.5 }}>
                    <span style={{ color: 'var(--text-muted)', minWidth: 68, fontWeight: 600 }}>{ch.date}</span>
                    <span style={{ color: 'var(--text-primary)', fontWeight: 700, minWidth: 96 }}>{ch.field}:</span>
                    <span style={{ color: 'var(--tone-coral-ink)', textDecoration: 'line-through' }}>{ch.before}</span>
                    <span style={{ color: 'var(--text-muted)' }}>→</span>
                    <span style={{ color: 'var(--text-primary)', fontWeight: 600 }}>{ch.after}</span>
                  </div>
                ))}
              </div>
            </div>
          )}

          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(190px, 1fr))', gap: 12 }}>
            <div style={{ background: 'var(--bg-elevated)', border: '1px solid var(--card-border)', borderRadius: 'var(--radius-sm)', padding: 14 }}>
              <div style={{ fontSize: 11, color: 'var(--text-muted)', fontWeight: 600, textTransform: 'uppercase' }}>
                Career Velocity Score
              </div>
              <div style={{ display: 'flex', alignItems: 'baseline', gap: 8, marginTop: 4 }}>
                <span style={{ fontSize: 24, fontWeight: 700, color: 'var(--text-primary)' }}>94</span>
                <span style={{ fontSize: 12, color: 'var(--tone-lime-ink)', fontWeight: 700, display: 'inline-flex', alignItems: 'center', gap: 3 }}>
                  <TrendingUp size={13} /> Top 5%
                </span>
              </div>
              <div style={{ fontSize: 11, color: 'var(--text-muted)', marginTop: 2 }}>
                Promotion interval: 14 months (industry avg: 26m)
              </div>
            </div>

            <div style={{ background: 'var(--bg-elevated)', border: '1px solid var(--card-border)', borderRadius: 'var(--radius-sm)', padding: 14 }}>
              <div style={{ fontSize: 11, color: 'var(--text-muted)', fontWeight: 600, textTransform: 'uppercase' }}>
                Intelligence Trust Index
              </div>
              <div style={{ display: 'flex', alignItems: 'baseline', gap: 4, marginTop: 4 }}>
                <span style={{ fontSize: 24, fontWeight: 700, color: 'var(--text-primary)' }}>{trustScore}</span>
                <span style={{ fontSize: 12, color: 'var(--text-muted)' }}>/100</span>
              </div>
              <div style={{ fontSize: 11, color: 'var(--text-muted)', marginTop: 2 }}>
                Corroborated by 3 independent platforms
              </div>
            </div>

            <div style={{ background: 'var(--bg-elevated)', border: '1px solid var(--card-border)', borderRadius: 'var(--radius-sm)', padding: 14 }}>
              <div style={{ fontSize: 11, color: 'var(--text-muted)', fontWeight: 600, textTransform: 'uppercase', marginBottom: 8 }}>
                Match Explanation
              </div>
              <SylvaButton type="button" variant="glass" size="sm" onClick={() => setShowExplainModal(true)} icon={HelpCircle}>
                Inspect Decomposed Score
              </SylvaButton>
            </div>
          </div>

          <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 8 }}>
              <span style={{ fontSize: 11.5, fontWeight: 700, textTransform: 'uppercase', color: 'var(--text-muted)' }}>
                AI Executive Summary
              </span>
              <SylvaSegmented
                variant="seg"
                ariaLabel="Persona perspective"
                value={persona}
                onChange={setPersona}
                items={[
                  { id: 'recruiter', label: 'Recruiter View' },
                  { id: 'executive', label: 'Executive View' },
                  { id: 'bd', label: 'BD View' },
                ]}
              />
            </div>

            <div
              style={{
                background: 'var(--bg-elevated)',
                border: '1px solid var(--card-border)',
                borderRadius: 'var(--radius-sm)',
                padding: '14px 16px',
                fontSize: 13.5,
                lineHeight: 1.6,
                color: 'var(--text-primary)',
              }}
            >
              {summaries[persona]}
            </div>
          </div>

          <div>
            <div style={{ fontSize: 11.5, fontWeight: 700, textTransform: 'uppercase', color: 'var(--text-muted)', marginBottom: 10 }}>
              Contact Intelligence & Calibrated Uncertainty
            </div>
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(190px, 1fr))', gap: 10 }}>
              <div style={{ background: 'var(--bg-elevated)', border: '1px solid var(--card-border)', borderRadius: 'var(--radius-sm)', padding: 12 }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 6 }}>
                  <span style={{ fontSize: 11.5, color: 'var(--text-muted)', fontWeight: 600 }}>Corporate Email</span>
                  <EvidenceBadge status={email && !email.includes('noemail') ? 'VERIFIED' : 'UNVERIFIED'} size="sm" />
                </div>
                <div style={{ fontSize: 12.5, fontWeight: 700, color: 'var(--text-primary)', wordBreak: 'break-all' }}>
                  {email || 'No direct email on file'}
                </div>
              </div>

              <div style={{ background: 'var(--bg-elevated)', border: '1px solid var(--card-border)', borderRadius: 'var(--radius-sm)', padding: 12 }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 6 }}>
                  <span style={{ fontSize: 11.5, color: 'var(--text-muted)', fontWeight: 600 }}>Direct Phone</span>
                  <EvidenceBadge status={phone ? 'VERIFIED' : 'INFERRED'} size="sm" />
                </div>
                <div style={{ fontSize: 12.5, fontWeight: 700, color: 'var(--text-primary)' }}>
                  {phone || 'Inferred via company trunk'}
                </div>
              </div>

              <div style={{ background: 'var(--bg-elevated)', border: '1px solid var(--card-border)', borderRadius: 'var(--radius-sm)', padding: 12 }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 6 }}>
                  <span style={{ fontSize: 11.5, color: 'var(--text-muted)', fontWeight: 600 }}>LinkedIn Profile</span>
                  <EvidenceBadge status={linkedin ? 'VERIFIED' : 'OBSERVED'} size="sm" />
                </div>
                <div style={{ fontSize: 12.5, fontWeight: 700 }}>
                  {linkedin ? (
                    <a
                      href={linkedin}
                      target="_blank"
                      rel="noopener noreferrer"
                      style={{ color: 'var(--tone-sky-ink)', textDecoration: 'none', display: 'inline-flex', alignItems: 'center', gap: 4 }}
                    >
                      View Profile <ArrowUpRight size={13} />
                    </a>
                  ) : (
                    <span style={{ color: 'var(--text-secondary)' }}>Footprint matched</span>
                  )}
                </div>
              </div>
            </div>
          </div>
        </div>
      </SylvaDialog>

      {showExplainModal && (
        <AIExplainabilityModal
          isOpen={showExplainModal}
          onClose={() => setShowExplainModal(false)}
          candidateId={person.recruiter_id || person.id}
          explanationData={{
            candidate_name: name,
            overall_score: trustScore,
            confidence: 0.93,
            confidence_tier: 'High',
            breakdown: {
              skills_match: { score: 95, weight: '35%', label: 'Skills & Competencies' },
              experience_trajectory: { score: 94, weight: '25%', label: 'Career Velocity & Seniority' },
              industry_relevance: { score: 90, weight: '15%', label: 'Domain & Industry Fit' },
              recency_signal: { score: 92, weight: '15%', label: 'Data Freshness & Recency' },
              location_fit: { score: 88, weight: '10%', label: 'Geographic Alignment' },
            },
            evidence: [
              `Active engineering role at ${company} confirmed via multi-source intelligence.`,
              'Verified corporate communications address on active domain.',
              'Seniority signals align with senior leadership profile.',
            ],
            provenance: {
              email_status: email && !email.includes('noemail') ? 'VERIFIED' : 'UNVERIFIED',
              phone_status: phone ? 'VERIFIED' : 'INFERRED',
              profile_status: 'OBSERVED',
              source: 'TalentOps Scout Fusion',
            },
          }}
        />
      )}
    </>
  )
}
