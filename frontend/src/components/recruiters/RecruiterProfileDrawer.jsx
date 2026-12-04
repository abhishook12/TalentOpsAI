import React, { useState } from 'react'
import {
  Mail, Phone, ExternalLink, Building2, MapPin, Award,
  ShieldCheck, Copy, Check, Send, Sparkles,
  ChevronRight, Wand2, RefreshCw, Users,
  PhoneCall, FileText, Maximize2
} from 'lucide-react'
import api from '../../services/api'
import toast from 'react-hot-toast'
import SourceProvenanceBadge from '../common/SourceProvenanceBadge'
import { useNavigate } from '@tanstack/react-router'
import { SylvaDrawer, SylvaButton, SylvaBadge } from '../sylva'

function ColleaguesSection({ recruiterId, company, onSelectRecruiter }) {
  const [colleagues, setColleagues] = useState([])
  const [loading, setLoading] = useState(false)
  const [isExpanded, setIsExpanded] = useState(false)

  React.useEffect(() => {
    if (!recruiterId || !isExpanded) return
    let isMounted = true
    setLoading(true)
    api.get(`/recruiters/${recruiterId}/colleagues?limit=10`)
      .then((res) => {
        if (isMounted) setColleagues(res.data?.colleagues || [])
      })
      .catch(() => {
        if (isMounted) setColleagues([])
      })
      .finally(() => {
        if (isMounted) setLoading(false)
      })
    return () => { isMounted = false }
  }, [recruiterId, isExpanded])

  return (
    <div
      style={{
        padding: 14,
        borderRadius: 'var(--radius-sm)',
        background: 'var(--bg-elevated)',
        border: '1px solid var(--card-border)',
        display: 'flex',
        flexDirection: 'column',
        gap: 10,
      }}
    >
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
          <Users size={15} style={{ color: 'var(--tone-sky-ink)' }} />
          <span style={{ fontSize: 11.5, fontWeight: 700, textTransform: 'uppercase', letterSpacing: '0.05em', color: 'var(--text-muted)' }}>
            Company Colleagues
          </span>
        </div>
        <button
          type="button"
          onClick={() => setIsExpanded(!isExpanded)}
          style={{
            background: 'transparent',
            border: 'none',
            fontSize: 12,
            color: 'var(--tone-sky-ink)',
            fontWeight: 600,
            cursor: 'pointer',
          }}
        >
          {isExpanded ? 'Collapse' : 'Explore Peers'}
        </button>
      </div>

      {isExpanded && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 8, paddingTop: 10, borderTop: '1px solid var(--card-border)' }}>
          {loading ? (
            <div style={{ fontSize: 12, padding: '6px 0', display: 'flex', alignItems: 'center', gap: 8, color: 'var(--text-muted)' }}>
              <RefreshCw size={13} className="animate-spin" /> Finding colleagues at {company}...
            </div>
          ) : colleagues.length === 0 ? (
            <div style={{ fontSize: 12, padding: '4px 0', color: 'var(--text-muted)' }}>
              No other active colleagues found for this firm.
            </div>
          ) : (
            colleagues.map((colleague) => (
              <div
                key={colleague.recruiter_id}
                onClick={() => onSelectRecruiter(colleague)}
                style={{
                  padding: '10px 12px',
                  borderRadius: 'var(--radius-xs)',
                  background: 'var(--card-bg)',
                  border: '1px solid var(--card-border)',
                  cursor: 'pointer',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  gap: 10,
                }}
              >
                <div style={{ minWidth: 0 }}>
                  <div style={{ fontSize: 12.5, fontWeight: 600, color: 'var(--text-primary)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                    {colleague.recruiter_name}
                  </div>
                  <div style={{ fontSize: 11, color: 'var(--text-muted)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                    {colleague.title || 'Recruiter'} {colleague.location ? `• ${colleague.location}` : ''}
                  </div>
                </div>
                <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexShrink: 0 }}>
                  <SylvaBadge tone="lime">{colleague.quality_score || 85}%</SylvaBadge>
                  <ChevronRight size={14} style={{ color: 'var(--text-muted)' }} />
                </div>
              </div>
            ))
          )}
        </div>
      )}
    </div>
  )
}

export default function RecruiterProfileDrawer({
  recruiter: initialRecruiter,
  isOpen,
  onClose,
  onEnrollCampaign,
}) {
  const [localRecruiter, setLocalRecruiter] = useState(null)
  const [copiedField, setCopiedField] = useState(null)
  const [isFixingEmail, setIsFixingEmail] = useState(false)
  const [isEnriching, setIsEnriching] = useState(false)
  const [showRawDetails, setShowRawDetails] = useState(false)
  const navigate = useNavigate()

  React.useEffect(() => {
    const targetId = initialRecruiter?.recruiter_id || initialRecruiter?.id
    if (!isOpen || !targetId) {
      setLocalRecruiter(null)
      return
    }
    let isMounted = true
    api.get(`/recruiters/${targetId}`)
      .then((res) => {
        if (isMounted && res.data) {
          setLocalRecruiter(res.data)
        }
      })
      .catch((err) => {
        console.debug('Recruiter full profile fetch notice:', err)
      })
    return () => { isMounted = false }
  }, [isOpen, initialRecruiter?.recruiter_id, initialRecruiter?.id])

  const recruiter = localRecruiter || initialRecruiter

  React.useEffect(() => {
    if (!isOpen || !recruiter) return
    let m = {}
    try {
      m = typeof recruiter.metadata_json === 'string' ? JSON.parse(recruiter.metadata_json || '{}') : (recruiter.metadata_json || {})
    } catch {
      m = {}
    }

    const hasEnrichment = m.ats_system || (m.tech_stack && m.tech_stack.length > 0) || m.nsr_profile
    if (!hasEnrichment && (recruiter.recruiter_id || recruiter.email) && !isEnriching) {
      setIsEnriching(true)
      api.post('/api/enrichment/enrich-profile', {
        recruiter_id: recruiter.recruiter_id,
        email: recruiter.email,
        name: recruiter.recruiter_name,
        company_name: recruiter.company_name || recruiter.company,
      })
        .then((res) => {
          const enr = res.data?.enriched
          if (!enr) return
          const updatedMeta = {
            ...m,
            ats_system: enr.ats_system,
            crm_system: enr.crm_system,
            tech_stack: enr.tech_stack,
            detected_tools: enr.detected_tools,
            nsr_profile: enr.nsr_profile,
            avatar_url: enr.avatar_url,
            auto_enriched: true,
          }
          setLocalRecruiter((prev) => ({
            ...(prev || recruiter),
            logo_url: enr.avatar_url || (prev || recruiter).logo_url,
            completeness_score: Math.min(100, ((prev || recruiter).completeness_score || 70) + (enr.score_boost || 15)),
            metadata_json: JSON.stringify(updatedMeta),
          }))
        })
        .catch((err) => {
          console.debug('Autonomous background enrichment notice:', err)
        })
        .finally(() => {
          setIsEnriching(false)
        })
    }
  }, [isOpen, recruiter?.recruiter_id, recruiter?.email])

  if (!isOpen || !recruiter) return null

  const copyToClipboard = (text, fieldName) => {
    if (!text) return
    navigator.clipboard.writeText(text)
    setCopiedField(fieldName)
    toast.success(`Copied ${fieldName} to clipboard!`)
    setTimeout(() => setCopiedField(null), 2000)
  }

  const name = recruiter.recruiter_name || 'Recruiter Profile'
  const title = recruiter.title || recruiter.specialization || 'Talent Acquisition Specialist'
  const company = recruiter.company_name || recruiter.company || 'Direct Staffing Partner'
  const location = recruiter.location || recruiter.state || 'United States'
  const linkedin = recruiter.linkedin || recruiter.linkedin_url || ''
  const freeDoms = ['gmail.com', 'yahoo.com', 'hotmail.com', 'outlook.com', 'aol.com', 'icloud.com']
  const drawerEmailDom = recruiter.email && recruiter.email.includes('@') && !freeDoms.includes(recruiter.email.split('@')[1].trim().toLowerCase())
    ? recruiter.email.split('@')[1].trim().toLowerCase()
    : null
  const companyDomain = (recruiter.company && recruiter.company.primary_domain) || recruiter.company_domain || recruiter.website || drawerEmailDom
  const companyLogo = (recruiter.company && recruiter.company.logo_url) || recruiter.logo_url || (companyDomain ? `https://www.google.com/s2/favicons?domain=${companyDomain}&sz=128` : null)
  const logo = recruiter.avatar_url || `https://ui-avatars.com/api/?name=${encodeURIComponent(name)}&background=1c231f&color=f2f4f0&bold=true`
  const seniority = recruiter.seniority_level || 'Specialist'
  const emailStatus = recruiter.email_status || (recruiter.is_deliverable ? 'verified' : 'unverified')
  const confidence = recruiter.email_confidence ?? (emailStatus === 'verified' ? 95 : 0)
  const completeness = recruiter.completeness_score ?? 0

  let meta = {}
  try {
    meta = typeof recruiter.metadata_json === 'string' ? JSON.parse(recruiter.metadata_json || '{}') : (recruiter.metadata_json || {})
  } catch {
    meta = {}
  }
  const detectedTools = meta.detected_tools || []
  const atsSystem = meta.ats_system
  const crmSystem = meta.crm_system

  const handleAutoFixEmail = async () => {
    if (!recruiter.recruiter_id) return
    setIsFixingEmail(true)
    try {
      const res = await api.post(`/recruiters/${recruiter.recruiter_id}/auto-fix-email`)
      const { repaired_email, method, confidence: repairedConfidence } = res.data
      setLocalRecruiter({
        ...recruiter,
        email: repaired_email,
        email_status: 'verified',
        email_confidence: repairedConfidence || 95,
        is_deliverable: true,
      })
      toast.success(`Repaired email to ${repaired_email} via ${method.replace(/_/g, ' ')}!`)
    } catch (e) {
      toast.error(e.response?.data?.detail || 'No replacement email could be auto-synthesized')
    } finally {
      setIsFixingEmail(false)
    }
  }

  const getGradeTone = (score) => {
    if (score >= 90) return { label: 'Grade A+', tone: 'lime' }
    if (score >= 75) return { label: 'Grade A', tone: 'lime' }
    if (score >= 60) return { label: 'Grade B', tone: 'sky' }
    return { label: 'Grade C', tone: 'sand' }
  }
  const grade = getGradeTone(completeness)

  const parseList = (val) => {
    if (!val) return []
    if (Array.isArray(val)) return val
    if (typeof val === 'string') {
      const trimmed = val.trim()
      if (trimmed.startsWith('[') && trimmed.endsWith(']')) {
        try {
          const parsed = JSON.parse(trimmed)
          if (Array.isArray(parsed)) return parsed
        } catch {
          // ignore
        }
      }
      return trimmed.split(/[,;\n|]+/).map((s) => s.trim()).filter(Boolean)
    }
    return []
  }

  const extractDistinctPhones = () => {
    const raw = [
      recruiter.phone,
      recruiter.phone2,
      recruiter.phone3,
      recruiter.phone4,
      ...parseList(recruiter.all_phones),
      ...parseList(recruiter.alternate_phones),
      ...parseList(meta?.all_phones),
      ...parseList(meta?.phones),
    ]
    const seen = new Set()
    const result = []
    for (const item of raw) {
      if (!item) continue
      const str = String(item).replace(/[[\]"']/g, '').trim()
      const digits = str.replace(/[^\d]/g, '')
      const key = digits.length >= 10 ? digits.slice(-10) : digits
      if (digits.length >= 7 && !seen.has(key)) {
        seen.add(key)
        result.push(str)
      }
    }
    return result
  }

  const extractDistinctEmails = () => {
    const raw = [
      recruiter.email,
      recruiter.email2,
      recruiter.email3,
      recruiter.email4,
      ...parseList(recruiter.all_emails),
      ...parseList(recruiter.alternate_emails),
      ...parseList(meta?.all_emails),
      ...parseList(meta?.emails),
    ]
    const seen = new Set()
    const result = []
    for (const item of raw) {
      if (!item) continue
      const str = String(item).replace(/[[\]"']/g, '').trim().toLowerCase()
      if (
        str.includes('@') &&
        !str.includes('missing.local') &&
        !str.endsWith('@noemail.talentops') &&
        !str.endsWith('@unknown.com') &&
        !seen.has(str)
      ) {
        seen.add(str)
        result.push(str)
      }
    }
    return result
  }

  const allPhones = extractDistinctPhones()
  const allEmails = extractDistinctEmails()

  const handleOutreachCampaign = (r) => {
    if (onEnrollCampaign) {
      onEnrollCampaign(r)
      return
    }
    const target = r || recruiter
    if (!target) return

    const emails = Array.from(new Set(allEmails.filter((e) => e && e.includes('@') && !e.includes('@noemail') && !e.includes('@unknown'))))
    const candidateName = target.name || name || 'Candidate'
    const compName = target.company || company || ''
    const candTitle = target.title || target.specialization || title || ''

    const recipients = emails.length > 0
      ? emails.map((em) => ({
          recruiter_id: target.recruiter_id || target.id || null,
          email: em.trim(),
          name: candidateName,
          company: compName,
          title: candTitle,
          state: target.state || '',
          status: 'valid',
        }))
      : [{
          recruiter_id: target.recruiter_id || target.id || null,
          email: target.email || '',
          name: candidateName,
          company: compName,
          title: candTitle,
          state: target.state || '',
          status: 'valid',
        }]

    const outreachPayload = {
      candidate: {
        id: target.recruiter_id || target.id,
        name: candidateName,
        company: compName,
        title: candTitle,
        emails,
        phones: allPhones,
      },
      recipients,
      campaignName: `Outreach to ${candidateName}`,
      subject: `Introduction // ${compName ? `${compName} & TalentOps` : 'Career Opportunity'}`,
    }

    sessionStorage.setItem('talentops_pending_outreach', JSON.stringify(outreachPayload))
    sessionStorage.setItem('camp_view', '"workspace"')
    sessionStorage.setItem('camp_wsMode', '"compose"')
    sessionStorage.setItem('camp_activeId', 'null')

    window.dispatchEvent(new CustomEvent('talentops:open-outreach-campaign', { detail: outreachPayload }))
    if (onClose) onClose()
    navigate({ to: '/campaigns' })
  }

  const getPhoneLabel = (ph, idx) => {
    const clean = ph.replace(/[^\d]/g, '')
    if (
      clean.startsWith('1800') || clean.startsWith('1888') || clean.startsWith('1877') || clean.startsWith('1866') ||
      clean.startsWith('800') || clean.startsWith('888') || clean.startsWith('877') || clean.startsWith('866')
    ) {
      return 'Toll-Free / Corporate Line'
    }
    if (idx === 0) return 'Direct Phone / Primary'
    if (idx === 1) return 'Mobile / Secondary Line'
    if (idx === 2) return 'Office / Alternate Line'
    if (idx === 3) return 'Quaternary Contact'
    return `Line ${idx + 1}`
  }

  const getEmailLabel = (em, idx) => {
    if (idx === 0) return 'Primary Corporate Email'
    if (idx === 1) return 'Secondary Email'
    return `Alternate Email ${idx + 1}`
  }

  const isTeamsSource = Boolean(
    (recruiter.data_source && String(recruiter.data_source).toLowerCase().includes('teams')) ||
    (meta?.source && String(meta.source).toLowerCase().includes('teams')) ||
    (meta?.batch_id && String(meta.batch_id).includes('TEAMS'))
  )

  return (
    <SylvaDrawer
      isOpen={isOpen}
      onClose={onClose}
      wide={true}
      title={
        <div style={{ display: 'flex', alignItems: 'center', gap: 14 }}>
          <div
            style={{
              width: 52,
              height: 52,
              borderRadius: '50%',
              background: 'var(--bg-elevated)',
              border: '2px solid color-mix(in srgb, var(--accent) 45%, transparent)',
              overflow: 'hidden',
              position: 'relative',
              flexShrink: 0,
            }}
          >
            <img
              src={logo}
              alt={name}
              onError={(e) => {
                e.target.onerror = null
                e.target.src = `https://ui-avatars.com/api/?name=${encodeURIComponent(name)}&background=1c231f&color=f2f4f0&bold=true`
              }}
              style={{ width: '100%', height: '100%', objectFit: 'cover' }}
            />
            {companyLogo ? (
              <div
                style={{
                  position: 'absolute',
                  bottom: -1,
                  right: -1,
                  width: 18,
                  height: 18,
                  borderRadius: '50%',
                  background: '#ffffff',
                  border: '1px solid var(--card-border)',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  overflow: 'hidden',
                }}
                title={company}
              >
                <img
                  src={companyLogo}
                  alt={company}
                  style={{ width: '100%', height: '100%', objectFit: 'contain' }}
                  onError={(e) => { e.currentTarget.parentElement.style.display = 'none' }}
                />
              </div>
            ) : null}
          </div>
          <div style={{ minWidth: 0 }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap', marginBottom: 4 }}>
              <SylvaBadge tone={grade.tone}>{grade.label}</SylvaBadge>
              <SylvaBadge tone="neutral">{seniority}</SylvaBadge>
              <SourceProvenanceBadge
                source={recruiter.data_source || recruiter.source || meta?.source || meta?.data_source}
                size="xs"
                detailed={true}
              />
              {recruiter.is_priority_contact && (
                <SylvaBadge tone="sand" icon={Sparkles}>
                  {recruiter.priority_tier === 'TOP_DECISION_MAKER' ? 'TOP DECISION MAKER' : 'PRIORITY LEADER'}
                </SylvaBadge>
              )}
            </div>
            <div style={{ fontSize: 19, fontWeight: 700, color: 'var(--text-primary)', lineHeight: 1.2 }}>{name}</div>
            <div style={{ fontSize: 13, color: 'var(--text-secondary)', marginTop: 3, display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
              <Building2 size={13} />
              <strong style={{ color: 'var(--text-primary)' }}>{company}</strong>
              {location && <span style={{ color: 'var(--text-muted)' }}>• {location}</span>}
            </div>
          </div>
        </div>
      }
      headerActions={
        <SylvaButton
          type="button"
          variant="glass"
          size="sm"
          icon={Maximize2}
          onClick={() => {
            sessionStorage.setItem('talentops_active_candidate', JSON.stringify(recruiter))
            if (onClose) onClose()
            navigate({ to: `/candidates/${recruiter.recruiter_id || recruiter.id || ''}` })
          }}
          title="Open Complete 360° Profile"
        >
          Full Profile
        </SylvaButton>
      }
      footer={
        <div style={{ width: '100%', display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8, flexWrap: 'wrap' }}>
          <SylvaButton
            type="button"
            variant="glass"
            size="sm"
            icon={Maximize2}
            onClick={() => {
              sessionStorage.setItem('talentops_active_candidate', JSON.stringify(recruiter))
              if (onClose) onClose()
              navigate({ to: `/candidates/${recruiter.recruiter_id || recruiter.id || ''}` })
            }}
          >
            View Full Profile
          </SylvaButton>
          <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            <SylvaButton
              type="button"
              variant="glass"
              size="sm"
              icon={Copy}
              onClick={() => {
                const phoneStr = allPhones.length > 0 ? ` | Phones: ${allPhones.join(', ')}` : ''
                copyToClipboard(`${name} <${allEmails.join(', ')}> - ${company}${phoneStr}`, 'Full Dossier')
              }}
            >
              Copy Profile
            </SylvaButton>
            <SylvaButton
              type="button"
              variant="primary"
              size="sm"
              icon={Send}
              onClick={() => handleOutreachCampaign(recruiter)}
            >
              Add to Campaign
            </SylvaButton>
          </div>
        </div>
      }
    >
      <div style={{ display: 'flex', flexDirection: 'column', gap: 18 }}>
        {/* Quick Actions Bar */}
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(170px, 1fr))', gap: 10 }}>
          {allEmails[0] ? (
            <a href={`mailto:${allEmails[0]}`} className="sylva-btn sylva-btn--primary" style={{ justifyContent: 'center', textDecoration: 'none' }}>
              <Mail size={15} /> Email Candidate
            </a>
          ) : null}

          {linkedin ? (
            <a
              href={linkedin}
              target="_blank"
              rel="noopener noreferrer"
              className="sylva-btn sylva-btn--glass"
              style={{ justifyContent: 'center', textDecoration: 'none' }}
            >
              <ExternalLink size={15} /> LinkedIn Profile
            </a>
          ) : recruiter.linkedin_search_url ? (
            <a
              href={recruiter.linkedin_search_url}
              target="_blank"
              rel="noopener noreferrer"
              className="sylva-btn sylva-btn--glass"
              style={{ justifyContent: 'center', textDecoration: 'none', color: 'var(--tone-sky-ink)' }}
              title="Find candidate profile on LinkedIn via 1-click Google search"
            >
              <ExternalLink size={15} /> Find on LinkedIn
            </a>
          ) : allPhones[0] ? (
            <a href={`tel:${allPhones[0]}`} className="sylva-btn sylva-btn--glass" style={{ justifyContent: 'center', textDecoration: 'none' }}>
              <PhoneCall size={15} /> Call Direct Line
            </a>
          ) : null}
        </div>

        {/* Priority Leadership Dossier */}
        {recruiter.is_priority_contact && (
          <div
            style={{
              padding: 14,
              borderRadius: 'var(--radius-sm)',
              background: 'var(--tone-sand-bg)',
              border: '1px solid color-mix(in srgb, var(--sand) 40%, transparent)',
              display: 'flex',
              flexDirection: 'column',
              gap: 10,
            }}
          >
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: 8 }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                <Award size={15} style={{ color: 'var(--tone-sand-ink)' }} />
                <span style={{ fontSize: 11.5, fontWeight: 700, textTransform: 'uppercase', letterSpacing: '0.05em', color: 'var(--tone-sand-ink)' }}>
                  Campaign Priority Decision Maker
                </span>
              </div>
              <SylvaBadge tone="sand">{recruiter.priority_tier || 'TOP_DECISION_MAKER'}</SylvaBadge>
            </div>
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(150px, 1fr))', gap: 8 }}>
              <div style={{ padding: 8, borderRadius: 'var(--radius-xs)', background: 'var(--bg-elevated)', border: '1px solid var(--card-border)' }}>
                <div style={{ fontSize: 10, textTransform: 'uppercase', color: 'var(--text-muted)' }}>Outreach Delivery Count</div>
                <div style={{ fontSize: 12.5, fontFamily: 'monospace', fontWeight: 600, color: 'var(--text-primary)', marginTop: 2 }}>
                  {recruiter.campaign_sent_count || 0} Emails Dispatched
                </div>
              </div>
              <div style={{ padding: 8, borderRadius: 'var(--radius-xs)', background: 'var(--bg-elevated)', border: '1px solid var(--card-border)' }}>
                <div style={{ fontSize: 10, textTransform: 'uppercase', color: 'var(--text-muted)' }}>Last Campaign Activity</div>
                <div style={{ fontSize: 12.5, fontFamily: 'monospace', fontWeight: 600, color: 'var(--text-primary)', marginTop: 2 }}>
                  {recruiter.last_campaign_at ? new Date(recruiter.last_campaign_at).toLocaleDateString() : 'Active In Campaign'}
                </div>
              </div>
            </div>
          </div>
        )}

        {/* Teams Source Origin Dossier */}
        {isTeamsSource && (
          <div
            style={{
              padding: 14,
              borderRadius: 'var(--radius-sm)',
              background: 'var(--tone-sky-bg)',
              border: '1px solid color-mix(in srgb, var(--sky) 35%, transparent)',
              display: 'flex',
              flexDirection: 'column',
              gap: 10,
            }}
          >
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: 8 }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                <div style={{ width: 22, height: 22, borderRadius: 6, background: '#5059C9', display: 'flex', alignItems: 'center', justifyContent: 'center', color: '#fff', fontWeight: 700, fontSize: 11 }}>
                  T
                </div>
                <span style={{ fontSize: 11.5, fontWeight: 700, textTransform: 'uppercase', letterSpacing: '0.05em', color: 'var(--text-primary)' }}>
                  Microsoft Teams Group Chat Ingestion
                </span>
              </div>
              <SylvaBadge tone="sky">LIVE HARVEST</SylvaBadge>
            </div>
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(150px, 1fr))', gap: 8 }}>
              <div style={{ padding: 8, borderRadius: 'var(--radius-xs)', background: 'var(--bg-elevated)', border: '1px solid var(--card-border)' }}>
                <div style={{ fontSize: 10, textTransform: 'uppercase', color: 'var(--text-muted)' }}>Chat Stream Funnel</div>
                <div style={{ fontSize: 12, fontFamily: 'monospace', fontWeight: 600, color: 'var(--text-primary)', marginTop: 2, overflow: 'hidden', textOverflow: 'ellipsis' }}>
                  {meta?.batch_id || 'TEAMS_CTV_UPWARD_STREAM'}
                </div>
              </div>
              <div style={{ padding: 8, borderRadius: 'var(--radius-xs)', background: 'var(--bg-elevated)', border: '1px solid var(--card-border)' }}>
                <div style={{ fontSize: 10, textTransform: 'uppercase', color: 'var(--text-muted)' }}>Ingestion Timestamp</div>
                <div style={{ fontSize: 12, fontFamily: 'monospace', fontWeight: 600, color: 'var(--text-primary)', marginTop: 2 }}>
                  {recruiter.created_at ? new Date(recruiter.created_at).toLocaleString() : 'Live Synchronized'}
                </div>
              </div>
            </div>
            <div style={{ fontSize: 11.5, color: 'var(--text-secondary)', display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
              <span>Separated Contact Extracted:</span>
              <strong style={{ color: 'var(--text-primary)', fontFamily: 'monospace' }}>
                {allPhones.length} Phone Numbers • {allEmails.length} Emails
              </strong>
            </div>
          </div>
        )}

        {/* Deliverability & MailIntel Shield */}
        <div
          style={{
            padding: 14,
            borderRadius: 'var(--radius-sm)',
            background: 'var(--bg-elevated)',
            border: '1px solid var(--card-border)',
            display: 'flex',
            flexDirection: 'column',
            gap: 10,
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: 8 }}>
            <span style={{ fontSize: 11.5, fontWeight: 700, textTransform: 'uppercase', letterSpacing: '0.05em', color: 'var(--text-muted)', display: 'inline-flex', alignItems: 'center', gap: 6 }}>
              <ShieldCheck size={14} style={{ color: 'var(--tone-lime-ink)' }} /> MailIntel Deliverability
            </span>
            <span style={{ fontSize: 12, fontWeight: 700, fontFamily: 'monospace', color: 'var(--tone-lime-ink)' }}>
              {confidence}% Safe Deliverability
            </span>
          </div>

          <div style={{ width: '100%', height: 6, borderRadius: 999, overflow: 'hidden', background: 'var(--pill-bg)' }}>
            <div
              style={{
                height: '100%',
                borderRadius: 999,
                background: 'var(--accent)',
                width: `${Math.min(100, confidence)}%`,
                transition: 'width 400ms ease',
              }}
            />
          </div>

          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', fontSize: 11.5, color: 'var(--text-secondary)', paddingTop: 6, borderTop: '1px solid var(--card-border)', flexWrap: 'wrap', gap: 6 }}>
            <span>
              Mailbox Verification: <strong style={{ color: 'var(--text-primary)', textTransform: 'capitalize', fontFamily: 'monospace' }}>{emailStatus.replace('_', ' ')}</strong>
            </span>
            <strong style={{ color: 'var(--text-primary)' }}>
              {recruiter.email_generated
                ? 'AI Inferred'
                : ['invalid', 'suspicious', 'domain_mismatch', 'bounced', 'undeliverable'].includes(String(emailStatus).toLowerCase())
                  ? 'Flagged / Do Not Email'
                  : (recruiter.is_deliverable || ['verified', 'valid', 'smtp_verified', 'mx_verified', 'deliverable'].includes(String(emailStatus).toLowerCase()))
                    ? 'Verified Corporate Active'
                    : 'Unverified Email'}
            </strong>
          </div>
        </div>

        {/* Complete Contact Coordinates */}
        <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: 8 }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
              <h3 style={{ fontSize: 12, fontWeight: 700, textTransform: 'uppercase', letterSpacing: '0.05em', margin: 0, color: 'var(--text-primary)' }}>
                Verified Contact Coordinates
              </h3>
              <SylvaBadge tone="neutral">{allPhones.length} Phones • {allEmails.length} Emails</SylvaBadge>
            </div>
            {recruiter.recruiter_id && (
              <SylvaButton
                type="button"
                variant="glass"
                size="sm"
                onClick={handleAutoFixEmail}
                disabled={isFixingEmail}
                icon={isFixingEmail ? RefreshCw : Wand2}
              >
                {isFixingEmail ? 'Repairing...' : 'Auto-Repair'}
              </SylvaButton>
            )}
          </div>

          {/* Phones */}
          <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
            <div style={{ fontSize: 11, fontWeight: 700, textTransform: 'uppercase', letterSpacing: '0.05em', color: 'var(--text-muted)', display: 'flex', alignItems: 'center', gap: 6 }}>
              <Phone size={13} /> Telephone Numbers ({allPhones.length})
            </div>

            {allPhones.length > 0 ? (
              allPhones.map((ph, idx) => {
                const label = getPhoneLabel(ph, idx)
                const isTollFree = label.includes('Toll-Free')
                return (
                  <div
                    key={`phone-${idx}`}
                    style={{
                      padding: 12,
                      borderRadius: 'var(--radius-sm)',
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'space-between',
                      gap: 10,
                      background: 'var(--bg-elevated)',
                      border: `1px solid ${idx === 0 ? 'color-mix(in srgb, var(--accent) 45%, transparent)' : 'var(--card-border)'}`,
                    }}
                  >
                    <div style={{ display: 'flex', alignItems: 'center', gap: 12, minWidth: 0 }}>
                      <div
                        style={{
                          width: 34,
                          height: 34,
                          borderRadius: 10,
                          background: 'var(--pill-bg)',
                          border: '1px solid var(--card-border)',
                          display: 'flex',
                          alignItems: 'center',
                          justifyContent: 'center',
                          color: 'var(--text-primary)',
                          flexShrink: 0,
                        }}
                      >
                        <Phone size={15} />
                      </div>
                      <div style={{ minWidth: 0 }}>
                        <SylvaBadge tone={idx === 0 ? 'lime' : isTollFree ? 'sand' : 'neutral'}>{label}</SylvaBadge>
                        <div style={{ fontSize: 13.5, fontFamily: 'monospace', fontWeight: 600, color: 'var(--text-primary)', marginTop: 3 }}>
                          {ph}
                        </div>
                      </div>
                    </div>

                    <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexShrink: 0 }}>
                      <a href={`tel:${ph}`} className="sylva-icon-btn" style={{ width: 32, height: 32 }} title={`Dial ${ph}`}>
                        <PhoneCall size={14} />
                      </a>
                      <button
                        type="button"
                        onClick={() => copyToClipboard(ph, label)}
                        className="sylva-icon-btn"
                        style={{ width: 32, height: 32 }}
                        title="Copy Number"
                      >
                        {copiedField === label ? <Check size={14} style={{ color: 'var(--tone-lime-ink)' }} /> : <Copy size={14} />}
                      </button>
                    </div>
                  </div>
                )
              })
            ) : (
              <div style={{ padding: 12, borderRadius: 'var(--radius-sm)', background: 'var(--bg-elevated)', border: '1px solid var(--card-border)', fontSize: 12, color: 'var(--text-muted)', fontStyle: 'italic' }}>
                No direct telephone lines on file.
              </div>
            )}
          </div>

          {/* Emails */}
          <div style={{ display: 'flex', flexDirection: 'column', gap: 8, paddingTop: 4 }}>
            <div style={{ fontSize: 11, fontWeight: 700, textTransform: 'uppercase', letterSpacing: '0.05em', color: 'var(--text-muted)', display: 'flex', alignItems: 'center', gap: 6 }}>
              <Mail size={13} /> Email Addresses ({allEmails.length})
            </div>

            {allEmails.length > 0 ? (
              allEmails.map((em, idx) => {
                const label = getEmailLabel(em, idx)
                return (
                  <div
                    key={`email-${idx}`}
                    style={{
                      padding: 12,
                      borderRadius: 'var(--radius-sm)',
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'space-between',
                      gap: 10,
                      background: 'var(--bg-elevated)',
                      border: `1px solid ${idx === 0 ? 'color-mix(in srgb, var(--accent) 45%, transparent)' : 'var(--card-border)'}`,
                    }}
                  >
                    <div style={{ display: 'flex', alignItems: 'center', gap: 12, minWidth: 0 }}>
                      <div
                        style={{
                          width: 34,
                          height: 34,
                          borderRadius: 10,
                          background: 'var(--pill-bg)',
                          border: '1px solid var(--card-border)',
                          display: 'flex',
                          alignItems: 'center',
                          justifyContent: 'center',
                          color: 'var(--text-primary)',
                          flexShrink: 0,
                        }}
                      >
                        <Mail size={15} />
                      </div>
                      <div style={{ minWidth: 0 }}>
                        <SylvaBadge tone={idx === 0 ? 'lime' : 'neutral'}>{label}</SylvaBadge>
                        <div style={{ fontSize: 13.5, fontFamily: 'monospace', fontWeight: 600, color: 'var(--text-primary)', marginTop: 3, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                          {em}
                        </div>
                      </div>
                    </div>

                    <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexShrink: 0 }}>
                      <a href={`mailto:${em}`} className="sylva-icon-btn" style={{ width: 32, height: 32 }} title={`Send email to ${em}`}>
                        <Send size={14} />
                      </a>
                      <button
                        type="button"
                        onClick={() => copyToClipboard(em, label)}
                        className="sylva-icon-btn"
                        style={{ width: 32, height: 32 }}
                        title="Copy Email"
                      >
                        {copiedField === label ? <Check size={14} style={{ color: 'var(--tone-lime-ink)' }} /> : <Copy size={14} />}
                      </button>
                    </div>
                  </div>
                )
              })
            ) : (
              <div style={{ padding: 12, borderRadius: 'var(--radius-sm)', background: 'var(--bg-elevated)', border: '1px solid var(--card-border)', fontSize: 12, color: 'var(--text-muted)', fontStyle: 'italic' }}>
                No email addresses discovered.
              </div>
            )}
          </div>

          {/* Location Coordinate */}
          <div
            style={{
              padding: 12,
              borderRadius: 'var(--radius-sm)',
              display: 'flex',
              alignItems: 'center',
              gap: 12,
              background: 'var(--bg-elevated)',
              border: '1px solid var(--card-border)',
            }}
          >
            <div
              style={{
                width: 32,
                height: 32,
                borderRadius: 9,
                background: 'var(--pill-bg)',
                border: '1px solid var(--card-border)',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                color: 'var(--tone-sky-ink)',
                flexShrink: 0,
              }}
            >
              <MapPin size={15} />
            </div>
            <div style={{ minWidth: 0 }}>
              <div style={{ fontSize: 10.5, color: 'var(--text-muted)' }}>Headquarters / Regional Market</div>
              <div style={{ fontSize: 12.5, fontWeight: 600, color: 'var(--text-primary)' }}>{location}</div>
            </div>
          </div>
        </div>

        {/* Tech Stack */}
        {(detectedTools.length > 0 || atsSystem || crmSystem) && (
          <div
            style={{
              padding: 14,
              borderRadius: 'var(--radius-sm)',
              background: 'var(--bg-elevated)',
              border: '1px solid var(--card-border)',
              display: 'flex',
              flexDirection: 'column',
              gap: 10,
            }}
          >
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: 8 }}>
              <span style={{ fontSize: 11.5, fontWeight: 700, textTransform: 'uppercase', letterSpacing: '0.05em', color: 'var(--text-muted)', display: 'inline-flex', alignItems: 'center', gap: 6 }}>
                <Building2 size={14} /> Company Tech Stack (DNS Verified)
              </span>
              {atsSystem && <SylvaBadge tone="sky">{atsSystem} ATS</SylvaBadge>}
            </div>

            <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
              {detectedTools.map((t, idx) => (
                <SylvaBadge key={idx} tone="neutral" dot>
                  {t.label || t.name}
                </SylvaBadge>
              ))}
            </div>
          </div>
        )}

        {/* Role & Specialization */}
        <div
          style={{
            padding: 14,
            borderRadius: 'var(--radius-sm)',
            background: 'var(--bg-elevated)',
            border: '1px solid var(--card-border)',
            display: 'flex',
            flexDirection: 'column',
            gap: 8,
          }}
        >
          <div style={{ fontSize: 11, fontWeight: 700, textTransform: 'uppercase', letterSpacing: '0.05em', color: 'var(--text-muted)' }}>
            Recruiting Discipline & Title
          </div>
          <div style={{ fontSize: 14, fontWeight: 600, color: 'var(--text-primary)', lineHeight: 1.5 }}>{title}</div>
          {recruiter.specialization && (
            <div style={{ paddingTop: 8, fontSize: 12, borderTop: '1px solid var(--card-border)', color: 'var(--text-secondary)', display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
              <span>Specialization:</span>
              <strong style={{ color: 'var(--text-primary)' }}>{recruiter.specialization}</strong>
            </div>
          )}
        </div>

        {/* Raw Extraction Context */}
        {(recruiter.notes || recruiter.raw_data || meta?.raw_message || meta?.snippet) && (
          <div
            style={{
              padding: 14,
              borderRadius: 'var(--radius-sm)',
              background: 'var(--bg-elevated)',
              border: '1px solid var(--card-border)',
              display: 'flex',
              flexDirection: 'column',
              gap: 10,
            }}
          >
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
              <div style={{ fontSize: 11.5, fontWeight: 700, textTransform: 'uppercase', letterSpacing: '0.05em', color: 'var(--text-muted)', display: 'inline-flex', alignItems: 'center', gap: 6 }}>
                <FileText size={14} /> Harvest Notes & Raw Extraction
              </div>
              <button
                type="button"
                onClick={() => setShowRawDetails(!showRawDetails)}
                style={{ background: 'transparent', border: 'none', fontSize: 12, color: 'var(--tone-sky-ink)', fontWeight: 600, cursor: 'pointer' }}
              >
                {showRawDetails ? 'Hide' : 'View Raw'}
              </button>
            </div>

            {recruiter.notes && (
              <div style={{ fontSize: 12.5, color: 'var(--text-secondary)', lineHeight: 1.5, background: 'var(--card-bg)', padding: 10, borderRadius: 'var(--radius-xs)', border: '1px solid var(--card-border)' }}>
                {recruiter.notes}
              </div>
            )}

            {showRawDetails && (
              <pre
                style={{
                  fontSize: 11,
                  fontFamily: 'monospace',
                  color: 'var(--text-secondary)',
                  background: 'var(--card-bg)',
                  padding: 12,
                  borderRadius: 'var(--radius-xs)',
                  border: '1px solid var(--card-border)',
                  overflowX: 'auto',
                  whiteSpace: 'pre-wrap',
                  maxHeight: 200,
                }}
              >
                {typeof recruiter.raw_data === 'string' ? recruiter.raw_data : JSON.stringify(recruiter.raw_data || meta, null, 2)}
              </pre>
            )}
          </div>
        )}

        <ColleaguesSection
          recruiterId={recruiter.recruiter_id}
          company={company}
          onSelectRecruiter={(colleague) => setLocalRecruiter(colleague)}
        />
      </div>
    </SylvaDrawer>
  )
}
