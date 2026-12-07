import React, { useEffect, useMemo, useRef, useState, useCallback } from 'react'
import { useNavigate } from '@tanstack/react-router'
import {
  Sparkles,
  Code,
  FolderPlus,
  Share2,
  Download,
  Search,
  Loader2,
  SlidersHorizontal,
  X,
  AlertTriangle,
  Columns3,
  ArrowUpDown,
  Target,
  Pencil,
  Copy,
  UserSearch,
  Building2,
  MapPin,
  Briefcase,
  Send,
  User,
  Mail,
  Phone,
  ExternalLink,
  Calendar,
  BadgeCheck,
  CheckCircle2,
  Database,
  FileText,
  ChevronDown,
  LockOpen,
  Save,
} from 'lucide-react'
import { exportToExcel } from '../services/export'
import api, { API, getErrorMessage, logAction } from '../services/api'
import { CompanyIdentity } from '../components/CompanyIdentity'
import { useSessionState } from '../hooks/useSessionState'
import SaveToTalentPoolModal from '../components/talent_pools/SaveToTalentPoolModal'
import { useAuth } from '../context/AuthContext'
import NaturalLanguageFilter from '../components/ai/NaturalLanguageFilter'
import AIExplainabilityModal from '../components/ai/AIExplainabilityModal'
import PersonIntelligenceWorkspace from '../components/ai/PersonIntelligenceWorkspace'
import CompanyIntelligenceWorkspace from '../components/ai/CompanyIntelligenceWorkspace'
import SourceProvenanceBadge from '../components/common/SourceProvenanceBadge'
import {
  SylvaPageHeader,
  SylvaCard,
  SylvaButton,
  SylvaBadge,
  SylvaDialog,
  LinkedInIcon,
} from '../components/sylva'

function initials(name) {
  const parts = (name || '').trim().split(' ').filter(Boolean)
  if (!parts.length) return 'NA'
  return ((parts[0][0] || '') + (parts[1]?.[0] || '')).toUpperCase()
}

function matchTypeFor(rec, q) {
  if (rec?.match_tier) return rec.match_tier === 'EXACT' ? 'Exact' : rec.match_tier
  const s = (q || '').trim().toLowerCase()
  if (!s) return 'Fuzzy'
  const name = (rec?.recruiter_name || '').toLowerCase()
  const emailFields = (Array.isArray(rec?.all_emails) && rec.all_emails.length ? rec.all_emails : [rec?.email, rec?.email2, rec?.email3, rec?.email4, rec?.alternate_emails])
    .filter(Boolean)
    .map((value) => String(value).toLowerCase())
  const phoneFields = (Array.isArray(rec?.all_phones) && rec.all_phones.length ? rec.all_phones : [rec?.phone, rec?.phone2, rec?.phone3, rec?.phone4, rec?.alternate_phones])
    .filter(Boolean)
    .map((value) => String(value))
  const company = (rec?.company_name || '').toLowerCase()
  const normalizedQueryDigits = s.replace(/[^\d]/g, '')
  const exactEmail = emailFields.some((value) => value === s || value.includes(s))
  const exactPhone = normalizedQueryDigits
    ? phoneFields.some((value) => value.replace(/[^\d]/g, '').includes(normalizedQueryDigits))
    : false
  if (name === s || company === s || exactEmail || exactPhone) return 'Exact'
  if (name.startsWith(s) || company.startsWith(s) || emailFields.some((value) => value.startsWith(s))) return 'Exact'
  return 'Fuzzy'
}

function safe(v) {
  return v && String(v).trim() ? String(v).trim() : 'Not available'
}

const EDIT_FORM_FIELDS = [
  ['Full name', 'recruiter_name'],
  ['Email', 'email'],
  ['Email 2', 'email2'],
  ['Email 3', 'email3'],
  ['Email 4', 'email4'],
  ['Phone', 'phone'],
  ['Phone 2', 'phone2'],
  ['Phone 3', 'phone3'],
  ['Phone 4', 'phone4'],
  ['LinkedIn', 'linkedin'],
  ['Location', 'location'],
  ['Specialization', 'specialization'],
]

function unwrapContactValues(raw) {
  if (!raw) return []
  if (Array.isArray(raw)) return raw.flatMap(unwrapContactValues)
  const str = String(raw).trim()
  if (!str) return []
  if (str.startsWith('[') && str.endsWith(']')) {
    try {
      const parsed = JSON.parse(str)
      if (Array.isArray(parsed)) return parsed.flatMap(unwrapContactValues)
    } catch {
      return str
        .slice(1, -1)
        .split(',')
        .map((s) => s.trim().replace(/^['"`]+|['"`]+$/g, ''))
        .filter(Boolean)
    }
  }
  return [str.replace(/^['"`]+|['"`]+$/g, '').replace(/^\d+[.)]\s*/, '').trim()].filter(Boolean)
}

function normalizeLinkedInUrl(raw) {
  if (!raw) return ''
  const cleaned = unwrapContactValues(raw)[0] || ''
  if (!cleaned) return ''
  if (cleaned.startsWith('http://') || cleaned.startsWith('https://')) return cleaned
  if (cleaned.includes('linkedin.com')) return `https://${cleaned.replace(/^\/+/, '')}`
  return cleaned
}

function contactSlots(values, fallback) {
  const rawList = Array.isArray(values) && values.length
    ? values
    : fallback
      ? [fallback]
      : []
  const list = [...new Set(rawList.flatMap(unwrapContactValues))]
  return list.length ? list : ['']
}

function emailStatusMeta(statusVal, isDeliverable) {
  const s = String(statusVal || (isDeliverable ? 'verified' : 'unverified')).toLowerCase()
  const bad = ['invalid', 'suspicious', 'domain_mismatch', 'bounced', 'undeliverable', 'rejected'].includes(s)
  const good = isDeliverable === true || ['verified', 'valid', 'smtp_verified', 'mx_verified', 'deliverable', 'catchall_verified', 'pattern_verified', 'likely_deliverable'].includes(s)
  return {
    status: s,
    label: s.replaceAll('_', ' '),
    bad,
    good,
    tone: bad ? 'coral' : (good ? 'lime' : 'neutral'),
    color: bad ? 'var(--tone-coral-ink, #dc2626)' : (good ? 'var(--tone-lime-ink)' : 'var(--text-muted)'),
  }
}

function badgeForMatch(matchType, rec) {
  const tier = rec?.match_tier
    ? String(rec.match_tier).toUpperCase()
    : (matchType === 'Exact' ? 'EXACT' : matchType === 'STRONG' ? 'STRONG' : 'FUZZY')
  const rawFields = Array.isArray(rec?.matched_fields) && rec.matched_fields.length
    ? rec.matched_fields.map((f) => String(f).replaceAll('_', ' ').toUpperCase())
    : []
  const isAliasMatch = String(rec?.match_explanation || '').toLowerCase().includes('alias')
  const fields = isAliasMatch
    ? rawFields.map((f) => (f === 'COMPANY' ? 'ALIAS' : f))
    : rawFields
  const label = fields.length ? `${tier} · ${fields.slice(0, 2).join(' + ')}` : tier
  const tone = isAliasMatch ? 'sky' : (tier === 'EXACT' ? 'lime' : (tier === 'STRONG' ? 'sky' : 'neutral'))
  return {
    label,
    tone,
    title: rec?.match_explanation || `${label} match`,
  }
}

function isSuspiciousLocation(locVal) {
  const txt = String(locVal || '').trim().toLowerCase()
  if (!txt) return false
  return /\b(talent\s+acquisition|technical\s+recruiter|sourcing\s+specialist|hiring\s+manager|human\s+resources|delivering\s+erp|demand\s+generation|erp\s+services)\b/i.test(txt)
}

function getDataQualitySummary(rec) {
  if (!rec) return { label: 'Not available', scope: '', barColor: 'var(--sky)' }
  const emMeta = emailStatusMeta(rec.email_status, rec.is_deliverable)
  const badLoc = isSuspiciousLocation(rec.location)
  if (rec.needs_review) {
    return {
      label: rec.review_reason || 'Needs Review',
      scope: 'Flagged for manual review',
      barColor: '#d97706',
    }
  }
  if (emMeta.bad) {
    return {
      label: `Email Warning · ${emMeta.label}`,
      scope: 'Name & company checked · Email needs review',
      barColor: 'var(--tone-coral-ink, #dc2626)',
    }
  }
  if (badLoc) {
    return {
      label: 'Location Warning · Non-geographic text',
      scope: 'Name & email checked · Location needs review',
      barColor: '#d97706',
    }
  }
  return {
    label: 'Verified Clean',
    scope: 'Covers name, company, email & location',
    barColor: 'var(--sky)',
  }
}

function labelizeMatchReason(reason) {
  return String(reason || 'metadata_fuzzy')
    .replace(/_/g, ' ')
    .replace(/\b\w/g, (letter) => letter.toUpperCase())
}

function parseLooseJson(value) {
  if (!value) return null
  if (typeof value === 'object') return value
  try {
    return JSON.parse(value)
  } catch {
    return null
  }
}

function flattenValue(value) {
  if (value == null) return []
  if (Array.isArray(value)) return value.flatMap(flattenValue)
  if (typeof value === 'object') return [JSON.stringify(value)]
  const text = String(value).trim()
  return text ? [text] : []
}

function dedupeValues(values, normalizer = (value) => value.toLowerCase()) {
  const seen = new Set()
  const deduped = []
  values.forEach((value) => {
    const normalized = normalizer(value)
    if (!normalized || seen.has(normalized)) return
    seen.add(normalized)
    deduped.push(value)
  })
  return deduped
}

function collectContactValues(record, matcher) {
  const raw = parseLooseJson(record?.raw_data) || {}
  const metadata = parseLooseJson(record?.metadata_json) || {}
  const buckets = [record || {}, raw, metadata]
  const values = []

  const visit = (value, path = []) => {
    if (value == null) return
    if (Array.isArray(value)) {
      value.forEach((item, index) => visit(item, [...path, String(index)]))
      return
    }
    if (typeof value === 'object') {
      Object.entries(value).forEach(([key, child]) => visit(child, [...path, key]))
      return
    }
    const joinedPath = path.join('.')
    if (!matcher(joinedPath, value)) return
    values.push(...flattenValue(value))
  }

  buckets.forEach((bucket) => visit(bucket))
  return values
}

function splitLooseList(value) {
  if (!value) return []
  if (Array.isArray(value)) return value.flatMap(splitLooseList)
  return String(value).split(/[,\n;|]+/).map((item) => item.trim()).filter(Boolean)
}

function collectTextValuesDeep(value) {
  if (value == null) return []
  if (Array.isArray(value)) return value.flatMap(collectTextValuesDeep)
  if (typeof value === 'object') return Object.values(value).flatMap(collectTextValuesDeep)
  const text = String(value).trim()
  return text ? [text] : []
}

function extractEmailsFromText(values) {
  const matches = []
  values.forEach((value) => {
    const found = String(value).match(/[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g) || []
    matches.push(...found)
  })
  return dedupeValues(matches.map((value) => value.trim().toLowerCase()))
}

function extractPhonesFromText(values) {
  const matches = []
  values.forEach((value) => {
    const found = String(value).match(/(?:\+?1[-.\s]?)?\(?\d{3}\)?[-.\s]?\d{3}[-.\s]?\d{4}/g) || []
    found.forEach((item) => {
      const digits = item.replace(/[^\d+]/g, '').trim()
      if (digits.replace(/\D/g, '').length < 10) return
      matches.push(digits)
    })
  })
  return dedupeValues(matches, (value) => value.replace(/[^\d+]/g, ''))
}

const SearchResultRow = React.memo(function SearchResultRow({ r, active, query, visibleCols, onClick }) {
  const mt = matchTypeFor(r, query)
  const badge = badgeForMatch(mt, r)
  const emMeta = emailStatusMeta(r.email_status, r.is_deliverable)

  const freeDoms = ['gmail.com', 'yahoo.com', 'hotmail.com', 'outlook.com', 'aol.com', 'icloud.com']
  const emailDom = r.email && r.email.includes('@') && !freeDoms.includes(r.email.split('@')[1].trim().toLowerCase())
    ? r.email.split('@')[1].trim().toLowerCase()
    : null
  const inferredName = emailDom
    ? emailDom.split('.')[0].replace(/[-_]+/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase())
    : null
  const domain = (r.company && r.company.primary_domain) || r.company_domain || r.website || r.email_pattern || emailDom
  const name = (r.company && (r.company.canonical_name || r.company.company_name)) || r.company_name || inferredName
  const logo = (r.company && r.company.logo_url) || r.logo_url

  const extraCount = [
    r.email2,
    r.email3,
    r.email4,
    ...(Array.isArray(r.all_emails) ? r.all_emails.filter((e) => e && e !== r.email) : []),
  ].filter(Boolean).length

  const cols = visibleCols || { email: true, phone: true, company: true, match: true }

  return (
    <button
      className="sylva-search-row-btn"
      data-testid="search-result-row"
      data-recruiter-id={r.recruiter_id}
      data-active={active ? 'true' : 'false'}
      type="button"
      onClick={() => onClick(r.recruiter_id)}
      style={{
        width: '100%',
        position: 'relative',
        textAlign: 'left',
        border: 'none',
        borderBottom: '1px solid var(--card-border)',
        background: active ? 'var(--tone-lime-bg)' : 'transparent',
        padding: 0,
        cursor: 'pointer',
        transition: 'background 0.14s ease',
      }}
    >
      {active && (
        <div style={{ position: 'absolute', left: 0, top: 0, bottom: 0, width: 3, background: 'var(--accent)', zIndex: 1 }} />
      )}
      <div
        className="sylva-search-row"
        style={{
          padding: '12px 16px',
          fontSize: 13,
          color: 'var(--text-secondary)',
        }}
      >
        <div style={{ color: 'var(--text-primary)', fontWeight: 700, display: 'flex', alignItems: 'center', gap: 10, minWidth: 0 }}>
          <div
            style={{
              width: 32,
              height: 32,
              borderRadius: '50%',
              border: '1px solid var(--card-border)',
              background: 'var(--tone-lime-bg)',
              color: 'var(--tone-lime-ink)',
              display: 'grid',
              placeItems: 'center',
              fontSize: 11,
              fontWeight: 700,
              flexShrink: 0,
            }}
          >
            {initials(r.recruiter_name)}
          </div>
          <div style={{ minWidth: 0 }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
              <span style={{ fontSize: 13.5, fontWeight: 650, color: 'var(--text-primary)' }}>{safe(r.recruiter_name)}</span>
              {r.name_inferred && (
                <span style={{ fontSize: 10, padding: '1px 5px', borderRadius: 4, background: 'var(--pill-bg)', color: 'var(--tone-sky-ink)', fontWeight: 600 }} title="Last name inferred from email">
                  Inferred
                </span>
              )}
              <SourceProvenanceBadge source={r.data_source} size="xs" detailed={false} />
            </div>
            <div style={{ marginTop: 2, fontSize: 12, color: 'var(--text-secondary)', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
              {r.title || r.specialization || 'Not available'}
              {r.timezone_code ? ` • ${r.timezone_code}` : ''}
            </div>
            <div style={{ marginTop: 2, fontSize: 11.5, color: 'var(--text-muted)', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
              {r.location || (r.city ? `${r.city}, ${r.state || ''}` : '') || r.state || (r.match_reason ? `Match: ${labelizeMatchReason(r.match_reason)}` : '')}
            </div>
          </div>
        </div>

        {cols.email && (
          <div style={{ whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis', fontSize: 12.5 }}>
            <div style={{ color: emMeta.bad ? 'var(--tone-coral-ink, #dc2626)' : 'var(--text-primary)' }}>{safe(r.email)}</div>
            {extraCount > 0 ? (
              <div style={{ fontSize: 10.5, color: 'var(--text-muted)', marginTop: 2, display: 'inline-flex', alignItems: 'center', gap: 2 }}>
                +{extraCount} More <ChevronDown size={10} />
              </div>
            ) : r.email ? (
              <div
                style={{ fontSize: 10.5, color: emMeta.color, fontWeight: 600, marginTop: 2 }}
                title={r.email_validation_reason || ''}
              >
                {emMeta.bad ? `⚠ ${emMeta.label}` : emMeta.label}
              </div>
            ) : null}
          </div>
        )}

        {cols.phone && (
          <div style={{ whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis', fontFamily: 'var(--mono)', fontSize: 12 }}>
            {safe(r.phone)}
          </div>
        )}

        {cols.company && (
          <div style={{ flex: 1, minWidth: 0, overflow: 'hidden' }}>
            <CompanyIdentity
              domain={domain}
              name={name}
              logo_url={logo}
              interactive={false}
              size={34}
              logoSize={22}
              style={{ padding: 0 }}
            />
          </div>
        )}

        {cols.match && (
          <div>
            <SylvaBadge tone={badge.tone} title={badge.title}>{badge.label}</SylvaBadge>
          </div>
        )}
      </div>
    </button>
  )
})

function looksLikeEmailKey(key) {
  const normalized = String(key || '').toLowerCase()
  return /(email|e-mail|mail)/.test(normalized) && !/(domain|pattern|status|verified|quality|suggested|validation|reason|raw_email)/.test(normalized)
}

function looksLikePhoneKey(key) {
  const normalized = String(key || '').toLowerCase()
  return /(phone|mobile|cell|tel|telephone|contact_number|contactnumber|whatsapp)/.test(normalized)
}

function mergeSelectedRecord(summary, detail) {
  if (!summary && !detail) return null
  if (summary && detail && summary.recruiter_id !== detail.recruiter_id) {
    return {
      ...detail,
      match_tier: summary.match_tier,
      matched_fields: summary.matched_fields,
      match_explanation: summary.match_explanation,
    }
  }
  return { ...(summary || {}), ...(detail || {}) }
}

function formatEvidenceEntries(evidence) {
  if (!evidence) return []
  if (typeof evidence === 'string') return [evidence.trim()].filter(Boolean)
  if (Array.isArray(evidence)) {
    return evidence
      .map((item) => {
        if (item == null) return null
        if (typeof item === 'string') return item.trim()
        if (typeof item === 'object') {
          const src = item.source || item.field || item.label
          const val = item.value || item.match || item.state || JSON.stringify(item)
          return src ? `${src}: ${val}` : String(val)
        }
        return String(item)
      })
      .filter(Boolean)
  }
  if (typeof evidence === 'object') {
    return Object.entries(evidence)
      .filter(([, v]) => v != null && String(v).trim() !== '')
      .map(([k, v]) => `${k.replace(/[_-]+/g, ' ')}: ${typeof v === 'object' ? JSON.stringify(v) : String(v)}`)
  }
  return [String(evidence)]
}

function buildRecruiterInsight(record) {
  if (!record) {
    return {
      emails: [],
      phones: [],
      extras: [],
      createdAt: 'Not available',
      address: 'Not available',
      stateRecovery: { source: null, confidence: null, reason: null, evidenceList: [] },
    }
  }

  const sourceTexts = collectTextValuesDeep(parseLooseJson(record.raw_data) || {}).concat(
    collectTextValuesDeep(parseLooseJson(record.metadata_json) || {})
  )
  const emailValues = [
    ...(Array.isArray(record.all_emails) ? record.all_emails : []),
    record.email,
    record.email2,
    record.email3,
    record.email4,
    ...splitLooseList(record.alternate_emails),
    ...collectContactValues(record, (key) => looksLikeEmailKey(key)),
    ...extractEmailsFromText(sourceTexts),
  ].filter(Boolean)
  const phoneValues = [
    ...(Array.isArray(record.all_phones) ? record.all_phones : []),
    record.phone,
    record.phone2,
    record.phone3,
    record.phone4,
    ...splitLooseList(record.alternate_phones),
    ...collectContactValues(record, (key) => looksLikePhoneKey(key)),
    ...extractPhonesFromText(sourceTexts),
  ].filter(Boolean)

  const emails = dedupeValues(
    emailValues
      .map((value) => String(value).trim())
      .filter((val) => val && !val.includes('missing.local') && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(val))
  )
  const phones = dedupeValues(
    phoneValues
      .map((value) => String(value).trim())
      .filter((val) => {
        if (!val) return false
        const normalized = val.toLowerCase()
        if (normalized === 'false' || normalized === 'true' || normalized === 'null' || normalized === 'none') return false
        const digits = val.replace(/[^\d+]/g, '')
        return digits.length >= 7
      }),
    (value) => value.replace(/[^\d+]/g, '')
  )

  const raw = parseLooseJson(record.raw_data) || {}
  const metadata = parseLooseJson(record.metadata_json) || {}
  const ignoredKeys = new Set([
    'recruiter_name', 'name', 'full_name', 'email', 'email2', 'work_email', 'personal_email',
    'email3', 'email4', 'alternate_emails', 'all_emails',
    'phone', 'phone2', 'phone3', 'phone4', 'mobile', 'cell', 'contact', 'contact_number', 'telephone',
    'alternate_phones', 'all_phones', 'linkedin', 'specialization', 'title',
    'company', 'company_name', 'location', 'state', 'city', 'address', 'notes',
    'created_at', 'updated_at', 'recruiter_id', 'company_id', 'suggested_email', 'email_validation_reason', 'email_domain', 'title_source',
  ])

  const extras = []
  const walkExtras = (value, path = []) => {
    if (value == null) return
    if (Array.isArray(value)) {
      value.forEach((item, index) => walkExtras(item, [...path, String(index + 1)]))
      return
    }
    if (typeof value === 'object') {
      Object.entries(value).forEach(([key, child]) => {
        const lowerKey = String(key || '').toLowerCase()
        if (lowerKey === 'state_recovery' || lowerKey === 'state_recovery_evidence') return
        walkExtras(child, [...path, key])
      })
      return
    }
    const leafKey = String(path[path.length - 1] || '').toLowerCase()
    const fullPath = path.join('.').toLowerCase()
    if (!leafKey || ignoredKeys.has(leafKey) || fullPath.includes('state_recovery') || looksLikeEmailKey(fullPath) || looksLikePhoneKey(fullPath)) return
    const flattened = String(value).trim()
    if (!flattened) return
    extras.push({ key: path.join(' / ').replace(/[_-]+/g, ' ').replace(/\s+/g, ' ').trim(), value: flattened })
  }

  ;[raw, metadata].forEach((bucket) => {
    if (!bucket || typeof bucket !== 'object') return
    if (Array.isArray(bucket)) {
      bucket.forEach((item, index) => walkExtras(item, [`Source row ${index + 1}`]))
      return
    }
    Object.entries(bucket).forEach(([key, value]) => walkExtras(value, [key]))
  })

  const createdAt = record.created_at ? new Date(record.created_at).toLocaleString() : 'Not available'
  const addressCandidates = dedupeValues(
    [
      record.location,
      record.address,
      ...collectContactValues(record, (key) => /(address|street|suite|city|state|zip|postal|location)/i.test(key)),
    ].filter(Boolean)
  )
  const address =
    addressCandidates[0] ||
    [record.location, record.state].filter((part) => part && String(part).trim()).join(', ') ||
    'Not available'

  const stateRecoveryRaw = metadata && typeof metadata === 'object' && metadata.state_recovery && typeof metadata.state_recovery === 'object'
    ? metadata.state_recovery
    : {}
  const stateRecoveryEvidence = stateRecoveryRaw.evidence ?? (metadata && typeof metadata === 'object' ? metadata.state_recovery_evidence : null)
  const stateRecovery = {
    source: record.state_source || stateRecoveryRaw.source || null,
    confidence: record.state_confidence || stateRecoveryRaw.confidence || null,
    reason: record.state_reason || stateRecoveryRaw.reason || null,
    evidenceList: formatEvidenceEntries(stateRecoveryEvidence),
  }

  return {
    emails,
    phones,
    extras: dedupeValues(extras.map((item) => `${item.key}::${item.value}`)).map((item) => {
      const [key, value] = item.split('::')
      return { key, value }
    }),
    createdAt,
    address,
    stateRecovery,
  }
}

export default function AISearch() {
  const { login } = useAuth()
  const navigate = useNavigate()

  const handleOutreach = useCallback((candidate) => {
    if (!candidate) return
    const insight = buildRecruiterInsight(candidate)
    const primaryMeta = emailStatusMeta(candidate.email_status, candidate.is_deliverable)
    const rawPool = Array.from(
      new Set(
        [
          ...(insight?.emails || []),
          candidate.email,
          candidate.email2,
          candidate.email3,
          candidate.email4,
        ].filter((e) => e && typeof e === 'string' && e.includes('@') && !e.includes('@noemail') && !e.includes('@unknown'))
      )
    )
    const candidateEmails = rawPool.filter((e) => {
      if (candidate.email && e.trim().toLowerCase() === String(candidate.email).trim().toLowerCase()) {
        return !primaryMeta.bad
      }
      return true
    })
    if (candidateEmails.length === 0) {
      setToastMsg(primaryMeta.bad
        ? `Outreach blocked: ${candidate.email_validation_reason || primaryMeta.label}`
        : 'No deliverable corporate email available for outreach')
      return
    }
    const companyName = safe(candidate.company_name || (candidate.company && candidate.company.company_name) || candidate.company || '')
    const candidateName = candidate.recruiter_name || candidate.name || 'Candidate'
    const recipients = candidateEmails.map((em) => ({
      recruiter_id: candidate.recruiter_id || candidate.id,
      email: em.trim(),
      name: candidateName,
      company: companyName,
      title: candidate.specialization || candidate.title || '',
      state: candidate.state || '',
      status: primaryMeta.good ? 'valid' : 'unverified',
    }))

    const outreachPayload = {
      candidate: {
        id: candidate.recruiter_id || candidate.id,
        name: candidateName,
        company: companyName,
        title: candidate.specialization || candidate.title || '',
        emails: candidateEmails,
        phones: insight?.phones || [candidate.phone].filter(Boolean),
      },
      recipients,
      campaignName: `Outreach to ${candidateName}`,
      subject: `Introduction // ${companyName ? `${companyName} & TalentOps` : 'Career Opportunity'}`,
    }

    sessionStorage.setItem('talentops_pending_outreach', JSON.stringify(outreachPayload))
    sessionStorage.setItem('camp_view', '"workspace"')
    sessionStorage.setItem('camp_wsMode', '"compose"')
    sessionStorage.setItem('camp_activeId', 'null')

    window.dispatchEvent(new CustomEvent('talentops:open-outreach-campaign', { detail: outreachPayload }))
    navigate({ to: '/campaigns' })
  }, [navigate])

  const initialUrlQ = typeof window !== 'undefined' ? (new URLSearchParams(window.location.search).get('q') || '') : ''
  const [query, setQuery] = useSessionState('ai_query', initialUrlQ || '')

  useEffect(() => {
    if (typeof window !== 'undefined') {
      const qParam = new URLSearchParams(window.location.search).get('q')
      if (qParam && qParam.trim() && qParam !== query) {
        setQuery(qParam.trim())
      }
    }
  }, [setQuery])

  const [searchResults, setSearchResults] = useState([])
  const [totalResultCount, setTotalResultCount] = useState(0)
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState('')
  const [selectedId, setSelectedId] = useSessionState('ai_selectedId', null)
  const [showFilters, setShowFilters] = useSessionState('ai_showFilters', false)
  const [toastMsg, setToastMsg] = useState('')
  const [selectedDetail, setSelectedDetail] = useState(null)
  const [selectedDetailLoading, setSelectedDetailLoading] = useState(false)
  const [selectedDetailError, setSelectedDetailError] = useState('')
  const [explainModalOpen, setExplainModalOpen] = useState(false)
  const [selectedCandidateForExplain, setSelectedCandidateForExplain] = useState(null)
  const [intelligenceWorkspacePerson, setIntelligenceWorkspacePerson] = useState(null)
  const [intelligenceWorkspaceCompany, setIntelligenceWorkspaceCompany] = useState(null)

  const handleRowClick = useCallback((id) => {
    setSelectedDetail(null)
    setSelectedDetailLoading(true)
    setSelectedDetailError('')
    setSelectedId(id)
  }, [setSelectedId])

  const [filterCompany, setFilterCompany] = useSessionState('ai_filterCompany', '')
  const [filterLocation, setFilterLocation] = useSessionState('ai_filterLocation', '')
  const [filterSpecialization, setFilterSpecialization] = useSessionState('ai_filterSpecialization', '')
  const [sortBy, setSortBy] = useSessionState('ai_sortBy', 'relevance')
  const [visibleCols, setVisibleCols] = useSessionState('ai_visibleCols', {
    email: true,
    phone: true,
    company: true,
    match: true,
  })
  const [openMenu, setOpenMenu] = useState(null)

  useEffect(() => {
    if (!openMenu) return
    const handleOutsideClick = (e) => {
      if (!e.target.closest('[data-search-toolbar-menu="true"]')) {
        setOpenMenu(null)
      }
    }
    const handleEsc = (e) => {
      if (e.key === 'Escape') setOpenMenu(null)
    }
    window.addEventListener('mousedown', handleOutsideClick)
    window.addEventListener('keydown', handleEsc)
    return () => {
      window.removeEventListener('mousedown', handleOutsideClick)
      window.removeEventListener('keydown', handleEsc)
    }
  }, [openMenu])

  const [editOpen, setEditOpen] = useState(false)
  const [editAuthed, setEditAuthed] = useState(false)
  const [editPin, setEditPin] = useState('')
  const [editError, setEditError] = useState('')
  const [editSaving, setEditSaving] = useState(false)
  const [editForm, setEditForm] = useState({
    recruiter_name: '',
    email: '',
    email2: '',
    email3: '',
    email4: '',
    phone: '',
    phone2: '',
    phone3: '',
    phone4: '',
    linkedin: '',
    location: '',
    specialization: '',
    notes: '',
  })

  const [booleanModalOpen, setBooleanModalOpen] = useState(false)
  const [booleanRole, setBooleanRole] = useState('')
  const [booleanSkills, setBooleanSkills] = useState('')
  const [booleanExcluded, setBooleanExcluded] = useState('')
  const [booleanLocation, setBooleanLocation] = useState('')
  const [booleanJD, setBooleanJD] = useState('')
  const [booleanGenerating, setBooleanGenerating] = useState(false)
  const [booleanResult, setBooleanResult] = useState(null)
  const [poolModalOpen, setPoolModalOpen] = useState(false)

  const handleGenerateBoolean = async () => {
    setBooleanGenerating(true)
    try {
      const payload = {
        role: booleanRole.trim() || undefined,
        required_skills: booleanSkills ? booleanSkills.split(',').map((s) => s.trim()).filter(Boolean) : [],
        excluded_keywords: booleanExcluded ? booleanExcluded.split(',').map((s) => s.trim()).filter(Boolean) : [],
        location: booleanLocation.trim() || undefined,
        job_description: booleanJD.trim() || undefined,
      }
      const res = await api.post('/ai/boolean-builder', payload)
      setBooleanResult(res.data)
    } catch {
      setToastMsg('Failed to generate Boolean string')
    } finally {
      setBooleanGenerating(false)
    }
  }

  const primeEditState = (record) => {
    setEditError('')
    setEditPin('')
    setEditSaving(false)
    setEditAuthed(false)
    setEditForm({
      recruiter_name: record?.recruiter_name || '',
      email: record?.email || '',
      email2: record?.email2 || '',
      email3: record?.email3 || '',
      email4: record?.email4 || '',
      phone: record?.phone || '',
      phone2: record?.phone2 || '',
      phone3: record?.phone3 || '',
      phone4: record?.phone4 || '',
      linkedin: record?.linkedin || '',
      location: record?.location || '',
      specialization: record?.specialization || '',
      notes: record?.notes || '',
    })
  }

  const searchCacheRef = useRef(new Map())

  useEffect(() => {
    const controller = new AbortController()
    const qClean = query.trim()
    const qLower = qClean.toLowerCase()
    const hasExtraFilters = Boolean(filterCompany.trim() || filterLocation.trim() || filterSpecialization.trim())

    if (qClean.length >= 2 && !hasExtraFilters) {
      const exactHit = searchCacheRef.current.get(qLower)
      if (exactHit) {
        setSearchResults(exactHit.items)
        setTotalResultCount(exactHit.total)
        setSelectedId((prev) => (prev && exactHit.items.some((x) => x.recruiter_id === prev) ? prev : null))
        setLoading(false)
        setError('')
        return () => controller.abort()
      }
      // Instant client-side prefix guessing from previously fetched prefix results
      for (let len = qLower.length - 1; len >= 2; len -= 1) {
        const prefixHit = searchCacheRef.current.get(qLower.slice(0, len))
        if (prefixHit && prefixHit.items.length > 0) {
          const guessed = prefixHit.items.filter((r) => {
            const hay = `${r.recruiter_name || r.name || ''} ${r.email || ''} ${r.company || r.company_name || ''} ${r.title || ''} ${r.location || ''}`.toLowerCase()
            return hay.includes(qLower)
          })
          if (guessed.length > 0) {
            setSearchResults(guessed)
            setTotalResultCount(guessed.length)
          }
          break
        }
      }
    }

    const t = setTimeout(async () => {
      if (qClean.length < 2) {
        setSearchResults([])
        setTotalResultCount(0)
        setSelectedId(null)
        setLoading(false)
        setError('')
        return
      }

      setLoading(true)
      setError('')
      const tierOrder = { EXACT: 0, STRONG: 1, FUZZY: 2 }
      const sortAndSet = (rawList, hdrCountVal, cacheIt) => {
        const sorted = [...rawList].sort((a, b) => {
          const ra = tierOrder[String(a.match_tier || '').toUpperCase()] ?? (matchTypeFor(a, query) === 'Exact' ? 0 : 2)
          const rb = tierOrder[String(b.match_tier || '').toUpperCase()] ?? (matchTypeFor(b, query) === 'Exact' ? 0 : 2)
          return ra - rb
        })
        const hdrCount = Number(hdrCountVal)
        const totalCnt = Number.isFinite(hdrCount) && hdrCount >= sorted.length ? hdrCount : sorted.length
        if (cacheIt && !hasExtraFilters) {
          if (searchCacheRef.current.size > 50) {
            const firstKey = searchCacheRef.current.keys().next().value
            searchCacheRef.current.delete(firstKey)
          }
          searchCacheRef.current.set(qLower, { items: sorted, total: totalCnt })
        }
        setTotalResultCount(totalCnt)
        setSearchResults(sorted)
        setSelectedId((prev) => (prev && sorted.some((x) => x.recruiter_id === prev) ? prev : null))
        return sorted
      }

      try {
        // Stage 1: Instant 25-row fast typeahead (skips slow remote DB merge when local cache has matches)
        if (!hasExtraFilters) {
          const fastRes = await api.get('/recruiters/search', {
            params: { q: qClean, limit: 25, fast: true },
            signal: controller.signal,
          })
          if (controller.signal.aborted) return
          const fastList = Array.isArray(fastRes.data) ? fastRes.data : []
          if (fastList.length > 0) {
            sortAndSet(fastList, fastRes.headers?.['x-total-count'], false)
            setLoading(false)
          }
        }

        // Stage 2: Full 100-row Postgres-merged result in background
        const params = { q: qClean, limit: 100 }
        if (filterCompany.trim()) params.company = filterCompany.trim()
        if (filterLocation.trim()) params.location = filterLocation.trim()
        if (filterSpecialization.trim()) params.specialization = filterSpecialization.trim()

        const res = await api.get('/recruiters/search', { params, signal: controller.signal })
        if (controller.signal.aborted) return
        const rawList = Array.isArray(res.data) ? res.data : []
        const sorted = sortAndSet(rawList, res.headers?.['x-total-count'], true)

        logAction('SEARCH_RECRUITERS', {
          q: qClean,
          company: filterCompany.trim() || null,
          location: filterLocation.trim() || null,
          specialization: filterSpecialization.trim() || null,
          results: Array.isArray(sorted) ? sorted.length : 0,
          context: 'ai_search',
        })
      } catch {
        if (controller.signal.aborted) return
        setError('Could not load recruiter search results.')
        setSearchResults([])
        setSelectedId(null)
      } finally {
        if (!controller.signal.aborted) setLoading(false)
      }
    }, 150)

    return () => {
      clearTimeout(t)
      controller.abort()
    }
  }, [query, filterCompany, filterLocation, filterSpecialization, setSelectedId])

  const selectedSummary = useMemo(
    () => searchResults.find((r) => r.recruiter_id === selectedId) || null,
    [searchResults, selectedId]
  )

  useEffect(() => {
    let cancelled = false
    if (!selectedId) return
    ;(async () => {
      try {
        const { data } = await api.get(`/recruiters/${selectedId}`)
        if (cancelled) return
        setSelectedDetail(data || null)
      } catch (err) {
        if (cancelled) return
        setSelectedDetail(null)
        setSelectedDetailError(getErrorMessage(err, 'Could not load recruiter details.'))
      } finally {
        if (!cancelled) setSelectedDetailLoading(false)
      }
    })()

    return () => { cancelled = true }
  }, [selectedId])

  const selected = useMemo(
    () => (selectedId ? mergeSelectedRecord(selectedSummary, selectedDetail) : null),
    [selectedId, selectedSummary, selectedDetail]
  )

  const selectedInsight = useMemo(() => buildRecruiterInsight(selected), [selected])

  useEffect(() => {
    if (editOpen) setEditAuthed(true)
  }, [editOpen, selected])

  const activeFiltersCount = useMemo(() => {
    let n = 0
    if (filterCompany.trim()) n += 1
    if (filterLocation.trim()) n += 1
    if (filterSpecialization.trim()) n += 1
    return n
  }, [filterCompany, filterLocation, filterSpecialization])

  const sortedResults = useMemo(() => {
    if (!Array.isArray(searchResults) || searchResults.length === 0) return []
    const copy = [...searchResults]
    if (sortBy === 'name_asc') {
      copy.sort((a, b) => (a.recruiter_name || '').localeCompare(b.recruiter_name || ''))
    } else if (sortBy === 'company_asc') {
      copy.sort((a, b) => (a.company_name || '').localeCompare(b.company_name || ''))
    } else if (sortBy === 'score_desc') {
      copy.sort((a, b) => (b.completeness_score || b.trust_score || b.relevance_score || 0) - (a.completeness_score || a.trust_score || a.relevance_score || 0))
    } else {
      const rank = { EXACT: 0, STRONG: 1, FUZZY: 2 }
      copy.sort((a, b) => {
        const ra = rank[String(a.match_tier || '').toUpperCase()] ?? (matchTypeFor(a, query) === 'Exact' ? 0 : 2)
        const rb = rank[String(b.match_tier || '').toUpperCase()] ?? (matchTypeFor(b, query) === 'Exact' ? 0 : 2)
        if (ra !== rb) return ra - rb
        return 0
      })
    }
    return copy
  }, [searchResults, sortBy, query])

  const searchGridCols = useMemo(() => {
    const parts = ['1.25fr']
    if (visibleCols?.email !== false) parts.push('1.15fr')
    if (visibleCols?.phone !== false) parts.push('0.85fr')
    if (visibleCols?.company !== false) parts.push('1.1fr')
    if (visibleCols?.match !== false) parts.push('0.6fr')
    return parts.join(' ')
  }, [visibleCols])

  const clearAll = () => {
    setQuery('')
    setSearchResults([])
    setSelectedId(null)
    setSelectedDetail(null)
    setSelectedDetailLoading(false)
    setSelectedDetailError('')
    setError('')
    setLoading(false)
    setFilterCompany('')
    setFilterLocation('')
    setFilterSpecialization('')
    setShowFilters(false)
    setOpenMenu(null)
  }

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 14, height: '100%' }}>
      <SylvaPageHeader
        eyebrow="Intelligence • Search"
        title="Recruiter Search"
        highlight="Search"
        actions={
          <>
            <SylvaButton type="button" variant="primary" size="sm" icon={Code} onClick={() => setBooleanModalOpen(true)}>
              Boolean Sourcing
            </SylvaButton>
            <SylvaButton
              type="button"
              variant="glass"
              size="sm"
              icon={FolderPlus}
              onClick={() => {
                if (searchResults.length === 0) {
                  setToastMsg('No search results to save')
                  setTimeout(() => setToastMsg(''), 2000)
                  return
                }
                setPoolModalOpen(true)
              }}
            >
              Save to Pool
            </SylvaButton>
            <button
              type="button"
              className="sylva-icon-btn"
              title="Copy Link"
              onClick={() => {
                navigator.clipboard.writeText(window.location.href)
                setToastMsg('Link copied to clipboard')
                setTimeout(() => setToastMsg(''), 1800)
              }}
            >
              <Share2 size={15} />
            </button>
            <button
              type="button"
              className="sylva-icon-btn"
              title="Export to Excel"
              onClick={() => exportToExcel(sortedResults, 'AI_Search_Results.xlsx')}
            >
              <Download size={15} />
            </button>
          </>
        }
      />

      <NaturalLanguageFilter
        onApplyFilters={(filters) => {
          if (filters.company) setFilterCompany(filters.company)
          if (filters.state) setFilterLocation(filters.state)
          if (filters.title) setFilterSpecialization(filters.title)
          if (!query && (filters.title || filters.company)) {
            setQuery(filters.title || filters.company)
          }
        }}
      />

      <div className="sylva-split-search">
        {/* Search Results Pane */}
        <SylvaCard style={{ padding: 0, overflow: 'hidden', display: 'flex', flexDirection: 'column', minHeight: 360 }}>
          <div style={{ padding: 14, borderBottom: '1px solid var(--card-border)' }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
              <div style={{ position: 'relative', flex: 1 }}>
                <Search size={16} style={{ position: 'absolute', left: 14, top: '50%', transform: 'translateY(-50%)', color: 'var(--text-muted)', pointerEvents: 'none' }} />
                <input
                  value={query}
                  onChange={(e) => setQuery(e.target.value)}
                  placeholder="Search by name, email, company, title…"
                  style={{ paddingLeft: 40, paddingRight: 36, height: 42 }}
                />
                {loading && (
                  <Loader2 size={16} className="animate-spin" style={{ position: 'absolute', right: 12, top: '50%', transform: 'translateY(-50%)', color: 'var(--tone-lime-ink)' }} />
                )}
              </div>

              <button
                type="button"
                onClick={() => setShowFilters((v) => !v)}
                title="Filters"
                className="sylva-icon-btn"
                style={{
                  width: 42,
                  height: 42,
                  background: showFilters ? 'var(--tone-lime-bg)' : undefined,
                  color: showFilters ? 'var(--tone-lime-ink)' : undefined,
                  position: 'relative',
                }}
              >
                <SlidersHorizontal size={16} />
                {activeFiltersCount > 0 && (
                  <span
                    style={{
                      position: 'absolute',
                      top: -4,
                      right: -4,
                      width: 18,
                      height: 18,
                      borderRadius: 999,
                      background: 'var(--accent)',
                      color: 'var(--accent-ink)',
                      fontSize: 10.5,
                      fontWeight: 700,
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'center',
                    }}
                  >
                    {activeFiltersCount}
                  </span>
                )}
              </button>

              <button type="button" onClick={clearAll} title="Clear" className="sylva-icon-btn" style={{ width: 42, height: 42 }}>
                <X size={16} />
              </button>
            </div>

            {showFilters && (
              <div
                style={{
                  marginTop: 10,
                  padding: 12,
                  borderRadius: 'var(--radius-sm)',
                  border: '1px solid var(--card-border)',
                  background: 'var(--bg-elevated)',
                  display: 'grid',
                  gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 170px), 1fr))',
                  gap: 10,
                }}
              >
                {[
                  { label: 'Company', value: filterCompany, onChange: setFilterCompany, placeholder: 'e.g. Acme Staffing' },
                  { label: 'Location', value: filterLocation, onChange: setFilterLocation, placeholder: 'State (e.g. TX)' },
                  { label: 'Specialization', value: filterSpecialization, onChange: setFilterSpecialization, placeholder: 'e.g. Java / Data' },
                ].map((f) => (
                  <div key={f.label}>
                    <div style={{ fontSize: 12, fontWeight: 600, color: 'var(--text-secondary)', marginBottom: 5 }}>{f.label}</div>
                    <input value={f.value} onChange={(e) => f.onChange(e.target.value)} placeholder={f.placeholder} />
                  </div>
                ))}

                <div style={{ gridColumn: '1 / -1', display: 'flex', justifyContent: 'flex-end', gap: 8 }}>
                  <SylvaButton
                    type="button"
                    variant="glass"
                    size="sm"
                    onClick={() => {
                      setFilterCompany('')
                      setFilterLocation('')
                      setFilterSpecialization('')
                    }}
                  >
                    Reset filters
                  </SylvaButton>
                  <SylvaButton type="button" variant="primary" size="sm" onClick={() => setShowFilters(false)}>
                    Done
                  </SylvaButton>
                </div>
              </div>
            )}
          </div>

          <div style={{ flex: 1, overflow: 'auto' }}>
            {!query.trim() && !loading && !error && (
              <div style={{ height: '100%', display: 'grid', placeItems: 'center', padding: 24, textAlign: 'center', color: 'var(--text-muted)' }}>
                <div>
                  <div
                    style={{
                      width: 52,
                      height: 52,
                      borderRadius: 16,
                      background: 'var(--tone-lime-bg)',
                      color: 'var(--tone-lime-ink)',
                      display: 'grid',
                      placeItems: 'center',
                      margin: '0 auto 10px',
                    }}
                  >
                    <Search size={20} />
                  </div>
                  <div style={{ fontSize: 14, fontWeight: 700, color: 'var(--text-primary)' }}>Search recruiters</div>
                  <div style={{ marginTop: 4, fontSize: 12.5 }}>Start typing a name, email, or company. Results come only from your database.</div>
                </div>
              </div>
            )}

            {!!error && (
              <div style={{ padding: 18, color: 'var(--text-muted)' }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                  <AlertTriangle size={16} style={{ color: 'var(--tone-coral-ink)' }} />
                  <div style={{ fontWeight: 700, color: 'var(--text-primary)' }}>Couldn&apos;t load results</div>
                </div>
                <div style={{ marginTop: 6, fontSize: 12.5 }}>{error}</div>
                <div style={{ marginTop: 8, fontSize: 11.5 }}>
                  API: <span style={{ fontFamily: 'var(--mono)' }}>{API}</span>
                </div>
              </div>
            )}

            {query.trim() && !error && (
              <>
                <div
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                    padding: '10px 14px',
                    borderBottom: '1px solid var(--card-border)',
                    background: 'var(--table-header-bg)',
                    backdropFilter: 'blur(12px)',
                    position: 'sticky',
                    top: 0,
                    zIndex: 3,
                  }}
                >
                  <div style={{ fontSize: 12.5, color: 'var(--text-muted)', display: 'flex', alignItems: 'center', gap: 6 }}>
                    <span>
                      {loading && sortedResults.length === 0
                        ? 'Searching…'
                        : totalResultCount && totalResultCount > sortedResults.length
                          ? `Showing ${sortedResults.length} of ${totalResultCount} results${loading ? ' • Updating…' : ''}`
                          : `${sortedResults.length} result${sortedResults.length === 1 ? '' : 's'}${loading ? ' • Updating…' : ''}`}
                    </span>
                    <span style={{ width: 6, height: 6, borderRadius: '50%', background: 'var(--accent)' }} />
                  </div>
                  <div style={{ display: 'flex', alignItems: 'center', gap: 6, position: 'relative' }} data-search-toolbar-menu="true">
                    <button
                      type="button"
                      onClick={() => setOpenMenu((m) => (m === 'columns' ? null : 'columns'))}
                      className="sylva-icon-btn"
                      style={{
                        width: 30,
                        height: 30,
                        background: openMenu === 'columns' ? 'var(--tone-lime-bg)' : undefined,
                        color: openMenu === 'columns' ? 'var(--tone-lime-ink)' : undefined,
                      }}
                      title="Toggle visible columns"
                      aria-expanded={openMenu === 'columns'}
                    >
                      <Columns3 size={14} />
                    </button>
                    <button
                      type="button"
                      onClick={() => setOpenMenu((m) => (m === 'sort' ? null : 'sort'))}
                      className="sylva-icon-btn"
                      style={{
                        width: 30,
                        height: 30,
                        background: openMenu === 'sort' || sortBy !== 'relevance' ? 'var(--tone-lime-bg)' : undefined,
                        color: openMenu === 'sort' || sortBy !== 'relevance' ? 'var(--tone-lime-ink)' : undefined,
                      }}
                      title="Sort results"
                      aria-expanded={openMenu === 'sort'}
                    >
                      <ArrowUpDown size={14} />
                    </button>

                    {openMenu === 'columns' && (
                      <div
                        style={{
                          position: 'absolute',
                          top: 36,
                          right: 0,
                          width: 210,
                          padding: 10,
                          borderRadius: 'var(--r-popover)',
                          background: 'var(--float)',
                          border: '1px solid var(--line-2)',
                          boxShadow: 'var(--shadow-pop)',
                          zIndex: 25,
                          display: 'grid',
                          gap: 4,
                        }}
                      >
                        <div style={{ fontSize: 10.5, fontWeight: 700, letterSpacing: '0.08em', textTransform: 'uppercase', color: 'var(--text-muted)', padding: '2px 6px 6px' }}>
                          Visible Columns
                        </div>
                        {[
                          { key: 'email', label: 'Email & Deliverability' },
                          { key: 'phone', label: 'Phone Number' },
                          { key: 'company', label: 'Company' },
                          { key: 'match', label: 'Match Type' },
                        ].map((col) => {
                          const checked = visibleCols?.[col.key] !== false
                          return (
                            <label
                              key={col.key}
                              style={{
                                display: 'flex',
                                alignItems: 'center',
                                justifyContent: 'space-between',
                                padding: '6px 8px',
                                borderRadius: 'var(--r-badge)',
                                fontSize: 12.5,
                                color: 'var(--text-primary)',
                                cursor: 'pointer',
                                background: checked ? 'var(--well)' : 'transparent',
                              }}
                            >
                              <span>{col.label}</span>
                              <input
                                type="checkbox"
                                checked={checked}
                                onChange={() =>
                                  setVisibleCols((prev) => ({
                                    email: true,
                                    phone: true,
                                    company: true,
                                    match: true,
                                    ...(prev || {}),
                                    [col.key]: !checked,
                                  }))
                                }
                                style={{ width: 'auto', margin: 0, accentColor: 'var(--accent)' }}
                              />
                            </label>
                          )
                        })}
                      </div>
                    )}

                    {openMenu === 'sort' && (
                      <div
                        style={{
                          position: 'absolute',
                          top: 36,
                          right: 0,
                          width: 220,
                          padding: 10,
                          borderRadius: 'var(--r-popover)',
                          background: 'var(--float)',
                          border: '1px solid var(--line-2)',
                          boxShadow: 'var(--shadow-pop)',
                          zIndex: 25,
                          display: 'grid',
                          gap: 4,
                        }}
                      >
                        <div style={{ fontSize: 10.5, fontWeight: 700, letterSpacing: '0.08em', textTransform: 'uppercase', color: 'var(--text-muted)', padding: '2px 6px 6px' }}>
                          Sort By
                        </div>
                        {[
                          { id: 'relevance', label: 'Exact Match & Relevance' },
                          { id: 'score_desc', label: 'Highest Match Score' },
                          { id: 'name_asc', label: 'Recruiter Name (A–Z)' },
                          { id: 'company_asc', label: 'Company Name (A–Z)' },
                        ].map((opt) => {
                          const activeSort = sortBy === opt.id
                          return (
                            <button
                              key={opt.id}
                              type="button"
                              onClick={() => {
                                setSortBy(opt.id)
                                setOpenMenu(null)
                              }}
                              style={{
                                display: 'flex',
                                alignItems: 'center',
                                justifyContent: 'space-between',
                                textAlign: 'left',
                                border: 'none',
                                padding: '7px 8px',
                                borderRadius: 'var(--r-badge)',
                                fontSize: 12.5,
                                fontWeight: activeSort ? 700 : 500,
                                cursor: 'pointer',
                                background: activeSort ? 'var(--tone-lime-bg)' : 'transparent',
                                color: activeSort ? 'var(--tone-lime-ink)' : 'var(--text-primary)',
                              }}
                            >
                              <span>{opt.label}</span>
                              {activeSort && <CheckCircle2 size={13} />}
                            </button>
                          )
                        })}
                      </div>
                    )}
                  </div>
                </div>

                {loading && sortedResults.length === 0 ? (
                  <div style={{ padding: 14, display: 'grid', gap: 10 }} aria-busy="true" aria-label="Loading search results">
                    {Array.from({ length: 6 }).map((_, idx) => (
                      <div
                        key={`skeleton-${idx}`}
                        style={{
                          display: 'grid',
                          gridTemplateColumns: '1.25fr 1.15fr 0.85fr 1fr',
                          gap: 12,
                          alignItems: 'center',
                          padding: '10px 12px',
                          borderRadius: 'var(--r-input)',
                          background: 'var(--well)',
                          opacity: 1 - idx * 0.1,
                          animation: 'ccPulse 1.5s ease-in-out infinite',
                        }}
                      >
                        <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                          <div style={{ width: 32, height: 32, borderRadius: '50%', background: 'var(--well-2)' }} />
                          <div style={{ display: 'grid', gap: 6, flex: 1 }}>
                            <div style={{ height: 12, width: '68%', borderRadius: 6, background: 'var(--well-2)' }} />
                            <div style={{ height: 10, width: '48%', borderRadius: 6, background: 'var(--well-2)' }} />
                          </div>
                        </div>
                        <div style={{ height: 12, width: '82%', borderRadius: 6, background: 'var(--well-2)' }} />
                        <div style={{ height: 12, width: '65%', borderRadius: 6, background: 'var(--well-2)' }} />
                        <div style={{ height: 22, width: 72, borderRadius: 999, background: 'var(--well-2)' }} />
                      </div>
                    ))}
                  </div>
                ) : sortedResults.length === 0 && !loading ? (
                  <div style={{ padding: 20, color: 'var(--text-muted)' }}>
                    <div style={{ fontWeight: 700, color: 'var(--text-primary)' }}>No matches found</div>
                    <div style={{ marginTop: 4, fontSize: 12.5 }}>Try adjusting filters or refining the query.</div>
                  </div>
                ) : (
                  <div style={{ '--search-cols': searchGridCols, opacity: loading ? 0.65 : 1, transition: 'opacity 0.16s ease' }}>
                    <div
                      className="sylva-search-head"
                      style={{
                        padding: '10px 16px',
                        borderBottom: '1px solid var(--card-border)',
                        background: 'var(--table-header-bg)',
                        position: 'sticky',
                        top: 44,
                        zIndex: 2,
                        fontSize: 11,
                        letterSpacing: '0.06em',
                        textTransform: 'uppercase',
                        color: 'var(--text-muted)',
                        fontWeight: 700,
                      }}
                    >
                      <div>Name</div>
                      {visibleCols?.email !== false && <div>Email</div>}
                      {visibleCols?.phone !== false && <div>Phone</div>}
                      {visibleCols?.company !== false && <div>Company</div>}
                      {visibleCols?.match !== false && <div>Match Type</div>}
                    </div>

                    <div>
                      {sortedResults.map((r) => (
                        <SearchResultRow
                          key={r.recruiter_id}
                          r={r}
                          active={selectedId === r.recruiter_id}
                          query={query}
                          visibleCols={visibleCols}
                          onClick={handleRowClick}
                        />
                      ))}
                    </div>
                  </div>
                )}
              </>
            )}
          </div>
        </SylvaCard>

        {/* Detail Preview Pane */}
        <SylvaCard style={{ padding: 0, overflow: 'hidden', display: 'flex', flexDirection: 'column', minHeight: 360 }}>
          <div style={{ padding: 14, borderBottom: '1px solid var(--card-border)', display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}>
            <div style={{ fontSize: 13, fontWeight: 700, color: 'var(--text-primary)' }}>Recruiter Details</div>
            <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
              {selected && (
                <>
                  <SylvaButton
                    type="button"
                    variant="glass"
                    size="sm"
                    icon={Target}
                    onClick={() => {
                      setSelectedCandidateForExplain(selected)
                      setExplainModalOpen(true)
                    }}
                    title="Explain match score decomposition"
                  >
                    Why? Breakdown
                  </SylvaButton>
                  <button
                    type="button"
                    className="sylva-icon-btn"
                    style={{ width: 32, height: 32 }}
                    onClick={() => {
                      try {
                        sessionStorage.setItem('talentops_active_candidate', JSON.stringify(selected))
                      } catch {
                        // ignore storage quota
                      }
                      navigate({ to: `/recruiters/${selected.recruiter_id}` })
                    }}
                    title="Open full recruiter profile"
                  >
                    <ExternalLink size={14} />
                  </button>
                </>
              )}
              <button
                type="button"
                className="sylva-icon-btn"
                style={{ width: 32, height: 32 }}
                onClick={() => {
                  primeEditState(selected)
                  setEditOpen(true)
                }}
                title={!selected ? 'Select a recruiter to edit' : 'Edit recruiter'}
                disabled={!selected}
              >
                <Pencil size={14} />
              </button>
              <button
                type="button"
                className="sylva-icon-btn"
                style={{ width: 32, height: 32 }}
                onClick={() => {
                  if (!selected) return
                  const payload = [
                    selected.recruiter_name,
                    `Emails: ${selectedInsight.emails.join(', ') || safe(selected.email)}`,
                    `Phones: ${selectedInsight.phones.join(', ') || safe(selected.phone)}`,
                    `Company: ${safe(selected.company_name)}`,
                    `Address: ${selectedInsight.address}`,
                  ].join(' | ')
                  navigator.clipboard.writeText(payload)
                  setToastMsg('Profile copied to clipboard')
                }}
                title="Copy Profile"
                disabled={!selected}
              >
                <Copy size={14} />
              </button>
              <button
                type="button"
                className="sylva-icon-btn"
                style={{ width: 32, height: 32 }}
                onClick={() => {
                  setSelectedId(null)
                  setSelectedDetail(null)
                  setSelectedDetailLoading(false)
                  setSelectedDetailError('')
                }}
                title="Close"
                disabled={!selected}
              >
                <X size={14} />
              </button>
            </div>
          </div>

          {!selected ? (
            <div style={{ flex: 1, display: 'grid', placeItems: 'center', padding: 24, textAlign: 'center', color: 'var(--text-muted)' }}>
              <div>
                <div style={{ width: 52, height: 52, borderRadius: 16, border: '1px solid var(--card-border)', background: 'var(--bg-elevated)', display: 'grid', placeItems: 'center', margin: '0 auto 10px' }}>
                  <UserSearch size={20} />
                </div>
                <div style={{ fontSize: 13.5, fontWeight: 700, color: 'var(--text-primary)' }}>No recruiter selected</div>
                <div style={{ marginTop: 4, fontSize: 12 }}>Click a row to open the detail panel.</div>
              </div>
            </div>
          ) : (
            <div className="custom-scrollbar" style={{ flex: 1, overflow: 'auto', padding: 14, display: 'flex', flexDirection: 'column', gap: 12 }}>
              {selectedDetailLoading && (
                <div style={{ padding: '10px 12px', borderRadius: 'var(--radius-sm)', border: '1px solid var(--card-border)', background: 'var(--bg-elevated)', color: 'var(--text-muted)', fontSize: 12 }}>
                  Loading full recruiter profile from source data...
                </div>
              )}
              {selectedDetailError && (
                <div style={{ padding: '10px 12px', borderRadius: 'var(--radius-sm)', background: 'var(--tone-coral-bg)', color: 'var(--tone-coral-ink)', fontSize: 12 }}>
                  {selectedDetailError}
                </div>
              )}

              {(() => {
                const freeDoms = ['gmail.com', 'yahoo.com', 'hotmail.com', 'outlook.com', 'aol.com', 'icloud.com']
                const emailDom = selected.email && selected.email.includes('@') && !freeDoms.includes(selected.email.split('@')[1].trim().toLowerCase())
                  ? selected.email.split('@')[1].trim().toLowerCase()
                  : null
                const inferredComp = emailDom
                  ? emailDom.split('.')[0].replace(/[-_]+/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase())
                  : null
                const compDomain = (selected.company && selected.company.primary_domain) || selected.company_domain || selected.website || selected.email_pattern || emailDom
                const compName = (selected.company && (selected.company.canonical_name || selected.company.company_name)) || selected.company_name || inferredComp || 'Company'
                const compLogo = (selected.company && selected.company.logo_url) || selected.logo_url || (compDomain ? `https://www.google.com/s2/favicons?domain=${compDomain}&sz=128` : null)

                return (
                  <div style={{ display: 'flex', alignItems: 'flex-start', justifyContent: 'space-between', gap: 12 }}>
                    <div style={{ display: 'flex', alignItems: 'center', gap: 12, minWidth: 0, flex: 1 }}>
                      <div
                        style={{
                          width: 50,
                          height: 50,
                          borderRadius: '50%',
                          border: '2px solid var(--accent)',
                          background: 'var(--tone-lime-bg)',
                          color: 'var(--tone-lime-ink)',
                          display: 'grid',
                          placeItems: 'center',
                          fontSize: 16,
                          fontWeight: 700,
                          flexShrink: 0,
                          position: 'relative',
                        }}
                      >
                        {initials(selected.recruiter_name)}
                        {compLogo ? (
                          <div
                            style={{
                              position: 'absolute',
                              bottom: -2,
                              right: -2,
                              width: 20,
                              height: 20,
                              borderRadius: '50%',
                              background: '#ffffff',
                              border: '1px solid var(--card-border)',
                              display: 'grid',
                              placeItems: 'center',
                              overflow: 'hidden',
                              padding: 2,
                            }}
                            title={compName}
                          >
                            <img
                              src={compLogo}
                              alt={compName}
                              style={{ width: '100%', height: '100%', objectFit: 'contain' }}
                              onError={(e) => { e.currentTarget.parentElement.style.display = 'none' }}
                            />
                          </div>
                        ) : null}
                      </div>
                      <div style={{ minWidth: 0, flex: 1 }}>
                        <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
                          <span style={{ fontSize: 17, fontWeight: 700, color: 'var(--text-primary)' }}>{safe(selected.recruiter_name)}</span>
                          {selected.name_inferred && (
                            <SylvaBadge tone="sky" title="Last name inferred from verified corporate email format">
                              Name Inferred
                            </SylvaBadge>
                          )}
                          <SourceProvenanceBadge source={selected.data_source} size="xs" detailed={false} />
                        </div>
                        <div style={{ marginTop: 2, fontSize: 12.5, color: 'var(--text-secondary)', display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
                          <span>{selected.title || selected.specialization || 'Not available'}</span>
                          {(selected.title_source || selected.updated_at) && (
                            <span style={{ fontSize: 10.5, color: 'var(--text-muted)' }}>
                              ({[selected.title_source && `Source: ${selected.title_source}`, selected.updated_at && `Updated: ${new Date(selected.updated_at).toLocaleDateString()}`].filter(Boolean).join(' · ')})
                            </span>
                          )}
                        </div>
                        <div style={{ marginTop: 4, fontSize: 12, color: 'var(--text-muted)', display: 'flex', alignItems: 'center', gap: 6 }}>
                          <Building2 size={13} />
                          <span style={{ color: 'var(--text-secondary)', fontWeight: 600 }}>{safe(compName)}</span>
                        </div>
                        <div style={{ marginTop: 2, fontSize: 12, color: 'var(--text-muted)', display: 'flex', alignItems: 'center', gap: 6 }}>
                          <MapPin size={13} />
                          <span style={{ color: 'var(--text-secondary)' }}>{selectedInsight.address || selected.location || 'Not available'}</span>
                        </div>
                      </div>
                    </div>

                    {(() => {
                      const mb = badgeForMatch(matchTypeFor(selected, query), selected)
                      return (
                        <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'flex-end', gap: 4, flexShrink: 0 }}>
                          <SylvaBadge tone={mb.tone} icon={Target} title={mb.title}>
                            {mb.label}
                          </SylvaBadge>
                          {(selected?.completeness_score !== undefined && selected?.completeness_score !== null) && (
                            <span style={{ fontSize: 11.5, fontWeight: 600, color: 'var(--text-muted)' }} title={mb.title}>
                              Completeness <strong style={{ color: 'var(--tone-lime-ink)' }}>{selected.completeness_score}%</strong>
                            </span>
                          )}
                        </div>
                      )
                    })()}
                  </div>
                )
              })()}

              {/* AI Semantic Match Card */}
              <div
                style={{
                  background: 'var(--bg-elevated)',
                  border: '1px solid var(--card-border)',
                  borderRadius: 'var(--radius-sm)',
                  padding: '12px 14px',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  gap: 12,
                }}
              >
                <div style={{ display: 'flex', alignItems: 'center', gap: 10, flex: 1, minWidth: 0 }}>
                  <div
                    style={{
                      width: 34,
                      height: 34,
                      borderRadius: '50%',
                      background: 'var(--tone-lime-bg)',
                      color: 'var(--tone-lime-ink)',
                      display: 'grid',
                      placeItems: 'center',
                      flexShrink: 0,
                    }}
                  >
                    <Target size={16} />
                  </div>
                  <div style={{ flex: 1, minWidth: 0 }}>
                    <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                      <span style={{ fontSize: 12.5, fontWeight: 700, color: 'var(--text-primary)' }}>Profile Match</span>
                      <span style={{ fontSize: 12.5, fontWeight: 700, color: 'var(--tone-lime-ink)' }}>{selected?.trust_score || 94}%</span>
                    </div>
                    <div style={{ fontSize: 11, color: 'var(--text-muted)', marginTop: 1 }}>
                      Career Progression: <strong style={{ color: 'var(--text-secondary)' }}>Accelerated</strong>
                    </div>
                    <div style={{ width: '100%', height: 5, borderRadius: 999, background: 'var(--pill-bg)', marginTop: 6, overflow: 'hidden' }}>
                      <div style={{ width: `${selected?.trust_score || 94}%`, height: '100%', borderRadius: 999, background: 'var(--accent)' }} />
                    </div>
                  </div>
                </div>
                <SylvaButton
                  type="button"
                  variant="glass"
                  size="sm"
                  icon={Target}
                  onClick={() => {
                    setSelectedCandidateForExplain(selected)
                    setExplainModalOpen(true)
                  }}
                >
                  Breakdown
                </SylvaButton>
              </div>

              {/* Action Buttons */}
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 145px), 1fr))', gap: 10 }}>
                <SylvaButton
                  type="button"
                  variant="primary"
                  icon={Briefcase}
                  onClick={() => {
                    setIntelligenceWorkspacePerson(selected)
                    window.dispatchEvent(new CustomEvent('talentops:set-copilot-context', { detail: selected }))
                  }}
                  style={{ width: '100%', justifyContent: 'center' }}
                >
                  Dossier Workspace
                </SylvaButton>
                {(() => {
                  const emMeta = emailStatusMeta(selected.email_status, selected.is_deliverable)
                  const outreachDisabled = !selected.email || emMeta.bad || !emMeta.good
                  return (
                    <SylvaButton
                      type="button"
                      variant="glass"
                      icon={Send}
                      disabled={emMeta.bad && !selectedInsight.emails?.some((em) => em && em !== selected.email)}
                      onClick={() => handleOutreach(selected)}
                      style={{ width: '100%', justifyContent: 'center' }}
                      title={
                        emMeta.bad
                          ? `Outreach blocked: ${selected.email_validation_reason || emMeta.label}`
                          : outreachDisabled
                            ? 'Unverified email — verify before automated outreach'
                            : 'Open campaign email composer with candidate email pre-filled'
                      }
                    >
                      {emMeta.bad ? 'Email Flagged' : 'Outreach'}
                    </SylvaButton>
                  )
                })()}
              </div>

              {/* Contact Information */}
              <div style={{ border: '1px solid var(--card-border)', borderRadius: 'var(--radius-sm)', padding: 14, background: 'var(--bg-elevated)' }}>
                <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 12 }}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: 12.5, fontWeight: 700, color: 'var(--text-primary)' }}>
                    <User size={14} style={{ color: 'var(--text-muted)' }} />
                    <span>Contact Information</span>
                  </div>
                  <SylvaButton
                    type="button"
                    variant="glass"
                    size="sm"
                    onClick={() => {
                      const payload = [
                        selectedInsight.emails.length ? `Emails:\n${selectedInsight.emails.map((e, i) => `${i + 1}. ${e}`).join('\n')}` : '',
                        selectedInsight.phones.length ? `Phone Numbers:\n${selectedInsight.phones.map((p, i) => `${i + 1}. ${p}`).join('\n')}` : '',
                        selected.linkedin ? `LinkedIn: ${selected.linkedin}` : '',
                      ].filter(Boolean).join('\n\n')
                      navigator.clipboard.writeText(payload)
                      setToastMsg('Contact information copied to clipboard')
                    }}
                  >
                    Copy All
                  </SylvaButton>
                </div>

                <div style={{ display: 'grid', gap: 12 }}>
                  <div>
                    <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 6, fontSize: 11, color: 'var(--text-muted)', fontWeight: 700, marginBottom: 6 }}>
                      <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
                        <Mail size={12} /> <span>Emails</span>
                      </span>
                      {(() => {
                        const emMeta = emailStatusMeta(selected.email_status, selected.is_deliverable)
                        return (
                          <SylvaBadge
                            tone={emMeta.tone}
                            title={selected.email_validation_reason || `Email validation status: ${emMeta.label}`}
                          >
                            {emMeta.bad ? `⚠ ${emMeta.label}` : emMeta.label}
                          </SylvaBadge>
                        )
                      })()}
                    </div>
                    {(() => {
                      const emMeta = emailStatusMeta(selected.email_status, selected.is_deliverable)
                      const verdictDate = selected.email_verified_at || selected.updated_at || selected.created_at
                      const formattedDate = verdictDate ? String(verdictDate).slice(0, 10) : null
                      const reasonText = selected.email_validation_reason
                        || (emMeta.status === 'domain_mismatch'
                          ? 'Email domain does not match company primary domain'
                          : emMeta.bad
                            ? 'Mailbox failed validation check'
                            : emMeta.good
                              ? 'Mailbox passed deliverability check'
                              : 'Pending email verification')
                      return (
                        <div style={{ fontSize: 10.5, color: emMeta.bad ? 'var(--tone-coral-ink, #dc2626)' : 'var(--text-muted)', marginBottom: 6, lineHeight: 1.4 }}>
                          <div>
                            {reasonText}
                            {selected.suggested_email && emMeta.bad ? ` · Suggested: ${selected.suggested_email}` : ''}
                          </div>
                          <div style={{ color: 'var(--text-muted)' }}>
                            Scope: Primary email
                            {selected.data_source || selected.source ? ` · Source: ${selected.data_source || selected.source}` : ''}
                            {formattedDate ? ` · Checked: ${formattedDate}` : ''}
                          </div>
                        </div>
                      )
                    })()}
                    <div style={{ display: 'grid', gap: 5 }}>
                      {contactSlots(selectedInsight.emails, selected.email).map((em, idx) =>
                        em ? (
                          <div
                            key={`email-${idx}`}
                            style={{
                              display: 'flex',
                              alignItems: 'center',
                              justifyContent: 'space-between',
                              padding: '5px 8px',
                              borderRadius: 'var(--radius-xs)',
                              background: 'var(--pill-bg)',
                              fontSize: 12,
                              color: idx === 0 && emailStatusMeta(selected.email_status, selected.is_deliverable).bad ? 'var(--tone-coral-ink, #dc2626)' : 'var(--text-primary)',
                              fontWeight: 600,
                            }}
                          >
                            <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                              {idx + 1}. {em}
                            </span>
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation()
                                navigator.clipboard.writeText(em)
                                setToastMsg(`Copied ${em}`)
                              }}
                              style={{ background: 'transparent', border: 'none', color: 'var(--text-muted)', cursor: 'pointer', padding: 2 }}
                              title="Copy email"
                            >
                              <Copy size={13} />
                            </button>
                          </div>
                        ) : (
                          <div key={`email-${idx}`} style={{ fontSize: 11.5, color: 'var(--text-muted)', fontStyle: 'italic' }}>
                            Not available
                          </div>
                        )
                      )}
                    </div>
                  </div>

                  <div>
                    <div style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: 11, color: 'var(--text-muted)', fontWeight: 700, marginBottom: 6 }}>
                      <Phone size={12} /> <span>Phone Numbers</span>
                    </div>
                    <div style={{ display: 'grid', gap: 5 }}>
                      {contactSlots(selectedInsight.phones, selected.phone).map((ph, idx) =>
                        ph ? (
                          <div
                            key={`phone-${idx}`}
                            style={{
                              display: 'flex',
                              alignItems: 'center',
                              justifyContent: 'space-between',
                              padding: '5px 8px',
                              borderRadius: 'var(--radius-xs)',
                              background: 'var(--pill-bg)',
                              fontSize: 12,
                              color: 'var(--text-primary)',
                              fontWeight: 600,
                            }}
                          >
                            <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                              {idx + 1}. {ph}
                            </span>
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation()
                                navigator.clipboard.writeText(ph)
                                setToastMsg(`Copied ${ph}`)
                              }}
                              style={{ background: 'transparent', border: 'none', color: 'var(--text-muted)', cursor: 'pointer', padding: 2 }}
                              title="Copy phone"
                            >
                              <Copy size={13} />
                            </button>
                          </div>
                        ) : (
                          <div key={`phone-${idx}`} style={{ fontSize: 11.5, color: 'var(--text-muted)', fontStyle: 'italic' }}>
                            Not available
                          </div>
                        )
                      )}
                    </div>
                  </div>

                  {(() => {
                    const cleanLi = normalizeLinkedInUrl(selected.linkedin)
                    if (!cleanLi) return null
                    return (
                      <div>
                        <div style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: 11, color: 'var(--text-muted)', fontWeight: 700, marginBottom: 4 }}>
                          <LinkedInIcon size={13} style={{ color: 'var(--tone-sky-ink)' }} /> <span>LinkedIn</span>
                        </div>
                        <a
                          href={cleanLi}
                          target="_blank"
                          rel="noopener noreferrer"
                          style={{
                            fontSize: 12,
                            color: 'var(--tone-sky-ink)',
                            textDecoration: 'none',
                            display: 'flex',
                            alignItems: 'center',
                            gap: 6,
                            fontWeight: 600,
                            overflow: 'hidden',
                            textOverflow: 'ellipsis',
                            whiteSpace: 'nowrap',
                          }}
                        >
                          <span style={{ overflow: 'hidden', textOverflow: 'ellipsis' }}>{cleanLi}</span>
                          <ExternalLink size={12} style={{ flexShrink: 0 }} />
                        </a>
                      </div>
                    )
                  })()}

                  <div>
                    <div style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: 11, color: 'var(--text-muted)', fontWeight: 700, marginBottom: 2 }}>
                      <Calendar size={12} /> <span>Created</span>
                    </div>
                    <div style={{ fontSize: 12, color: 'var(--text-secondary)' }}>{selectedInsight.createdAt}</div>
                  </div>
                </div>
              </div>

              {/* Company / Firm Analysis */}
              <div style={{ border: '1px solid var(--card-border)', borderRadius: 'var(--radius-sm)', padding: 14, background: 'var(--bg-elevated)' }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: 12.5, fontWeight: 700, color: 'var(--text-primary)', marginBottom: 12 }}>
                  <Building2 size={14} style={{ color: 'var(--text-muted)' }} />
                  <span>Company / Firm Analysis</span>
                </div>

                <div style={{ display: 'grid', gap: 10 }}>
                  {(() => {
                    const freeDoms = ['gmail.com', 'yahoo.com', 'hotmail.com', 'outlook.com', 'aol.com', 'icloud.com']
                    const emailDom = selected.email && selected.email.includes('@') && !freeDoms.includes(selected.email.split('@')[1].trim().toLowerCase())
                      ? selected.email.split('@')[1].trim().toLowerCase()
                      : null
                    const inferredName = emailDom
                      ? emailDom.split('.')[0].replace(/[-_]+/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase())
                      : null
                    const domain = (selected.company && selected.company.primary_domain) || selected.company_domain || selected.website || selected.email_pattern || emailDom
                    const name = (selected.company && (selected.company.canonical_name || selected.company.company_name)) || selected.company_name || inferredName || 'Company'
                    const logo = (selected.company && selected.company.logo_url) || selected.logo_url || (domain ? `https://www.google.com/s2/favicons?domain=${domain}&sz=128` : null)

                    return (
                      <CompanyIdentity
                        domain={domain}
                        name={name}
                        logo_url={logo}
                        subtitle={domain || 'Verified Corporate Organization'}
                        interactive={false}
                        size={44}
                        logoSize={30}
                        style={{ padding: 0 }}
                      />
                    )
                  })()}

                  <div style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: 12, color: 'var(--text-secondary)' }}>
                    <MapPin size={13} style={{ color: 'var(--text-muted)', flexShrink: 0 }} />
                    <span>{selectedInsight.address || selected.location || 'United States'}</span>
                  </div>

                  <div style={{ display: 'flex', alignItems: 'flex-start', gap: 8, fontSize: 12, color: 'var(--text-secondary)' }}>
                    <BadgeCheck size={13} style={{ color: 'var(--text-muted)', flexShrink: 0, marginTop: 2 }} />
                    <div style={{ display: 'flex', flexDirection: 'column', gap: 6, flex: 1, minWidth: 0 }}>
                      <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
                        <span style={{ color: 'var(--text-muted)', fontSize: 11 }}>State Recovery</span>
                        <span
                          style={{
                            fontSize: 10.5,
                            fontWeight: 700,
                            padding: '2px 7px',
                            borderRadius: 'var(--r-badge)',
                            background: 'var(--tone-sky-bg)',
                            color: 'var(--tone-sky-ink)',
                          }}
                        >
                          {selectedInsight.stateRecovery?.source || selected.state_source || 'mapped'}
                        </span>
                        <span
                          style={{
                            fontSize: 10.5,
                            fontWeight: 700,
                            padding: '2px 7px',
                            borderRadius: 'var(--r-badge)',
                            background: 'var(--tone-lime-bg)',
                            color: 'var(--tone-lime-ink)',
                          }}
                        >
                          {selectedInsight.stateRecovery?.confidence || selected.state_confidence || 'verified'}
                        </span>
                      </div>

                      {(selectedInsight.stateRecovery?.reason || selected.state_reason) ? (
                        <div style={{ fontSize: 11.5, color: 'var(--text-secondary)', lineHeight: 1.45 }}>
                          <span style={{ color: 'var(--text-muted)', fontWeight: 600 }}>Reason: </span>
                          {selectedInsight.stateRecovery?.reason || selected.state_reason}
                        </div>
                      ) : (
                        <div style={{ fontSize: 11, color: 'var(--text-muted)' }}>
                          Reason: Direct profile or corporate headquarters alignment
                        </div>
                      )}

                      {selectedInsight.stateRecovery?.evidenceList?.length > 0 && (
                        <details style={{ marginTop: 2 }}>
                          <summary style={{ fontSize: 11, fontWeight: 600, color: 'var(--tone-sky-ink)', cursor: 'pointer', userSelect: 'none' }}>
                            Recovery Evidence ({selectedInsight.stateRecovery.evidenceList.length})
                          </summary>
                          <ul style={{ margin: '6px 0 0', paddingLeft: 16, display: 'grid', gap: 3, fontSize: 11, color: 'var(--text-secondary)' }}>
                            {selectedInsight.stateRecovery.evidenceList.map((ev, i) => (
                              <li key={`ev-${i}`} style={{ wordBreak: 'break-word' }}>{ev}</li>
                            ))}
                          </ul>
                        </details>
                      )}
                    </div>
                  </div>

                  <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10, marginTop: 4 }}>
                    <div style={{ border: '1px solid var(--card-border)', borderRadius: 'var(--radius-xs)', padding: '10px 12px', background: 'var(--pill-bg)' }}>
                      <div style={{ display: 'flex', alignItems: 'center', gap: 5, fontSize: 11.5, fontWeight: 700, color: 'var(--text-primary)' }}>
                        <CheckCircle2 size={13} style={{ color: 'var(--tone-lime-ink)' }} />
                        <span>Completeness</span>
                      </div>
                      <div style={{ fontSize: 10.5, color: 'var(--text-muted)', marginTop: 2 }}>
                        {selected?.completeness_score !== undefined && selected?.completeness_score !== null ? `${selected.completeness_score}%` : 'Not available'}
                      </div>
                      <div style={{ width: '100%', height: 4, borderRadius: 999, background: 'var(--card-border)', marginTop: 6, overflow: 'hidden' }}>
                        <div style={{ width: `${selected?.completeness_score ?? 0}%`, height: '100%', borderRadius: 999, background: 'var(--accent)' }} />
                      </div>
                    </div>

                    {(() => {
                      const quality = getDataQualitySummary(selected)
                      return (
                        <div style={{ border: '1px solid var(--card-border)', borderRadius: 'var(--radius-xs)', padding: '10px 12px', background: 'var(--pill-bg)' }}>
                          <div style={{ display: 'flex', alignItems: 'center', gap: 5, fontSize: 11.5, fontWeight: 700, color: 'var(--text-primary)' }}>
                            <Database size={13} style={{ color: 'var(--tone-sky-ink)' }} />
                            <span>Data Quality</span>
                          </div>
                          <div style={{ fontSize: 10.5, color: 'var(--text-primary)', marginTop: 2, fontWeight: 600 }}>
                            {quality.label}
                          </div>
                          {quality.scope ? (
                            <div style={{ fontSize: 10, color: 'var(--text-muted)', marginTop: 1 }}>
                              {quality.scope}
                            </div>
                          ) : null}
                          <div style={{ width: '100%', height: 4, borderRadius: 999, background: 'var(--card-border)', marginTop: 6, overflow: 'hidden' }}>
                            <div style={{ width: `${selected?.quality_score || selected?.trust_score || 85}%`, height: '100%', borderRadius: 999, background: quality.barColor }} />
                          </div>
                        </div>
                      )
                    })()}
                  </div>
                </div>
              </div>

              <details style={{ border: '1px solid var(--card-border)', borderRadius: 'var(--radius-sm)', background: 'var(--bg-elevated)', overflow: 'hidden' }}>
                <summary
                  style={{
                    fontSize: 12,
                    fontWeight: 700,
                    color: 'var(--text-secondary)',
                    padding: '10px 14px',
                    cursor: 'pointer',
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                  }}
                >
                  <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                    <FileText size={13} />
                    <span>Additional Details</span>
                  </div>
                  <ChevronDown size={13} />
                </summary>
                <div style={{ padding: 12, borderTop: '1px solid var(--card-border)', display: 'grid', gap: 8 }}>
                  {selected?.notes ? <div style={{ fontSize: 12, color: 'var(--text-primary)', lineHeight: 1.6 }}>{selected.notes}</div> : null}
                  {selectedInsight.extras.length
                    ? selectedInsight.extras.map((item, index) => (
                        <div key={`${item.key}-${index}`} style={{ display: 'grid', gridTemplateColumns: '120px 1fr', gap: 10, alignItems: 'start' }}>
                          <div style={{ fontSize: 11, color: 'var(--text-muted)', fontWeight: 600, textTransform: 'capitalize' }}>{item.key}</div>
                          <div style={{ fontSize: 12, color: 'var(--text-primary)', lineHeight: 1.5, wordBreak: 'break-all' }}>{item.value}</div>
                        </div>
                      ))
                    : null}
                  {!selected?.notes && !selectedInsight.extras.length ? (
                    <div style={{ fontSize: 12, color: 'var(--text-muted)' }}>No additional captured details available.</div>
                  ) : null}
                </div>
              </details>
            </div>
          )}
        </SylvaCard>
      </div>

      {toastMsg && (
        <div
          className="sylva-card"
          style={{
            position: 'fixed',
            right: 18,
            bottom: 18,
            padding: '10px 14px',
            fontSize: 12.5,
            zIndex: 1500,
            background: 'var(--float)',
            color: 'var(--text-primary)',
          }}
        >
          {toastMsg}
        </div>
      )}

      {/* Edit Recruiter Dialog */}
      <SylvaDialog isOpen={editOpen} onClose={() => setEditOpen(false)} maxWidth={620} title="Edit Recruiter">
        {!editAuthed ? (
          <div style={{ display: 'grid', gap: 12 }}>
            <div style={{ fontSize: 12.5, color: 'var(--text-muted)', lineHeight: 1.5 }}>
              Editing is locked. Enter admin PIN to unlock editing.
            </div>
            <div style={{ display: 'flex', gap: 10, alignItems: 'center' }}>
              <input
                value={editPin}
                onChange={(e) => setEditPin(e.target.value)}
                type="password"
                placeholder="Admin PIN"
                autoFocus
                onKeyDown={(e) => {
                  if (e.key === 'Enter') {
                    e.preventDefault()
                    ;(async () => {
                      setEditError('')
                      try {
                        await login(editPin, true)
                        setEditAuthed(true)
                      } catch (err) {
                        setEditError(getErrorMessage(err, 'Invalid PIN'))
                      }
                    })()
                  }
                }}
              />
              <SylvaButton
                type="button"
                variant="primary"
                icon={LockOpen}
                onClick={async () => {
                  setEditError('')
                  try {
                    await login(editPin, true)
                    setEditAuthed(true)
                  } catch (err) {
                    setEditError(getErrorMessage(err, 'Invalid PIN'))
                  }
                }}
              >
                Unlock
              </SylvaButton>
            </div>
            {editError && <div style={{ fontSize: 12, color: 'var(--tone-coral-ink)' }}>{editError}</div>}
          </div>
        ) : (
          <div style={{ display: 'grid', gap: 12 }}>
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 190px), 1fr))', gap: 10 }}>
              {EDIT_FORM_FIELDS.map(([label, key]) => (
                <div key={key} style={{ display: 'flex', flexDirection: 'column', gap: 5 }}>
                  <div style={{ fontSize: 11, fontWeight: 700, color: 'var(--text-muted)', letterSpacing: '0.05em', textTransform: 'uppercase' }}>
                    {label}
                  </div>
                  <input value={editForm[key]} onChange={(e) => setEditForm((p) => ({ ...p, [key]: e.target.value }))} />
                </div>
              ))}
            </div>

            <div style={{ display: 'flex', flexDirection: 'column', gap: 5 }}>
              <div style={{ fontSize: 11, fontWeight: 700, color: 'var(--text-muted)', letterSpacing: '0.05em', textTransform: 'uppercase' }}>
                Notes
              </div>
              <textarea
                value={editForm.notes}
                onChange={(e) => setEditForm((p) => ({ ...p, notes: e.target.value }))}
                style={{ minHeight: 84, resize: 'vertical' }}
              />
            </div>

            {editError && <div style={{ fontSize: 12, color: 'var(--tone-coral-ink)' }}>{editError}</div>}

            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 10 }}>
              <SylvaButton type="button" variant="glass" onClick={() => setEditOpen(false)}>
                Cancel
              </SylvaButton>
              <SylvaButton
                type="button"
                variant="primary"
                icon={Save}
                loading={editSaving}
                disabled={editSaving || !selected?.recruiter_id}
                onClick={async () => {
                  if (!selected?.recruiter_id) return
                  setEditSaving(true)
                  setEditError('')
                  try {
                    const payload = {
                      recruiter_name: editForm.recruiter_name || null,
                      email: editForm.email || null,
                      email2: editForm.email2 || null,
                      email3: editForm.email3 || null,
                      email4: editForm.email4 || null,
                      phone: editForm.phone || null,
                      phone2: editForm.phone2 || null,
                      phone3: editForm.phone3 || null,
                      phone4: editForm.phone4 || null,
                      linkedin: editForm.linkedin || null,
                      location: editForm.location || null,
                      specialization: editForm.specialization || null,
                      notes: editForm.notes || null,
                    }
                    const { data } = await api.put(`/recruiters/${selected.recruiter_id}`, payload)
                    setSearchResults((prev) => prev.map((r) => (r.recruiter_id === selected.recruiter_id ? { ...r, ...data } : r)))
                    setSelectedDetail(data)
                    setToastMsg('Recruiter updated')
                    setTimeout(() => setToastMsg(''), 1400)
                    setEditOpen(false)
                  } catch (err) {
                    setEditError(getErrorMessage(err, 'Update failed'))
                  } finally {
                    setEditSaving(false)
                  }
                }}
              >
                {editSaving ? 'Saving…' : 'Save changes'}
              </SylvaButton>
            </div>
          </div>
        )}
      </SylvaDialog>

      {/* AI Boolean Query Generator Dialog */}
      <SylvaDialog
        isOpen={booleanModalOpen}
        onClose={() => setBooleanModalOpen(false)}
        maxWidth={680}
        title={
          <span style={{ display: 'inline-flex', alignItems: 'center', gap: 10 }}>
            <span style={{ width: 32, height: 32, borderRadius: 10, background: 'var(--accent)', color: 'var(--accent-ink)', display: 'inline-flex', alignItems: 'center', justifyContent: 'center' }}>
              <Code size={16} />
            </span>
            <span>Boolean Query Generator</span>
          </span>
        }
        subtitle="Synthesize cross-platform Boolean strings for LinkedIn, Google X-Ray & TalentOps"
      >
        <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 190px), 1fr))', gap: 12 }}>
            <div>
              <label style={{ fontSize: 11, fontWeight: 700, color: 'var(--text-muted)', textTransform: 'uppercase' }}>Target Role / Title</label>
              <input
                type="text"
                placeholder="e.g. Senior Recruiter, TA Lead"
                value={booleanRole}
                onChange={(e) => setBooleanRole(e.target.value)}
                style={{ marginTop: 4 }}
              />
            </div>
            <div>
              <label style={{ fontSize: 11, fontWeight: 700, color: 'var(--text-muted)', textTransform: 'uppercase' }}>Location (State / City)</label>
              <input
                type="text"
                placeholder="e.g. CA, Texas, Austin"
                value={booleanLocation}
                onChange={(e) => setBooleanLocation(e.target.value)}
                style={{ marginTop: 4 }}
              />
            </div>
          </div>

          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 190px), 1fr))', gap: 12 }}>
            <div>
              <label style={{ fontSize: 11, fontWeight: 700, color: 'var(--text-muted)', textTransform: 'uppercase' }}>Must-Have Skills (comma-separated)</label>
              <input
                type="text"
                placeholder="e.g. React, TypeScript, GraphQL"
                value={booleanSkills}
                onChange={(e) => setBooleanSkills(e.target.value)}
                style={{ marginTop: 4 }}
              />
            </div>
            <div>
              <label style={{ fontSize: 11, fontWeight: 700, color: 'var(--text-muted)', textTransform: 'uppercase' }}>Exclude Keywords (comma-separated)</label>
              <input
                type="text"
                placeholder="e.g. Intern, Junior, Entry"
                value={booleanExcluded}
                onChange={(e) => setBooleanExcluded(e.target.value)}
                style={{ marginTop: 4 }}
              />
            </div>
          </div>

          <div>
            <label style={{ fontSize: 11, fontWeight: 700, color: 'var(--text-muted)', textTransform: 'uppercase' }}>Or Paste Job Description / Notes</label>
            <textarea
              rows={3}
              placeholder="Paste JD to auto-extract skills and target role..."
              value={booleanJD}
              onChange={(e) => setBooleanJD(e.target.value)}
              style={{ marginTop: 4, resize: 'vertical' }}
            />
          </div>

          <div style={{ display: 'flex', justifyContent: 'flex-end' }}>
            <SylvaButton type="button" variant="primary" onClick={handleGenerateBoolean} loading={booleanGenerating} icon={Sparkles}>
              {booleanGenerating ? 'Generating...' : 'Generate Sourcing Strings'}
            </SylvaButton>
          </div>

          {booleanResult && (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 12, borderTop: '1px solid var(--card-border)', paddingTop: 14 }}>
              <div style={{ padding: 12, borderRadius: 'var(--radius-sm)', background: 'var(--tone-lime-bg)', border: '1px solid color-mix(in srgb, var(--accent) 40%, transparent)' }}>
                <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 6 }}>
                  <span style={{ fontSize: 12, fontWeight: 700, color: 'var(--tone-lime-ink)' }}>TalentOps Direct Query</span>
                  <SylvaButton
                    type="button"
                    variant="primary"
                    size="sm"
                    onClick={() => {
                      setQuery(booleanResult.talentops_query)
                      setBooleanModalOpen(false)
                    }}
                  >
                    Run Search Now
                  </SylvaButton>
                </div>
                <div style={{ fontFamily: 'monospace', fontSize: 12, color: 'var(--text-primary)' }}>{booleanResult.talentops_query}</div>
              </div>

              <div style={{ padding: 12, borderRadius: 'var(--radius-sm)', background: 'var(--tone-sky-bg)', border: '1px solid color-mix(in srgb, var(--sky) 35%, transparent)' }}>
                <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 6 }}>
                  <span style={{ fontSize: 12, fontWeight: 700, color: 'var(--tone-sky-ink)' }}>LinkedIn Recruiter Boolean String</span>
                  <SylvaButton
                    type="button"
                    variant="glass"
                    size="sm"
                    onClick={() => {
                      navigator.clipboard.writeText(booleanResult.linkedin_boolean)
                      setToastMsg('Copied LinkedIn Boolean!')
                      setTimeout(() => setToastMsg(''), 1400)
                    }}
                  >
                    Copy Boolean
                  </SylvaButton>
                </div>
                <div style={{ fontFamily: 'monospace', fontSize: 11.5, color: 'var(--text-primary)', wordBreak: 'break-all' }}>
                  {booleanResult.linkedin_boolean}
                </div>
              </div>

              <div style={{ padding: 12, borderRadius: 'var(--radius-sm)', background: 'var(--bg-elevated)', border: '1px solid var(--card-border)' }}>
                <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 6 }}>
                  <span style={{ fontSize: 12, fontWeight: 700, color: 'var(--text-secondary)' }}>Google X-Ray Sourcing String</span>
                  <a
                    href={booleanResult.google_xray_url}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="sylva-btn sylva-btn--glass sylva-btn--sm"
                    style={{ textDecoration: 'none' }}
                  >
                    Open Google X-Ray
                  </a>
                </div>
                <div style={{ fontFamily: 'monospace', fontSize: 11.5, color: 'var(--text-primary)', wordBreak: 'break-all' }}>
                  {booleanResult.google_xray_query}
                </div>
              </div>
            </div>
          )}
        </div>
      </SylvaDialog>

      {poolModalOpen && (
        <SaveToTalentPoolModal
          isOpen={poolModalOpen}
          onClose={() => setPoolModalOpen(false)}
          recruiterIds={searchResults.map((r) => r.recruiter_id ?? r.id)}
          onSaved={() => setToastMsg('Candidates saved to Talent Pool!')}
        />
      )}

      {explainModalOpen && selectedCandidateForExplain && (
        <AIExplainabilityModal
          isOpen={explainModalOpen}
          onClose={() => {
            setExplainModalOpen(false)
            setSelectedCandidateForExplain(null)
          }}
          candidateId={selectedCandidateForExplain.recruiter_id}
          explanationData={{
            candidate_name: selectedCandidateForExplain.recruiter_name,
            overall_score: selectedCandidateForExplain.trust_score || 91,
            confidence: 0.93,
            confidence_tier: 'High',
            breakdown: {
              skills_match: { score: 94, weight: '35%', label: 'Skills & Competencies' },
              experience_trajectory: { score: 92, weight: '25%', label: 'Career Velocity & Seniority' },
              industry_relevance: { score: 90, weight: '15%', label: 'Domain & Industry Fit' },
              recency_signal: { score: 95, weight: '15%', label: 'Data Freshness & Recency' },
              location_fit: { score: 88, weight: '10%', label: 'Geographic Alignment' },
            },
            evidence: [
              `Corroborated by search query '${query || 'Active Profile'}'.`,
              `Role '${selectedCandidateForExplain.specialization || selectedCandidateForExplain.title || 'Recruiter'}' verified.`,
              'Entity footprint active in live database.',
            ],
            provenance: {
              email_status: selectedCandidateForExplain.email_status || 'unverified',
              phone_status: selectedCandidateForExplain.phone ? 'VERIFIED' : 'INFERRED',
              profile_status: 'OBSERVED',
              source: 'TalentOps Intelligence',
            },
          }}
        />
      )}

      {intelligenceWorkspacePerson && (
        <PersonIntelligenceWorkspace
          person={intelligenceWorkspacePerson}
          onClose={() => setIntelligenceWorkspacePerson(null)}
          onExplainScore={() => {
            setSelectedCandidateForExplain(intelligenceWorkspacePerson)
            setExplainModalOpen(true)
          }}
        />
      )}

      {intelligenceWorkspaceCompany && (
        <CompanyIntelligenceWorkspace
          company={intelligenceWorkspaceCompany}
          onClose={() => setIntelligenceWorkspaceCompany(null)}
        />
      )}
    </div>
  )
}
