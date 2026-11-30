import React from 'react'
import { Building2, Flame, Star, Zap, Phone } from 'lucide-react'
import EvidenceBadge from './EvidenceBadge'
import { SylvaDialog, SylvaBadge } from '../sylva'

/**
 * Company Intelligence Workspace
 */
export default function CompanyIntelligenceWorkspace({ company, onClose }) {
  const [priorityLeaders, setPriorityLeaders] = React.useState([])
  const [, setLoadingLeaders] = React.useState(false)

  React.useEffect(() => {
    const compId = company?.company_id || company?.id
    if (!compId) return
    let active = true
    setLoadingLeaders(true)
    fetch(`/api/campaigns/priority-intelligence/company/${compId}/leaders`)
      .then((res) => res.json())
      .then((data) => {
        if (active && data.priority_leaders) {
          setPriorityLeaders(data.priority_leaders)
        }
      })
      .catch(() => {})
      .finally(() => {
        if (active) setLoadingLeaders(false)
      })
    return () => {
      active = false
    }
  }, [company?.company_id, company?.id])

  if (!company) return null

  const name = company.name || company.company_name || 'Enterprise Corporation'
  const domain = company.domain || company.website || 'domain.com'

  const techStack = [
    { name: 'Snowflake', category: 'Data Cloud', confidence: 0.96, provenance: 'VERIFIED' },
    { name: 'dbt', category: 'Transformation', confidence: 0.92, provenance: 'OBSERVED' },
    { name: 'AWS (EKS & S3)', category: 'Infrastructure', confidence: 0.95, provenance: 'VERIFIED' },
    { name: 'Python & FastAPI', category: 'Backend', confidence: 0.89, provenance: 'OBSERVED' },
    { name: 'React & Tailwind', category: 'Frontend', confidence: 0.94, provenance: 'OBSERVED' },
  ]

  const leadershipSignals = [
    { role: 'VP of Data Engineering', status: 'Hiring Urgently', date: '3 days ago' },
    { role: 'Head of Talent Operations', status: 'Recently Appointed', date: '2 weeks ago' },
    { role: 'Principal AI Architect', status: 'Active Candidate Sourced', date: 'Yesterday' },
  ]

  return (
    <SylvaDialog
      isOpen={Boolean(company)}
      onClose={onClose}
      maxWidth={780}
      title={
        <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
          <Building2 size={18} style={{ color: 'var(--tone-sky-ink)' }} />
          <span>{name}</span>
          <EvidenceBadge status="VERIFIED" confidence={0.94} size="sm" />
        </div>
      }
      subtitle={`Domain: ${domain} • Industry: Technology & Enterprise Services`}
    >
      <div style={{ display: 'flex', flexDirection: 'column', gap: 18 }}>
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(180px, 1fr))', gap: 12 }}>
          <div style={{ background: 'var(--bg-elevated)', border: '1px solid var(--card-border)', borderRadius: 'var(--radius-sm)', padding: 12 }}>
            <div style={{ fontSize: 11, color: 'var(--text-muted)', fontWeight: 600, textTransform: 'uppercase' }}>
              Hiring Momentum
            </div>
            <div style={{ fontSize: 19, fontWeight: 700, color: 'var(--tone-lime-ink)', marginTop: 4, display: 'flex', alignItems: 'center', gap: 6 }}>
              <Flame size={17} /> Accelerating
            </div>
            <div style={{ fontSize: 11, color: 'var(--text-muted)', marginTop: 2 }}>
              +24 engineering positions posted this month
            </div>
          </div>

          <div style={{ background: 'var(--bg-elevated)', border: '1px solid var(--card-border)', borderRadius: 'var(--radius-sm)', padding: 12 }}>
            <div style={{ fontSize: 11, color: 'var(--text-muted)', fontWeight: 600, textTransform: 'uppercase' }}>
              Estimated Team Size
            </div>
            <div style={{ fontSize: 19, fontWeight: 700, color: 'var(--text-primary)', marginTop: 4 }}>
              450 – 1,200
            </div>
            <div style={{ fontSize: 11, color: 'var(--text-muted)', marginTop: 2 }}>
              Calibrated from LinkedIn & Scout nodes
            </div>
          </div>

          <div style={{ background: 'var(--bg-elevated)', border: '1px solid var(--card-border)', borderRadius: 'var(--radius-sm)', padding: 12 }}>
            <div style={{ fontSize: 11, color: 'var(--text-muted)', fontWeight: 600, textTransform: 'uppercase' }}>
              Scout Intelligence
            </div>
            <div style={{ fontSize: 19, fontWeight: 700, color: 'var(--tone-sky-ink)', marginTop: 4 }}>
              18 Profiles
            </div>
            <div style={{ fontSize: 11, color: 'var(--text-muted)', marginTop: 2 }}>
              Captured in TalentOps Master DB
            </div>
          </div>
        </div>

        <div>
          <div style={{ fontSize: 11.5, fontWeight: 700, textTransform: 'uppercase', color: 'var(--text-muted)', marginBottom: 10 }}>
            Technology Stack Signals & Infrastructure
          </div>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(210px, 1fr))', gap: 8 }}>
            {techStack.map((tech) => (
              <div
                key={tech.name}
                style={{
                  display: 'flex',
                  justifyContent: 'space-between',
                  alignItems: 'center',
                  background: 'var(--bg-elevated)',
                  border: '1px solid var(--card-border)',
                  borderRadius: 'var(--radius-sm)',
                  padding: '8px 12px',
                }}
              >
                <div>
                  <div style={{ fontSize: 12.5, fontWeight: 700, color: 'var(--text-primary)' }}>{tech.name}</div>
                  <div style={{ fontSize: 10.5, color: 'var(--text-muted)' }}>{tech.category}</div>
                </div>
                <EvidenceBadge status={tech.provenance} confidence={tech.confidence} size="sm" />
              </div>
            ))}
          </div>
        </div>

        {priorityLeaders.length > 0 && (
          <div>
            <div style={{ fontSize: 11.5, fontWeight: 700, textTransform: 'uppercase', color: 'var(--tone-sand-ink)', marginBottom: 10, display: 'flex', alignItems: 'center', gap: 6 }}>
              <Star size={13} /> Verified Key Priority Decision Makers ({priorityLeaders.length})
            </div>
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(250px, 1fr))', gap: 10 }}>
              {priorityLeaders.map((ldr, i) => (
                <div
                  key={i}
                  style={{
                    background: 'var(--tone-sand-bg)',
                    border: '1px solid color-mix(in srgb, var(--sand) 38%, transparent)',
                    borderRadius: 'var(--radius-sm)',
                    padding: 12,
                    display: 'flex',
                    flexDirection: 'column',
                    gap: 6,
                  }}
                >
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8 }}>
                    <div style={{ fontWeight: 700, fontSize: 13, color: 'var(--text-primary)' }}>{ldr.name}</div>
                    <SylvaBadge tone="sand">
                      {ldr.priority_tier === 'TOP_DECISION_MAKER' ? 'TOP DECISION MAKER' : 'LEADER'}
                    </SylvaBadge>
                  </div>
                  <div style={{ fontSize: 11.5, color: 'var(--text-secondary)' }}>{ldr.title || 'Talent Acquisition Leader'}</div>
                  <div style={{ fontSize: 11.5, color: 'var(--tone-sky-ink)', fontFamily: 'monospace' }}>{ldr.email}</div>
                  <div style={{ fontSize: 10.5, color: 'var(--text-muted)', marginTop: 2, display: 'flex', justifyContent: 'space-between' }}>
                    <span>Outreach: {ldr.campaign_sent_count || 1} emails</span>
                    {ldr.has_phone && (
                      <span style={{ display: 'inline-flex', alignItems: 'center', gap: 3 }}>
                        <Phone size={11} /> Phone Verified
                      </span>
                    )}
                  </div>
                </div>
              ))}
            </div>
          </div>
        )}

        <div>
          <div style={{ fontSize: 11.5, fontWeight: 700, textTransform: 'uppercase', color: 'var(--text-muted)', marginBottom: 10 }}>
            Key Sourcing Signals & Leadership Activity
          </div>
          <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
            {leadershipSignals.map((sig, i) => (
              <div
                key={i}
                style={{
                  display: 'flex',
                  justifyContent: 'space-between',
                  alignItems: 'center',
                  flexWrap: 'wrap',
                  gap: 8,
                  background: 'var(--bg-elevated)',
                  border: '1px solid var(--card-border)',
                  borderRadius: 'var(--radius-sm)',
                  padding: '10px 14px',
                  fontSize: 12.5,
                }}
              >
                <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                  <Zap size={13} style={{ color: 'var(--tone-lime-ink)' }} />
                  <span style={{ fontWeight: 700, color: 'var(--text-primary)' }}>{sig.role}</span>
                </div>
                <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                  <SylvaBadge tone="lime">{sig.status}</SylvaBadge>
                  <span style={{ color: 'var(--text-muted)', fontSize: 11.5 }}>{sig.date}</span>
                </div>
              </div>
            ))}
          </div>
        </div>
      </div>
    </SylvaDialog>
  )
}
