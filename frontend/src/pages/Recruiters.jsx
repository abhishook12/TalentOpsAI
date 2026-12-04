import { toast } from 'react-hot-toast'
import { useEffect, useState, useCallback, memo, useRef, useMemo } from 'react'
import {
  Sparkles,
  Star,
  Search,
  FileText,
  Phone,
  PhoneCall,
  Mail,
  Crown,
  Award,
  Zap,
  CheckCircle2,
  Clock,
  ExternalLink,
  MoreHorizontal,
  Download,
  RefreshCw,
  Plus,
  MessageSquare,
  Check,
  Bookmark,
  FilterX,
  Loader2,
  Users,
  Calendar,
  SlidersHorizontal,
} from 'lucide-react'
import api from '../services/api'
import { CompanyIdentity } from '../components/CompanyIdentity'
import { useSessionState } from '../hooks/useSessionState'
import { useRecruiters, usePrefetchRecruiters } from '../hooks/queries/useRecruiters'
import { useNavigate } from '@tanstack/react-router'
import CustomSelect from '../components/ui/CustomSelect'
import RecruiterProfileDrawer from '../components/recruiters/RecruiterProfileDrawer'
import SourceProvenanceBadge from '../components/common/SourceProvenanceBadge'
import {
  SylvaPageHeader,
  SylvaCard,
  SylvaButton,
  SylvaBadge,
  SylvaDialog,
  SylvaPagination,
  LinkedInIcon,
} from '../components/sylva'

const emptyForm = {
  recruiter_name: '',
  email: '',
  phone: '',
  linkedin: '',
  specialization: '',
  location: '',
  company_id: '',
  email2: '',
  phone2: '',
  email3: '',
  phone3: '',
  email4: '',
  phone4: '',
  notes: '',
}

const STATE_OPTIONS = [
  { value: '', label: 'All States' },
  { value: 'AL', label: 'Alabama (AL)' },
  { value: 'AK', label: 'Alaska (AK)' },
  { value: 'AZ', label: 'Arizona (AZ)' },
  { value: 'AR', label: 'Arkansas (AR)' },
  { value: 'CA', label: 'California (CA)' },
  { value: 'CO', label: 'Colorado (CO)' },
  { value: 'CT', label: 'Connecticut (CT)' },
  { value: 'DE', label: 'Delaware (DE)' },
  { value: 'FL', label: 'Florida (FL)' },
  { value: 'GA', label: 'Georgia (GA)' },
  { value: 'HI', label: 'Hawaii (HI)' },
  { value: 'ID', label: 'Idaho (ID)' },
  { value: 'IL', label: 'Illinois (IL)' },
  { value: 'IN', label: 'Indiana (IN)' },
  { value: 'IA', label: 'Iowa (IA)' },
  { value: 'KS', label: 'Kansas (KS)' },
  { value: 'KY', label: 'Kentucky (KY)' },
  { value: 'LA', label: 'Louisiana (LA)' },
  { value: 'ME', label: 'Maine (ME)' },
  { value: 'MD', label: 'Maryland (MD)' },
  { value: 'MA', label: 'Massachusetts (MA)' },
  { value: 'MI', label: 'Michigan (MI)' },
  { value: 'MN', label: 'Minnesota (MN)' },
  { value: 'MS', label: 'Mississippi (MS)' },
  { value: 'MO', label: 'Missouri (MO)' },
  { value: 'MT', label: 'Montana (MT)' },
  { value: 'NE', label: 'Nebraska (NE)' },
  { value: 'NV', label: 'Nevada (NV)' },
  { value: 'NH', label: 'New Hampshire (NH)' },
  { value: 'NJ', label: 'New Jersey (NJ)' },
  { value: 'NM', label: 'New Mexico (NM)' },
  { value: 'NY', label: 'New York (NY)' },
  { value: 'NC', label: 'North Carolina (NC)' },
  { value: 'ND', label: 'North Dakota (ND)' },
  { value: 'OH', label: 'Ohio (OH)' },
  { value: 'OK', label: 'Oklahoma (OK)' },
  { value: 'OR', label: 'Oregon (OR)' },
  { value: 'PA', label: 'Pennsylvania (PA)' },
  { value: 'RI', label: 'Rhode Island (RI)' },
  { value: 'SC', label: 'South Carolina (SC)' },
  { value: 'SD', label: 'South Dakota (SD)' },
  { value: 'TN', label: 'Tennessee (TN)' },
  { value: 'TX', label: 'Texas (TX)' },
  { value: 'UT', label: 'Utah (UT)' },
  { value: 'VT', label: 'Vermont (VT)' },
  { value: 'VA', label: 'Virginia (VA)' },
  { value: 'WA', label: 'Washington (WA)' },
  { value: 'WV', label: 'West Virginia (WV)' },
  { value: 'WI', label: 'Wisconsin (WI)' },
  { value: 'WY', label: 'Wyoming (WY)' },
  { value: 'DC', label: 'District of Columbia (DC)' },
]

const TITLE_OPTIONS = [
  { value: '', label: 'All Specialties' },
  { value: 'Technology', label: 'Technology / Software' },
  { value: 'Engineering', label: 'Engineering / Technical' },
  { value: 'IT Infrastructure', label: 'IT & Cloud Infrastructure' },
  { value: 'Data', label: 'Data Science & AI / ML' },
  { value: 'Product', label: 'Product & Design' },
  { value: 'Healthcare', label: 'Healthcare & Clinical' },
  { value: 'Finance', label: 'Finance & Accounting' },
  { value: 'Sales', label: 'Sales & Business Dev' },
  { value: 'Marketing', label: 'Marketing & Growth' },
  { value: 'Human Resources', label: 'HR & Talent Acquisition' },
  { value: 'Operations', label: 'Operations & Supply Chain' },
  { value: 'Legal', label: 'Legal & Compliance' },
  { value: 'Executive', label: 'Executive Search & Leadership' },
]

const BASELINE_COMPANIES = [
  'Apex Systems',
  'TEKsystems',
  'Insight Global',
  'Robert Half',
  'Randstad USA',
  'Aerotek',
  'Beacon Hill Staffing Group',
  'Kforce',
  'Manpower',
  'Optomi',
  'The Judge Group',
  'CyberCoders',
  'Kelly Services',
  'Collabera',
  'Vaco',
  'Mondo',
  'Addison Group',
  'Maxim Healthcare Staffing',
  'Lucas Group',
  'Heidrick & Struggles',
  'Russell Reynolds Associates',
  'Actalent',
  'Massed Compute',
  'Aspen Technical Staffing',
  'EOS IT Solutions',
  'Global Channel Management, Inc.',
  'Gemtek',
  'Latg',
  'SunTechPros Inc',
  'First Tek',
  'Flowcontrolgroup',
  'Allied Resources Technical Consultants',
  'Stott and May',
  'Daleyaa',
  'Apple',
  'Google',
  'Microsoft',
  'Amazon',
  'Meta',
  'Netflix',
  'Salesforce',
  'Cisco',
  'Oracle',
  'IBM',
  'Deloitte',
  'Accenture',
  'PwC',
  'EY',
  'KPMG',
  'JPMorgan Chase',
  'Goldman Sachs',
  'Morgan Stanley',
]

const STATUS_OPTIONS = [
  { value: '', label: 'All Statuses' },
  { value: 'active', label: 'Active Only' },
  { value: 'inactive', label: 'Inactive Only' },
]

function RecruiterModal({ title, onClose, onSave, form, setForm, saving }) {
  return (
    <SylvaDialog
      isOpen={true}
      onClose={onClose}
      maxWidth={540}
      title={title}
      footer={
        <>
          <SylvaButton type="button" variant="glass" onClick={onClose}>
            Cancel
          </SylvaButton>
          <SylvaButton type="button" variant="primary" onClick={onSave} loading={saving}>
            {saving ? 'Saving...' : 'Save Recruiter'}
          </SylvaButton>
        </>
      }
    >
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(190px, 1fr))', gap: 12 }}>
        {[
          { key: 'recruiter_name', label: 'Full Name *', span: 2 },
          { key: 'email', label: 'Email *', type: 'email' },
          { key: 'phone', label: 'Phone' },
          { key: 'email2', label: 'Alt Email 2', type: 'email' },
          { key: 'phone2', label: 'Alt Phone 2' },
          { key: 'email3', label: 'Alt Email 3', type: 'email' },
          { key: 'phone3', label: 'Alt Phone 3' },
          { key: 'email4', label: 'Alt Email 4', type: 'email' },
          { key: 'phone4', label: 'Alt Phone 4' },
          { key: 'specialization', label: 'Specialization', span: 2 },
          { key: 'linkedin', label: 'LinkedIn URL', span: 2 },
          { key: 'notes', label: 'Notes', span: 2, type: 'textarea' },
        ].map(({ key, label, type = 'text', span = 1 }) => {
          const fieldId = `recruiter-field-${key}`
          return (
            <div key={key} style={{ gridColumn: span === 2 ? '1 / -1' : 'auto' }}>
              <label htmlFor={fieldId} style={{ display: 'block', fontSize: 12, fontWeight: 600, color: 'var(--text-secondary)', marginBottom: 5 }}>
                {label}
              </label>
              {type === 'textarea' ? (
                <textarea
                  id={fieldId}
                  value={form[key] || ''}
                  onChange={(e) => setForm((f) => ({ ...f, [key]: e.target.value }))}
                  style={{ minHeight: 68, resize: 'vertical' }}
                />
              ) : (
                <input
                  id={fieldId}
                  type={type}
                  value={form[key] || ''}
                  onChange={(e) => setForm((f) => ({ ...f, [key]: e.target.value }))}
                />
              )}
            </div>
          )
        })}
        <div style={{ gridColumn: '1 / -1' }}>
          <label htmlFor="recruiter-field-status" style={{ display: 'block', fontSize: 12, fontWeight: 600, color: 'var(--text-secondary)', marginBottom: 5 }}>
            Status
          </label>
          <select
            id="recruiter-field-status"
            value={form.is_active ? 'active' : 'inactive'}
            onChange={(e) => setForm((f) => ({ ...f, is_active: e.target.value === 'active' }))}
          >
            <option value="active">Active</option>
            <option value="inactive">Inactive</option>
          </select>
        </div>
        {form.needs_review && (
          <div
            style={{
              gridColumn: '1 / -1',
              padding: '10px 14px',
              background: 'var(--tone-sand-bg)',
              border: '1px solid color-mix(in srgb, var(--sand) 40%, transparent)',
              borderRadius: 'var(--radius-sm)',
              color: 'var(--tone-sand-ink)',
            }}
          >
            <div style={{ fontSize: 12, fontWeight: 700, marginBottom: 3 }}>Needs Manual Review</div>
            <div style={{ fontSize: 12 }}>{form.review_reason || 'Flagged for manual review.'}</div>
          </div>
        )}
      </div>
    </SylvaDialog>
  )
}

const getAvatarColor = (name) => {
  const colors = [
    { bg: 'var(--tone-lime-bg)', text: 'var(--tone-lime-ink)', border: 'color-mix(in srgb, var(--accent) 40%, transparent)' },
    { bg: 'var(--tone-sky-bg)', text: 'var(--tone-sky-ink)', border: 'color-mix(in srgb, var(--sky) 38%, transparent)' },
    { bg: 'var(--tone-sand-bg)', text: 'var(--tone-sand-ink)', border: 'color-mix(in srgb, var(--sand) 38%, transparent)' },
    { bg: 'var(--pill-bg)', text: 'var(--text-primary)', border: 'var(--card-border)' },
  ]
  const index = name ? name.charCodeAt(0) % colors.length : 0
  return colors[index]
}

const formatLastActive = (dateStr) => {
  if (!dateStr) return '—'
  try {
    const d = new Date(dateStr)
    if (isNaN(d.getTime())) return '—'
    const diffMs = Date.now() - d.getTime()
    const diffHours = Math.floor(diffMs / (1000 * 60 * 60))
    if (diffHours < 1) return 'Just now'
    if (diffHours < 24) return `${diffHours}h ago`
    const diffDays = Math.floor(diffHours / 24)
    if (diffDays < 30) return `${diffDays}d ago`
    return d.toLocaleDateString()
  } catch {
    return '—'
  }
}

const RecruiterTableRow = memo(function RecruiterTableRow({ r, openEdit, onSelect }) {
  const navigate = useNavigate()
  const lastActiveText = formatLastActive(r.last_active_at || r.updated_at)
  const isNewEntry = (() => {
    if (!r.created_at) return false
    try {
      const d = new Date(r.created_at)
      if (isNaN(d.getTime())) return false
      const diffMs = Date.now() - d.getTime()
      return diffMs >= 0 && diffMs < 24 * 60 * 60 * 1000
    } catch {
      return false
    }
  })()

  const avatarStyle = getAvatarColor(r.recruiter_name)

  let pCount = 0
  if (Array.isArray(r.all_phones)) pCount = r.all_phones.length
  else if (typeof r.alternate_phones === 'string' && r.alternate_phones.startsWith('[')) {
    try {
      pCount = JSON.parse(r.alternate_phones).length
    } catch {
      pCount = 0
    }
  } else {
    pCount = [r.phone, r.phone2, r.phone3, r.phone4].filter(Boolean).length
  }

  let eCount = 0
  if (Array.isArray(r.all_emails)) eCount = r.all_emails.length
  else if (typeof r.alternate_emails === 'string' && r.alternate_emails.startsWith('[')) {
    try {
      eCount = JSON.parse(r.alternate_emails).length
    } catch {
      eCount = 0
    }
  } else {
    eCount = [r.email, r.email2, r.email3, r.email4].filter(Boolean).length
  }

  const emailDomain = r.email && r.email.includes('@') ? r.email.split('@')[1].toLowerCase() : null
  const isFreemail = emailDomain && ['gmail.com', 'yahoo.com', 'hotmail.com', 'outlook.com', 'aol.com', 'icloud.com'].includes(emailDomain)
  const fallbackDomain = (r.company && r.company.primary_domain) || r.company_domain || (r.company && (r.company.website || r.company.email_pattern)) || (!isFreemail ? emailDomain : null)
  const fallbackName = (r.company && r.company.canonical_name) || r.company_name || (!isFreemail && emailDomain ? emailDomain.split('.')[0] : null)

  return (
    <tr
      onClick={() => onSelect && onSelect(r)}
      style={{
        transition: 'background 0.16s ease, box-shadow 0.16s ease',
        borderBottom: '1px solid var(--card-border)',
        cursor: 'pointer',
      }}
      onMouseEnter={(e) => {
        e.currentTarget.style.backgroundColor = 'var(--pill-bg)'
        e.currentTarget.style.boxShadow = 'inset 3px 0 0 0 var(--accent)'
      }}
      onMouseLeave={(e) => {
        e.currentTarget.style.backgroundColor = 'transparent'
        e.currentTarget.style.boxShadow = 'none'
      }}
    >
      <td data-label="Recruiter" style={{ padding: '14px 18px', verticalAlign: 'middle' }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
          <div
            style={{
              width: 38,
              height: 38,
              borderRadius: '50%',
              background: avatarStyle.bg,
              border: `1px solid ${avatarStyle.border}`,
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              fontSize: 13,
              color: avatarStyle.text,
              fontWeight: 700,
              flexShrink: 0,
            }}
          >
            {r.recruiter_name?.split(' ').map((w) => w[0]).slice(0, 2).join('').toUpperCase() || '?'}
          </div>
          <div style={{ display: 'flex', flexDirection: 'column', gap: 3, minWidth: 0 }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
              <div
                onClick={(e) => {
                  e.stopPropagation()
                  sessionStorage.setItem('talentops_active_candidate', JSON.stringify(r))
                  navigate({ to: `/candidates/${r.recruiter_id}` })
                }}
                style={{ fontWeight: 650, color: 'var(--text-primary)', fontSize: 14, letterSpacing: '-0.01em', cursor: 'pointer' }}
                title="Click to view 360° Candidate Profile"
              >
                {r.recruiter_name}
              </div>
              <SourceProvenanceBadge source={r.data_source} size="xs" detailed={true} />
              {isNewEntry && (
                <SylvaBadge tone="lime" icon={Sparkles}>
                  NEW ENTRY
                </SylvaBadge>
              )}
              {r.is_priority_contact && (
                <SylvaBadge tone="sand" icon={Star}>
                  {r.priority_tier === 'TOP_DECISION_MAKER' ? 'TOP DECISION MAKER' : 'PRIORITY LEADER'}
                </SylvaBadge>
              )}
              {!r.linkedin && r.linkedin_search_url && (
                <a
                  href={r.linkedin_search_url}
                  target="_blank"
                  rel="noopener noreferrer"
                  onClick={(e) => e.stopPropagation()}
                  title="Find on LinkedIn"
                  style={{
                    display: 'inline-flex',
                    alignItems: 'center',
                    gap: 3,
                    padding: '2px 7px',
                    borderRadius: 999,
                    fontSize: 10.5,
                    fontWeight: 600,
                    background: 'var(--tone-sky-bg)',
                    color: 'var(--tone-sky-ink)',
                    textDecoration: 'none',
                  }}
                >
                  <Search size={10} />
                  <LinkedInIcon size={11} />
                  <span>Find</span>
                </a>
              )}
              {r.linkedin && (
                <a
                  href={r.linkedin}
                  target="_blank"
                  rel="noopener noreferrer"
                  onClick={(e) => e.stopPropagation()}
                  title="LinkedIn Profile"
                  style={{ color: 'var(--tone-sky-ink)', display: 'flex', alignItems: 'center' }}
                >
                  <LinkedInIcon size={14} />
                </a>
              )}
              {r.notes && (
                <span title="Has internal notes" style={{ color: 'var(--text-muted)', display: 'flex', alignItems: 'center' }}>
                  <FileText size={13} />
                </span>
              )}
            </div>

            {r.specialization && (
              <div style={{ fontSize: 12.5, color: 'var(--text-secondary)' }}>{r.specialization}</div>
            )}

            <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap', marginTop: 2 }}>
              <span style={{ fontSize: 12.5, color: 'var(--text-muted)' }}>{r.email?.toLowerCase()}</span>
              {r.phone && (
                <span style={{ fontSize: 12, color: 'var(--text-secondary)', display: 'inline-flex', alignItems: 'center', gap: 3 }}>
                  <Phone size={11} style={{ color: 'var(--text-muted)' }} />
                  <span style={{ fontFamily: 'monospace' }}>{r.phone}</span>
                </span>
              )}
              {pCount > 1 && (
                <SylvaBadge tone="neutral" icon={PhoneCall}>
                  +{pCount - 1} lines
                </SylvaBadge>
              )}
              {eCount > 1 && (
                <SylvaBadge tone="neutral" icon={Mail}>
                  +{eCount - 1} emails
                </SylvaBadge>
              )}
              {r.seniority_level && r.seniority_level !== 'Specialist' && (
                <SylvaBadge
                  tone={r.seniority_level === 'Lead' ? 'lime' : r.seniority_level === 'Executive' ? 'sand' : 'neutral'}
                  icon={r.seniority_level === 'Executive' ? Crown : r.seniority_level === 'Lead' ? Star : Award}
                >
                  {r.seniority_level}
                </SylvaBadge>
              )}
              {r.email_generated && (
                <SylvaBadge tone="sky" icon={Sparkles}>
                  AI Inferred
                </SylvaBadge>
              )}
              {['PATTERN_VERIFIED', 'CATCHALL_VERIFIED', 'synthesized_mx_verified'].includes(r.email_status) ? (
                <SylvaBadge tone="sky" icon={Zap}>
                  Inferred address
                </SylvaBadge>
              ) : r.email_status === 'MX_VERIFIED' ? (
                <SylvaBadge tone="lime" icon={CheckCircle2}>
                  Domain has mail service
                </SylvaBadge>
              ) : null}
              {r.email_status && !['unknown', 'unverified', '', 'PATTERN_VERIFIED', 'CATCHALL_VERIFIED', 'synthesized_mx_verified', 'MX_VERIFIED'].includes(r.email_status) && (
                <SylvaBadge
                  tone={
                    ['verified', 'valid', 'smtp_verified', 'likely_valid', 'deliverable', 'likely_deliverable'].includes(String(r.email_status).toLowerCase())
                      ? 'lime'
                      : ['needs_monitoring', 'risky_catchall', 'syntax_valid'].includes(String(r.email_status).toLowerCase())
                      ? 'sand'
                      : 'coral'
                  }
                  title={r.email_validation_reason || ''}
                >
                  {String(r.email_status).replaceAll('_', ' ')}
                </SylvaBadge>
              )}
            </div>
          </div>
        </div>
      </td>

      <td data-label="Company" style={{ padding: '16px 16px', verticalAlign: 'middle' }}>
        <div title={r.company_reasoning || ''}>
          <CompanyIdentity
            domain={fallbackDomain}
            name={fallbackName}
            logo_url={r.logo_url || (r.company ? r.company.logo_url : null)}
            metadata={r.city ? `${r.city}, ${r.state}` : fallbackDomain}
            subtitle={r.company_scale ? `${r.company_scale} Scale` : null}
            interactive={false}
          />
        </div>
      </td>

      <td data-label="State" style={{ padding: '16px 16px', color: 'var(--text-secondary)', fontSize: 13, verticalAlign: 'middle' }}>
        <div style={{ display: 'flex', flexDirection: 'column', gap: 2 }}>
          <div style={{ fontWeight: 600, color: 'var(--text-primary)' }}>{r.state || '—'}</div>
          {r.timezone && (
            <div style={{ fontSize: 11, color: 'var(--text-muted)', display: 'flex', alignItems: 'center', gap: 4 }} title={`Timezone: ${r.timezone}`}>
              <Clock size={11} />
              {(() => {
                try {
                  return new Date().toLocaleTimeString('en-US', { timeZone: r.timezone, hour: 'numeric', minute: '2-digit' }) + ' ' + (r.timezone_code || 'ET')
                } catch {
                  return r.timezone_code || 'ET'
                }
              })()}
            </div>
          )}
        </div>
      </td>

      <td data-label="Specialty" style={{ padding: '16px 16px', color: 'var(--text-secondary)', fontSize: 13.5, verticalAlign: 'middle' }}>
        {r.specialization || '—'}
      </td>

      <td data-label="Last Active" style={{ padding: '16px 16px', color: 'var(--text-secondary)', fontSize: 13.5, textAlign: 'right', verticalAlign: 'middle' }}>
        {lastActiveText}
      </td>

      <td data-label="Status" style={{ padding: '16px 16px', textAlign: 'center', verticalAlign: 'middle' }}>
        <SylvaBadge tone={r.is_active ? 'lime' : 'neutral'} dot>
          {r.is_active ? 'Active' : 'Inactive'}
        </SylvaBadge>
      </td>

      <td data-label="Data Quality" style={{ padding: '16px 16px', verticalAlign: 'middle' }}>
        <div style={{ width: 100, display: 'flex', flexDirection: 'column', gap: 8 }}>
          {r.quality_score > 0 && (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 3 }} title="Quality Score">
              <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 10, fontWeight: 700, color: 'var(--text-secondary)', textTransform: 'uppercase' }}>
                <span>Quality</span>
                <span>{r.quality_score}%</span>
              </div>
              <div style={{ width: '100%', height: 4, background: 'var(--pill-bg)', borderRadius: 999, overflow: 'hidden' }}>
                <div style={{ height: '100%', width: `${r.quality_score}%`, background: 'var(--tone-sky-ink)', transition: 'width 0.3s ease' }} />
              </div>
            </div>
          )}
          <div style={{ display: 'flex', flexDirection: 'column', gap: 3 }} title="Profile Completeness">
            <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 10, fontWeight: 700, color: 'var(--text-secondary)', textTransform: 'uppercase' }}>
              <span>Profile</span>
              <span style={{ color: r.completeness_score > 70 ? 'var(--tone-lime-ink)' : r.completeness_score > 40 ? 'var(--tone-sky-ink)' : 'var(--tone-sand-ink)' }}>
                {r.completeness_score || 0}%
              </span>
            </div>
            <div style={{ width: '100%', height: 4, background: 'var(--pill-bg)', borderRadius: 999, overflow: 'hidden' }}>
              <div
                style={{
                  height: '100%',
                  width: `${r.completeness_score || 0}%`,
                  background: r.completeness_score > 70 ? 'var(--accent)' : r.completeness_score > 40 ? 'var(--sky)' : 'var(--sand)',
                  transition: 'width 0.3s ease',
                }}
              />
            </div>
          </div>
        </div>
      </td>

      <td data-label="Actions" style={{ padding: '16px 18px', textAlign: 'right', verticalAlign: 'middle' }}>
        <div style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
          <button
            type="button"
            title="Open Full Candidate Profile"
            className="sylva-icon-btn"
            style={{ width: 32, height: 32, background: 'var(--tone-lime-bg)', color: 'var(--tone-lime-ink)' }}
            onClick={(e) => {
              e.stopPropagation()
              sessionStorage.setItem('talentops_active_candidate', JSON.stringify(r))
              navigate({ to: `/candidates/${r.recruiter_id}` })
            }}
          >
            <ExternalLink size={14} />
          </button>
          <button
            type="button"
            className="sylva-icon-btn"
            style={{ width: 32, height: 32 }}
            onClick={(e) => {
              e.stopPropagation()
              if (openEdit) openEdit(r)
            }}
            title="Edit Recruiter"
          >
            <MoreHorizontal size={15} />
          </button>
        </div>
      </td>
    </tr>
  )
})

export default function Recruiters() {
  const [page, setPage] = useSessionState('recruiters_page', 1)
  const [search, setSearch] = useSessionState('recruiters_search', '')
  const [filters, setFilters] = useSessionState('recruiters_filters', {
    state: '',
    city: '',
    metro_hub: '',
    company: '',
    title: '',
    specialization_sector: '',
    seniority_level: '',
    timezone_code: '',
    company_scale: '',
    is_deliverable: '',
    has_phone: '',
    missing_email: '',
    status: '',
    needs_review: '',
    state_status: '',
    email_inference_status: '',
    data_source: '',
    date_filter: '',
    sort_by: 'created_at',
    sort_desc: 'true',
  })

  const [dynamicCompanies, setDynamicCompanies] = useState([])

  useEffect(() => {
    let isMounted = true
    api.get('/analytics/companies-search?limit=150').then((res) => {
      if (!isMounted) return
      const rows = Array.isArray(res.data) ? res.data : (res.data?.rows || [])
      const names = rows.map((r) => r.company_name).filter(Boolean)
      if (names.length > 0) setDynamicCompanies(names)
    }).catch(() => {})
    return () => { isMounted = false }
  }, [])

  const companyOptions = useMemo(() => {
    const set = new Set(BASELINE_COMPANIES)
    dynamicCompanies.forEach((c) => set.add(c))
    if (filters?.company) set.add(filters.company)

    const sorted = Array.from(set).sort((a, b) => a.localeCompare(b))
    return [{ value: '', label: 'All Companies' }, ...sorted.map((c) => ({ value: c, label: c }))]
  }, [dynamicCompanies, filters?.company])

  const [debouncedSearch, setDebouncedSearch] = useState(search)
  const [debouncedFilters, setDebouncedFilters] = useState(filters)

  useEffect(() => {
    const t = setTimeout(() => {
      setDebouncedSearch(search)
      setDebouncedFilters(filters)
    }, 350)
    return () => clearTimeout(t)
  }, [search, filters])

  const [showFilters, setShowFilters] = useSessionState('recruiters_showFilters', false)
  const [modal, setModal] = useState(null)
  const [form, setForm] = useState(emptyForm)
  const [saving, setSaving] = useState(false)
  const [selectedDrawerRecruiter, setSelectedDrawerRecruiter] = useState(null)

  const { data, isLoading: loading, isFetching, refetch, isError } = useRecruiters(page, debouncedSearch, debouncedFilters)
  const recruiters = data?.results || []
  const totalCount = data?.total_count || 0
  const totalPages = data?.total_pages || 1

  const queryStartTime = useRef(Date.now())
  const [queryLatencyMs, setQueryLatencyMs] = useState(14)

  useEffect(() => {
    if (isFetching) {
      queryStartTime.current = Date.now()
    } else {
      const elapsed = Date.now() - queryStartTime.current
      if (elapsed > 0) setQueryLatencyMs(Math.min(elapsed, 999))
    }
  }, [isFetching])

  const prefetchNextPage = usePrefetchRecruiters(page, debouncedSearch, debouncedFilters)
  useEffect(() => {
    if (page < totalPages) prefetchNextPage()
  }, [page, totalPages, prefetchNextPage])

  useEffect(() => {
    const handleApprove = (e) => {
      api.post(`/recruiters/${e.detail}/email/approve`).then(() => refetch())
    }
    const handleReject = (e) => {
      api.post(`/recruiters/${e.detail}/email/reject`).then(() => refetch())
    }
    window.addEventListener('approve-email', handleApprove)
    window.addEventListener('reject-email', handleReject)
    return () => {
      window.removeEventListener('approve-email', handleApprove)
      window.removeEventListener('reject-email', handleReject)
    }
  }, [refetch])

  const [presets, setPresets] = useState(() => {
    try {
      return JSON.parse(localStorage.getItem('talentops_saved_presets') || '[]')
    } catch {
      return []
    }
  })

  const saveCurrentPreset = useCallback(() => {
    const name = window.prompt("Enter a name for this search preset (e.g. 'Texas Tech Recruiters'):")
    if (!name || !name.trim()) return
    const newPreset = {
      id: Date.now(),
      name: name.trim(),
      search,
      filters,
    }
    const updated = [newPreset, ...presets.filter((p) => p.name !== name.trim())]
    setPresets(updated)
    localStorage.setItem('talentops_saved_presets', JSON.stringify(updated))
    toast.success(`Saved preset "${name.trim()}"!`)
  }, [search, filters, presets])

  const loadPreset = useCallback((preset) => {
    if (!preset) return
    setSearch(preset.search || '')
    setFilters(preset.filters || {})
    setPage(1)
    toast.success(`Loaded preset "${preset.name}"`)
  }, [setSearch, setFilters, setPage])

  const exportRecruiters = useCallback(async () => {
    if (totalCount === 0) return toast.error('No recruiters to export')
    const toastId = toast.loading('Generating bulk CSV export...')
    try {
      const payload = {
        search: debouncedSearch || undefined,
        state: debouncedFilters.state || undefined,
        city: debouncedFilters.city || undefined,
        company: debouncedFilters.company || undefined,
        specialization: debouncedFilters.title || debouncedFilters.specialization_sector || undefined,
        has_phone: debouncedFilters.has_phone === 'yes' ? true : debouncedFilters.has_phone === 'no' ? false : undefined,
        limit: 10000,
      }
      const response = await api.post('/recruiters/export', payload, { responseType: 'blob' })
      const url = window.URL.createObjectURL(new Blob([response.data]))
      const link = document.createElement('a')
      link.href = url
      link.setAttribute('download', `talentops_recruiters_${new Date().toISOString().slice(0, 10)}.csv`)
      document.body.appendChild(link)
      link.click()
      link.remove()
      toast.success(`Exported ${Math.min(totalCount, 10000).toLocaleString()} recruiters to CSV!`, { id: toastId })
    } catch {
      toast.error('Failed to export recruiters', { id: toastId })
    }
  }, [totalCount, debouncedSearch, debouncedFilters])

  const openEdit = useCallback((r) => {
    setForm({
      recruiter_name: r.recruiter_name || '',
      email: r.email || '',
      phone: r.phone || '',
      linkedin: r.linkedin || '',
      specialization: r.specialization || '',
      company_id: r.company_id || '',
      is_active: r.is_active !== false,
      email2: r.email2 || '',
      phone2: r.phone2 || '',
      email3: r.email3 || '',
      phone3: r.phone3 || '',
      email4: r.email4 || '',
      phone4: r.phone4 || '',
      notes: r.notes || '',
      needs_review: r.needs_review || false,
      review_reason: r.review_reason || '',
    })
    setModal(r)
  }, [])

  const handleSave = useCallback(async () => {
    if (!form.recruiter_name || !form.email) return toast.error('Name and email are required.')
    setSaving(true)
    const payload = { ...form, company_id: form.company_id ? parseInt(form.company_id, 10) : null }
    try {
      if (modal === 'add') {
        await api.post('/recruiters/', payload)
      } else {
        await api.put(`/recruiters/${modal.recruiter_id}`, payload)
      }
      setModal(null)
      refetch()
    } catch (e) {
      toast.error(e.response?.data?.detail || 'Error saving recruiter')
    }
    setSaving(false)
  }, [form, modal, refetch])

  const handleDelete = useCallback(async (id) => {
    if (!window.confirm('Delete this recruiter?')) return
    await api.delete(`/recruiters/${id}`).catch(() => {})
    refetch()
  }, [refetch])

  const toggleActive = useCallback(async (r) => {
    await api.put(`/recruiters/${r.recruiter_id}`, { is_active: !r.is_active }).catch(() => {})
    refetch()
  }, [refetch])

  const updateFilter = useCallback((k, v) => {
    setFilters((prev) => ({ ...prev, [k]: v }))
    setPage(1)
  }, [setFilters, setPage])

  const clearFilters = useCallback(() => {
    setSearch('')
    setFilters({
      state: '',
      city: '',
      metro_hub: '',
      company: '',
      title: '',
      specialization_sector: '',
      seniority_level: '',
      timezone_code: '',
      company_scale: '',
      is_deliverable: '',
      has_phone: '',
      missing_email: '',
      status: '',
      needs_review: '',
      state_status: '',
      email_inference_status: '',
      data_source: '',
      date_filter: '',
      sort_by: 'created_at',
      sort_desc: 'true',
    })
    setPage(1)
  }, [setSearch, setFilters, setPage])

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 16, paddingBottom: 48 }}>
      <SylvaPageHeader
        eyebrow="Directory • Recruiters"
        title="Recruiters Directory"
        highlight="Directory"
        subtitle=""
        actions={
          <>
            <span style={{ fontSize: 11.5, color: 'var(--text-muted)' }}>
              Updated: {new Date().toLocaleTimeString('en-US', { hour: '2-digit', minute: '2-digit', second: '2-digit' })}
            </span>
            <SylvaButton type="button" variant="glass" size="sm" icon={Download} onClick={exportRecruiters}>
              Export Excel
            </SylvaButton>
            <SylvaButton type="button" variant="glass" size="sm" icon={RefreshCw} onClick={() => refetch()}>
              Refresh Data
            </SylvaButton>
            <SylvaButton type="button" variant="primary" size="sm" icon={Plus} onClick={() => setModal('add')}>
              Add Recruiter
            </SylvaButton>
          </>
        }
      />

      <div style={{ display: 'flex', gap: 18, alignItems: 'flex-start', flexWrap: 'wrap' }}>
        {showFilters && (
          <SylvaCard
            className="sylva-filter-sidebar"
            title="Advanced Filters"
            actions={
              <button
                type="button"
                onClick={clearFilters}
                style={{ background: 'none', border: 'none', color: 'var(--tone-sky-ink)', fontSize: 12, cursor: 'pointer', fontWeight: 600 }}
              >
                Clear All
              </button>
            }
          >
            <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
              <div>
                <label style={{ display: 'block', fontSize: 11, fontWeight: 700, color: 'var(--text-muted)', marginBottom: 5, textTransform: 'uppercase' }}>
                  Metro Hiring Hub
                </label>
                <select value={filters.metro_hub} onChange={(e) => updateFilter('metro_hub', e.target.value)}>
                  <option value="">All Locations / Nationwide</option>
                  <option value="SF_BAY_AREA">San Francisco Bay Area (CA)</option>
                  <option value="NYC_TRI_STATE">New York Tri-State (NY/NJ/CT)</option>
                  <option value="SEATTLE_METRO">Seattle–Bellevue Hub (WA)</option>
                  <option value="TEXAS_TRIANGLE">Texas Tech Corridor (TX)</option>
                  <option value="RESEARCH_TRIANGLE">Research Triangle & Charlotte (NC)</option>
                  <option value="GREATER_BOSTON">Greater Boston Tech & Biotech (MA)</option>
                  <option value="CHICAGO_METRO">Greater Chicago Metro (IL)</option>
                  <option value="DMV_CAPITAL">Washington DC Capital (DC/VA/MD)</option>
                </select>
              </div>

              <div>
                <label style={{ display: 'block', fontSize: 11, fontWeight: 700, color: 'var(--text-muted)', marginBottom: 5, textTransform: 'uppercase' }}>
                  State / Region
                </label>
                <input value={filters.state} onChange={(e) => updateFilter('state', e.target.value.toUpperCase())} placeholder="e.g. NC, TX, CA..." />
              </div>

              <div>
                <label style={{ display: 'block', fontSize: 11, fontWeight: 700, color: 'var(--text-muted)', marginBottom: 5, textTransform: 'uppercase' }}>
                  City
                </label>
                <input value={filters.city} onChange={(e) => updateFilter('city', e.target.value)} placeholder="e.g. Charlotte..." />
              </div>

              <div>
                <label style={{ display: 'block', fontSize: 11, fontWeight: 700, color: 'var(--text-muted)', marginBottom: 5, textTransform: 'uppercase' }}>
                  Specialized Sector
                </label>
                <select value={filters.specialization_sector} onChange={(e) => updateFilter('specialization_sector', e.target.value)}>
                  <option value="">All Industry Sectors</option>
                  <option value="Technical">Tech & IT Advisors (348k)</option>
                  <option value="Corporate">Corporate Talent Acquisition (1.86M)</option>
                  <option value="Healthcare">Healthcare & Clinical Staffing (37k)</option>
                  <option value="Engineering">Engineering & Industrial (26k)</option>
                  <option value="Finance">Finance & Executive Search (6.7k)</option>
                  <option value="Legal">Legal & Compliance (4k)</option>
                </select>
              </div>

              <div>
                <label style={{ display: 'block', fontSize: 11, fontWeight: 700, color: 'var(--text-muted)', marginBottom: 5, textTransform: 'uppercase' }}>
                  Seniority & Decision Level
                </label>
                <select value={filters.seniority_level} onChange={(e) => updateFilter('seniority_level', e.target.value)}>
                  <option value="">All Seniority Levels</option>
                  <option value="Executive">Executive & Leadership (VP / Head / Dir)</option>
                  <option value="Lead">Lead & Principal Recruiter</option>
                  <option value="Senior">Senior Recruiter / TA Lead</option>
                  <option value="Specialist">Talent Acquisition Specialist</option>
                  <option value="Campus">University & Campus Talent</option>
                </select>
              </div>

              <div>
                <label style={{ display: 'block', fontSize: 11, fontWeight: 700, color: 'var(--text-muted)', marginBottom: 5, textTransform: 'uppercase' }}>
                  Recruiter Timezone
                </label>
                <select value={filters.timezone_code} onChange={(e) => updateFilter('timezone_code', e.target.value)}>
                  <option value="">All US Timezones</option>
                  <option value="ET">Eastern Time (ET - 1.44M)</option>
                  <option value="CT">Central Time (CT - 480k)</option>
                  <option value="MT">Mountain Time (MT - 95k)</option>
                  <option value="PT">Pacific Time (PT - 275k)</option>
                  <option value="AK">Alaska Time (AK)</option>
                  <option value="HT">Hawaii Time (HT)</option>
                </select>
              </div>

              <div>
                <label style={{ display: 'block', fontSize: 11, fontWeight: 700, color: 'var(--text-muted)', marginBottom: 5, textTransform: 'uppercase' }}>
                  Company Scale / Density
                </label>
                <select value={filters.company_scale} onChange={(e) => updateFilter('company_scale', e.target.value)}>
                  <option value="">All Company Scales</option>
                  <option value="Enterprise">Enterprise Mega-Scale (500+ Recs)</option>
                  <option value="Mid-Market">Mid-Market Scaling (50–499 Recs)</option>
                  <option value="Boutique">Boutique & Niche Staffing (1–49 Recs)</option>
                </select>
              </div>

              <div>
                <label style={{ display: 'block', fontSize: 11, fontWeight: 700, color: 'var(--text-muted)', marginBottom: 5, textTransform: 'uppercase' }}>
                  Company
                </label>
                <input value={filters.company} onChange={(e) => updateFilter('company', e.target.value)} placeholder="Search company..." />
              </div>

              <div>
                <label style={{ display: 'block', fontSize: 11, fontWeight: 700, color: 'var(--text-muted)', marginBottom: 5, textTransform: 'uppercase' }}>
                  Job Title
                </label>
                <input value={filters.title} onChange={(e) => updateFilter('title', e.target.value)} placeholder="e.g. Technical Recruiter..." />
              </div>

              <div style={{ height: 1, background: 'var(--card-border)' }} />

              <div>
                <label style={{ display: 'block', fontSize: 11, fontWeight: 700, color: 'var(--text-muted)', marginBottom: 6, textTransform: 'uppercase' }}>
                  Data Quality Checks
                </label>
                <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                  <select value={filters.is_deliverable} onChange={(e) => updateFilter('is_deliverable', e.target.value)}>
                    <option value="">Any MX Deliverability</option>
                    <option value="yes">Marked deliverable</option>
                    <option value="no">Unverified / Flagged</option>
                  </select>
                  <select value={filters.email_inference_status} onChange={(e) => updateFilter('email_inference_status', e.target.value)}>
                    <option value="">Any Email Inference Status</option>
                    <option value="inferred">Inferred (Requires Review)</option>
                    <option value="likely">Likely (Requires Review)</option>
                    <option value="verified">Verified / Approved</option>
                    <option value="placeholder">Missing Placeholder</option>
                  </select>
                  <select value={filters.state_status} onChange={(e) => updateFilter('state_status', e.target.value)}>
                    <option value="">Any State Inference Status</option>
                    <option value="inferred">Inferred State</option>
                    <option value="explicit">Explicit Ground-Truth</option>
                  </select>
                  <select value={filters.has_phone} onChange={(e) => updateFilter('has_phone', e.target.value)}>
                    <option value="">Any Phone Status</option>
                    <option value="yes">Has Phone Number</option>
                    <option value="no">No Phone Number</option>
                  </select>
                  <select value={filters.missing_email} onChange={(e) => updateFilter('missing_email', e.target.value)}>
                    <option value="">Any Email Presence</option>
                    <option value="yes">Missing Email Only</option>
                    <option value="no">Has Email Address</option>
                  </select>
                  <select value={filters.needs_review} onChange={(e) => updateFilter('needs_review', e.target.value)}>
                    <option value="">Any Verification State</option>
                    <option value="yes">Requires Manual Review</option>
                  </select>
                  <select value={filters.priority_leaders || ''} onChange={(e) => updateFilter('priority_leaders', e.target.value)}>
                    <option value="">Any Priority Tier</option>
                    <option value="yes">Priority Leaders Only</option>
                  </select>
                  <select value={filters.data_source || ''} onChange={(e) => updateFilter('data_source', e.target.value)}>
                    <option value="">Any Sourcing Origin</option>
                    <option value="teams">Microsoft Teams (Group Chat)</option>
                    <option value="extension">Desktop Scout</option>
                    <option value="web_intelligence:search_xray">Web Harvester</option>
                    <option value="campaign_import">Bulk Upload</option>
                    <option value="manual">Manual Entry</option>
                  </select>
                </div>
              </div>

              <div style={{ height: 1, background: 'var(--card-border)' }} />

              <div>
                <label style={{ display: 'flex', alignItems: 'center', gap: 5, fontSize: 11, fontWeight: 700, color: 'var(--text-muted)', marginBottom: 6, textTransform: 'uppercase' }}>
                  <Calendar size={12} /> Date Added / Window
                </label>
                <select value={filters.date_filter || ''} onChange={(e) => updateFilter('date_filter', e.target.value)}>
                  <option value="">All Time / Any Date</option>
                  <option value="today">Today / New Entries (&lt; 24h)</option>
                  <option value="3d">Past 3 Days</option>
                  <option value="7d">Past 7 Days</option>
                  <option value="30d">Past 30 Days</option>
                </select>
              </div>

              <div>
                <label style={{ display: 'block', fontSize: 11, fontWeight: 700, color: 'var(--text-muted)', marginBottom: 6, textTransform: 'uppercase' }}>
                  Sorting
                </label>
                <div style={{ display: 'flex', gap: 8 }}>
                  <select value={filters.sort_by} onChange={(e) => updateFilter('sort_by', e.target.value)} style={{ flex: 1 }}>
                    <option value="created_at">Date Added</option>
                    <option value="name">Name</option>
                    <option value="company">Company</option>
                    <option value="completeness">Data Completeness</option>
                  </select>
                  <select value={filters.sort_desc} onChange={(e) => updateFilter('sort_desc', e.target.value)} style={{ width: 88 }}>
                    <option value="true">Desc</option>
                    <option value="false">Asc</option>
                  </select>
                </div>
              </div>
            </div>
          </SylvaCard>
        )}

        <div style={{ flex: 1, minWidth: 0, display: 'flex', flexDirection: 'column', gap: 14 }}>
          {/* Main Top Filters */}
          <SylvaCard style={{ padding: 16 }}>
            <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
              <div style={{ display: 'flex', gap: 10, alignItems: 'center', flexWrap: 'wrap' }}>
                <div style={{ position: 'relative', flex: '1 1 280px' }}>
                  <Search size={16} style={{ position: 'absolute', left: 14, top: '50%', transform: 'translateY(-50%)', color: 'var(--text-muted)', pointerEvents: 'none' }} />
                  <input
                    value={search}
                    onChange={(e) => {
                      setSearch(e.target.value)
                      setPage(1)
                    }}
                    placeholder="Search recruiters or type smart query (e.g. 'Tech recruiters in Texas with phone')..."
                    style={{ paddingLeft: 40, height: 42 }}
                  />
                </div>
                <SylvaButton
                  type="button"
                  variant={showFilters ? 'primary' : 'glass'}
                  size="sm"
                  icon={SlidersHorizontal}
                  onClick={() => setShowFilters((v) => !v)}
                >
                  {showFilters ? 'Hide Filters' : 'Filters'}
                </SylvaButton>
              </div>

              <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap', fontSize: 11.5 }}>
                <span style={{ color: 'var(--text-muted)', fontWeight: 600, display: 'inline-flex', alignItems: 'center', gap: 4 }}>
                  <Sparkles size={13} style={{ color: 'var(--tone-lime-ink)' }} /> Smart Queries:
                </span>
                {[
                  'Tech recruiters in Texas with phone',
                  'Healthcare in California with phone',
                  'Senior recruiters in New York',
                  'Executive Directors at Insight Global',
                ].map((example, idx) => {
                  const active = search === example
                  return (
                    <button
                      key={idx}
                      type="button"
                      onClick={() => {
                        setSearch(example)
                        setPage(1)
                      }}
                      className={`sylva-btn sylva-btn--sm ${active ? 'sylva-btn--primary' : 'sylva-btn--glass'}`}
                      style={{ height: 26, fontSize: 11, padding: '0 10px' }}
                    >
                      "{example}"
                    </button>
                  )
                })}
              </div>

              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 10 }}>
                <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center' }}>
                  <CustomSelect
                    value={filters.state}
                    onChange={(val) => updateFilter('state', val)}
                    options={STATE_OPTIONS}
                    searchable={true}
                    searchPlaceholder="Search 50 states..."
                    style={{ width: 160, height: 38 }}
                  />
                  <CustomSelect
                    value={filters.title}
                    onChange={(val) => updateFilter('title', val)}
                    options={TITLE_OPTIONS}
                    searchable={true}
                    searchPlaceholder="Search specialties..."
                    style={{ width: 175, height: 38 }}
                  />
                  <CustomSelect
                    value={filters.company}
                    onChange={(val) => updateFilter('company', val)}
                    options={companyOptions}
                    searchable={true}
                    searchPlaceholder="Search 50+ companies..."
                    style={{ width: 205, height: 38 }}
                  />
                  <CustomSelect
                    value={filters.status}
                    onChange={(val) => updateFilter('status', val)}
                    options={STATUS_OPTIONS}
                    style={{ width: 140, height: 38 }}
                  />

                  <button
                    type="button"
                    onClick={() => updateFilter('date_filter', filters.date_filter === 'today' ? '' : 'today')}
                    className={`sylva-btn sylva-btn--sm ${filters.date_filter === 'today' ? 'sylva-btn--primary' : 'sylva-btn--glass'}`}
                  >
                    <Sparkles size={13} />
                    <span>Today&apos;s New Entries</span>
                    {filters.date_filter === 'today' && <Check size={12} />}
                  </button>

                  <button
                    type="button"
                    onClick={() => updateFilter('data_source', filters.data_source === 'teams' ? '' : 'teams')}
                    className={`sylva-btn sylva-btn--sm ${filters.data_source === 'teams' ? 'sylva-btn--primary' : 'sylva-btn--glass'}`}
                  >
                    <MessageSquare size={13} />
                    <span>Teams Chat</span>
                    {filters.data_source === 'teams' && <Check size={12} />}
                  </button>

                  <button
                    type="button"
                    onClick={() => updateFilter('priority_leaders', filters.priority_leaders === 'yes' ? '' : 'yes')}
                    className={`sylva-btn sylva-btn--sm ${filters.priority_leaders === 'yes' ? 'sylva-btn--primary' : 'sylva-btn--glass'}`}
                  >
                    <Star size={13} />
                    <span>Priority Leaders</span>
                    {filters.priority_leaders === 'yes' && <Check size={12} />}
                  </button>
                </div>

                <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                  {presets.length > 0 && (
                    <select
                      onChange={(e) => {
                        const p = presets.find((item) => String(item.id) === e.target.value)
                        if (p) loadPreset(p)
                      }}
                      defaultValue=""
                      style={{ width: 'auto', minWidth: 150, height: 34, fontSize: 12 }}
                    >
                      <option value="" disabled>Saved Presets ({presets.length})</option>
                      {presets.map((p) => (
                        <option key={p.id} value={p.id}>{p.name}</option>
                      ))}
                    </select>
                  )}

                  <SylvaButton type="button" variant="glass" size="sm" icon={Bookmark} onClick={saveCurrentPreset}>
                    Save Preset
                  </SylvaButton>
                  <SylvaButton type="button" variant="ghost" size="sm" icon={FilterX} onClick={clearFilters}>
                    Clear
                  </SylvaButton>
                </div>
              </div>
            </div>
          </SylvaCard>

          {/* Engine Performance Strip */}
          <div
            className="sylva-card"
            style={{
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              padding: '10px 16px',
              fontSize: 12,
              color: 'var(--text-secondary)',
              flexWrap: 'wrap',
              gap: 10,
            }}
          >
            <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
              <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6, color: 'var(--text-primary)', fontWeight: 700 }}>
                <span style={{ width: 7, height: 7, borderRadius: '50%', background: 'var(--accent)' }} />
                DuckDB Parquet Engine
              </span>
              <span style={{ opacity: 0.4 }}>•</span>
              <span>Query Execution: <strong style={{ color: 'var(--text-primary)' }}>{queryLatencyMs}ms</strong></span>
              <span style={{ opacity: 0.4 }}>•</span>
              <span>Active Scope: <strong style={{ color: 'var(--text-primary)' }}>{totalCount.toLocaleString()} candidates</strong></span>
            </div>
            <SylvaBadge tone={isFetching ? 'sand' : 'lime'}>
              {isFetching ? 'Scanning Parquet Index...' : 'Process Load: Optimal'}
            </SylvaBadge>
          </div>

          {/* Data Table */}
          <SylvaCard style={{ padding: 0, overflow: 'hidden' }}>
            {isError ? (
              <div
                style={{
                  margin: 16,
                  padding: '14px 18px',
                  background: 'var(--tone-coral-bg)',
                  color: 'var(--tone-coral-ink)',
                  borderRadius: 'var(--radius-sm)',
                  fontSize: 13,
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  gap: 10,
                }}
              >
                <span>Failed to load recruiters. Please try again.</span>
                <SylvaButton type="button" variant="danger" size="sm" onClick={() => refetch()}>
                  Retry
                </SylvaButton>
              </div>
            ) : loading ? (
              <div style={{ padding: 90, textAlign: 'center', color: 'var(--text-muted)', fontSize: 13, display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 14 }}>
                <Loader2 size={30} className="animate-spin" style={{ color: 'var(--accent-ink)' }} />
                <div style={{ fontWeight: 600 }}>Scanning Talent Database...</div>
              </div>
            ) : recruiters.length === 0 ? (
              <div style={{ padding: '72px 20px', textAlign: 'center', display: 'flex', flexDirection: 'column', alignItems: 'center' }}>
                <div
                  style={{
                    width: 56,
                    height: 56,
                    borderRadius: '50%',
                    background: 'var(--tone-lime-bg)',
                    color: 'var(--tone-lime-ink)',
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    marginBottom: 16,
                  }}
                >
                  <Users size={26} />
                </div>
                <h3 style={{ fontSize: 18, fontWeight: 700, color: 'var(--text-primary)', margin: '0 0 8px' }}>
                  No recruiters found
                </h3>
                <p style={{ fontSize: 13.5, color: 'var(--text-secondary)', maxWidth: 400, margin: '0 auto 20px', lineHeight: 1.5 }}>
                  We couldn&apos;t find any recruiters matching your current filters. Try adjusting your search criteria or adding a new recruiter.
                </p>
                <div style={{ display: 'flex', gap: 10 }}>
                  <SylvaButton type="button" variant="glass" onClick={clearFilters}>
                    Clear Filters
                  </SylvaButton>
                  <SylvaButton type="button" variant="primary" onClick={() => setModal('add')} icon={Plus}>
                    Add Recruiter
                  </SylvaButton>
                </div>
              </div>
            ) : (
              <>
                <div className="custom-scrollbar" style={{ overflowX: 'auto', overflowY: 'auto', maxHeight: 'calc(100vh - 300px)' }}>
                  <table className="sylva-table--stack" style={{ width: '100%', borderCollapse: 'collapse', textAlign: 'left' }}>
                    <thead style={{ position: 'sticky', top: 0, background: 'var(--table-header-bg)', backdropFilter: 'blur(12px)', zIndex: 10 }}>
                      <tr>
                        <th style={{ fontSize: 11, fontWeight: 700, color: 'var(--text-muted)', letterSpacing: '0.09em', textTransform: 'uppercase', padding: '14px 18px', borderBottom: '1px solid var(--card-border)' }}>Recruiter</th>
                        <th style={{ fontSize: 11, fontWeight: 700, color: 'var(--text-muted)', letterSpacing: '0.09em', textTransform: 'uppercase', padding: '14px 16px', borderBottom: '1px solid var(--card-border)' }}>Company</th>
                        <th style={{ fontSize: 11, fontWeight: 700, color: 'var(--text-muted)', letterSpacing: '0.09em', textTransform: 'uppercase', padding: '14px 16px', borderBottom: '1px solid var(--card-border)' }}>State</th>
                        <th style={{ fontSize: 11, fontWeight: 700, color: 'var(--text-muted)', letterSpacing: '0.09em', textTransform: 'uppercase', padding: '14px 16px', borderBottom: '1px solid var(--card-border)' }}>Specialty</th>
                        <th style={{ fontSize: 11, fontWeight: 700, color: 'var(--text-muted)', letterSpacing: '0.09em', textTransform: 'uppercase', padding: '14px 16px', borderBottom: '1px solid var(--card-border)', textAlign: 'right' }}>Last Active</th>
                        <th style={{ fontSize: 11, fontWeight: 700, color: 'var(--text-muted)', letterSpacing: '0.09em', textTransform: 'uppercase', padding: '14px 16px', borderBottom: '1px solid var(--card-border)', textAlign: 'center' }}>Status</th>
                        <th style={{ fontSize: 11, fontWeight: 700, color: 'var(--text-muted)', letterSpacing: '0.09em', textTransform: 'uppercase', padding: '14px 16px', borderBottom: '1px solid var(--card-border)' }}>Data Quality</th>
                        <th style={{ fontSize: 11, fontWeight: 700, color: 'var(--text-muted)', letterSpacing: '0.09em', textTransform: 'uppercase', padding: '14px 18px', borderBottom: '1px solid var(--card-border)', textAlign: 'right' }}>Actions</th>
                      </tr>
                    </thead>
                    <tbody>
                      {recruiters.map((r) => (
                        <RecruiterTableRow
                          key={r.recruiter_id}
                          r={r}
                          toggleActive={toggleActive}
                          openEdit={openEdit}
                          handleDelete={handleDelete}
                          onSelect={setSelectedDrawerRecruiter}
                        />
                      ))}
                    </tbody>
                  </table>
                </div>

                <SylvaPagination
                  page={page}
                  totalPages={totalPages}
                  totalItems={totalCount}
                  pageSize={recruiters.length || 50}
                  onPageChange={setPage}
                />
              </>
            )}
          </SylvaCard>
        </div>
      </div>

      {modal && (
        <RecruiterModal
          title={modal === 'add' ? 'Add Recruiter' : `Edit — ${modal.recruiter_name}`}
          onClose={() => setModal(null)}
          onSave={handleSave}
          form={form}
          setForm={setForm}
          saving={saving}
        />
      )}

      <RecruiterProfileDrawer
        recruiter={selectedDrawerRecruiter}
        isOpen={!!selectedDrawerRecruiter}
        onClose={() => setSelectedDrawerRecruiter(null)}
      />
    </div>
  )
}
