import { toast } from 'react-hot-toast'
import React, { useEffect, useMemo, useRef, useState, memo, useCallback } from 'react'
import { useLocation } from '@tanstack/react-router'
import { createPortal } from 'react-dom'
import { Pencil, FileText, Download, FolderPlus, Mail, X } from 'lucide-react'
import api, { getErrorMessage } from '../services/api'
import { exportToExcel } from '../services/export'
import { CompanyIdentity } from '../components/CompanyIdentity'
import { OutlookComposeOverlay } from '../components/OutlookComposeOverlay'
import { useSessionState } from '../hooks/useSessionState'
import SaveToTalentPoolModal from '../components/talent_pools/SaveToTalentPoolModal'
import SourceProvenanceBadge from '../components/common/SourceProvenanceBadge'
import { SylvaPageHeader, SylvaCard, SylvaButton, SylvaBadge, LinkedInIcon } from '../components/sylva'

const STATES = [
  { abbr: 'AL', name: 'Alabama' }, { abbr: 'AK', name: 'Alaska' },
  { abbr: 'AZ', name: 'Arizona' }, { abbr: 'AR', name: 'Arkansas' },
  { abbr: 'CA', name: 'California' }, { abbr: 'CO', name: 'Colorado' },
  { abbr: 'CT', name: 'Connecticut' }, { abbr: 'DE', name: 'Delaware' },
  { abbr: 'FL', name: 'Florida' }, { abbr: 'GA', name: 'Georgia' },
  { abbr: 'HI', name: 'Hawaii' }, { abbr: 'ID', name: 'Idaho' },
  { abbr: 'IL', name: 'Illinois' }, { abbr: 'IN', name: 'Indiana' },
  { abbr: 'IA', name: 'Iowa' }, { abbr: 'KS', name: 'Kansas' },
  { abbr: 'KY', name: 'Kentucky' }, { abbr: 'LA', name: 'Louisiana' },
  { abbr: 'ME', name: 'Maine' }, { abbr: 'MD', name: 'Maryland' },
  { abbr: 'MA', name: 'Massachusetts' }, { abbr: 'MI', name: 'Michigan' },
  { abbr: 'MN', name: 'Minnesota' }, { abbr: 'MS', name: 'Mississippi' },
  { abbr: 'MO', name: 'Missouri' }, { abbr: 'MT', name: 'Montana' },
  { abbr: 'NE', name: 'Nebraska' }, { abbr: 'NV', name: 'Nevada' },
  { abbr: 'NH', name: 'New Hampshire' }, { abbr: 'NJ', name: 'New Jersey' },
  { abbr: 'NM', name: 'New Mexico' }, { abbr: 'NY', name: 'New York' },
  { abbr: 'NC', name: 'North Carolina' }, { abbr: 'ND', name: 'North Dakota' },
  { abbr: 'OH', name: 'Ohio' }, { abbr: 'OK', name: 'Oklahoma' },
  { abbr: 'OR', name: 'Oregon' }, { abbr: 'PA', name: 'Pennsylvania' },
  { abbr: 'RI', name: 'Rhode Island' }, { abbr: 'SC', name: 'South Carolina' },
  { abbr: 'SD', name: 'South Dakota' }, { abbr: 'TN', name: 'Tennessee' },
  { abbr: 'TX', name: 'Texas' }, { abbr: 'UT', name: 'Utah' },
  { abbr: 'VT', name: 'Vermont' }, { abbr: 'VA', name: 'Virginia' },
  { abbr: 'WA', name: 'Washington' }, { abbr: 'WV', name: 'West Virginia' },
  { abbr: 'WI', name: 'Wisconsin' }, { abbr: 'WY', name: 'Wyoming' },
]

const PAGE_SIZE = 100
const UNKNOWN_STATE = 'Unknown'
const DIRECTORY_COMPANY_CACHE_KEY = 'dir_cached_default_companies_v2'

function stateName(abbr) {
  if (!abbr || abbr === UNKNOWN_STATE) return 'No state mapped'
  return STATES.find((state) => state.abbr === abbr)?.name || abbr || 'Unknown'
}

function stateLabel(abbr) {
  if (!abbr || abbr === UNKNOWN_STATE) return UNKNOWN_STATE
  const name = stateName(abbr)
  return name === abbr ? abbr : `${abbr} - ${name}`
}

const EditableEmail = memo(function EditableEmail({ recruiter, onUpdate }) {
  const [editing, setEditing] = useState(false)
  const [email, setEmail] = useState(recruiter.email || '')
  const [saving, setSaving] = useState(false)

  const save = async () => {
    if (email === recruiter.email) {
      setEditing(false)
      return
    }
    setSaving(true)
    try {
      await api.put(`/recruiters/${recruiter.recruiter_id}`, { email })
      onUpdate(recruiter.recruiter_id, email)
      setEditing(false)
    } catch (e) {
      toast.error('Failed to update email: ' + getErrorMessage(e))
    } finally {
      setSaving(false)
    }
  }

  if (editing) {
    return (
      <div style={{ display: 'flex', gap: 4, alignItems: 'center' }}>
        <input
          autoFocus
          value={email}
          onChange={(e) => setEmail(e.target.value)}
          onKeyDown={(e) => e.key === 'Enter' && save()}
          onBlur={save}
          disabled={saving}
          style={{ width: '100%', padding: '5px 8px', fontSize: 13 }}
        />
      </div>
    )
  }

  return (
    <div
      title={recruiter.email}
      style={{ display: 'flex', alignItems: 'center', gap: 6, cursor: 'pointer' }}
      onClick={() => setEditing(true)}
    >
      <span style={{ textOverflow: 'ellipsis', overflow: 'hidden', whiteSpace: 'nowrap', maxWidth: 190, display: 'inline-block' }}>
        {recruiter.email || <span style={{ opacity: 0.5 }}>No email</span>}
      </span>
      <Pencil size={12} style={{ opacity: 0.45, flexShrink: 0 }} />
    </div>
  )
})

const RecruiterRow = memo(function RecruiterRow({ recruiter, isSelected, toggleSelection, handleUpdateEmail }) {
  return (
    <tr style={{ borderBottom: '1px solid var(--card-border)' }}>
      <td data-label="Select" style={{ padding: '10px 12px' }}>
        <input
          type="checkbox"
          checked={isSelected}
          onChange={(e) => toggleSelection(recruiter, e.target.checked)}
          style={{ width: 'auto' }}
        />
      </td>
      <td data-label="Name" style={{ padding: '10px 12px', fontWeight: 600, fontSize: 13.5, color: 'var(--text-primary)' }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
          <span>{recruiter.recruiter_name || ''}</span>
          <SourceProvenanceBadge source={recruiter.data_source} size="xs" />
        </div>
      </td>
      <td data-label="Email" style={{ padding: '10px 12px', fontSize: 13.5, color: 'var(--text-secondary)' }}>
        <EditableEmail recruiter={recruiter} onUpdate={handleUpdateEmail} />
      </td>
      <td data-label="Location" style={{ padding: '10px 12px', fontSize: 13.5, color: 'var(--text-secondary)' }}>
        {recruiter.location || recruiter.state || ''}
      </td>
      <td data-label="Phone" style={{ padding: '10px 12px', fontSize: 13.5, color: 'var(--text-secondary)', fontFamily: 'monospace' }}>
        {recruiter.phone || ''}
      </td>
    </tr>
  )
})

const _dirCompaniesCache = new Map()
const _dirStatesCache = new Map()
const _dirRecruitersCache = new Map()

export default function Directory() {
  const location = useLocation()
  const urlCompanyParam = useMemo(() => {
    try {
      const sp = new URLSearchParams(location.search || window.location.search || '')
      return (sp.get('company') || '').trim()
    } catch {
      return ''
    }
  }, [location.search])
  const pendingAutoSelectRef = useRef('')

  const [companyQuery, setCompanyQuery] = useSessionState('dir_companyQuery', '')
  const [debouncedCompanyQuery, setDebouncedCompanyQuery] = useState(companyQuery)
  const [companies, setCompanies] = useState(() => {
    const cached = _dirCompaniesCache.get((companyQuery || '').trim().toLowerCase())
    if (cached) return cached
    try {
      const raw = sessionStorage.getItem(DIRECTORY_COMPANY_CACHE_KEY)
      if (raw && !companyQuery) return JSON.parse(raw)
    } catch {
      // ignore
    }
    return []
  })
  const [companiesLoading, setCompaniesLoading] = useState(false)
  const [companiesReady, setCompaniesReady] = useState(false)
  const [selectedCompany, setSelectedCompany] = useSessionState('dir_selectedCompany', null)

  const [companyStates, setCompanyStates] = useState(() => {
    if (selectedCompany?.company_key && _dirStatesCache.has(selectedCompany.company_key)) {
      return _dirStatesCache.get(selectedCompany.company_key)
    }
    return []
  })
  const [statesLoading, setStatesLoading] = useState(false)
  const [selectedState, setSelectedState] = useSessionState('dir_selectedState', null)
  const [stateQuery, setStateQuery] = useSessionState('dir_stateQuery', '')

  const [recruiterQuery, setRecruiterQuery] = useSessionState('dir_recruiterQuery', '')
  const [debouncedRecruiterQuery, setDebouncedRecruiterQuery] = useState(recruiterQuery)
  const [recruiters, setRecruiters] = useState([])
  const [recruitersLoading, setRecruitersLoading] = useState(false)
  const [recruitersTotal, setRecruitersTotal] = useState(0)
  const [page, setPage] = useSessionState('dir_page', 1)
  const [selectedRecruiters, setSelectedRecruiters] = useSessionState('dir_selectedRecruiters', new Map())

  const [isComposeOpen, setIsComposeOpen] = useState(false)
  const [isPoolModalOpen, setIsPoolModalOpen] = useState(false)
  const [toastMsg, setToastMsg] = useState(null)
  const toastRef = useRef(null)

  const setToast = useCallback((t) => {
    if (!t) {
      setToastMsg(null)
      return
    }
    if (t.type === 'error') toast.error(t.message)
    else if (t.type === 'success') toast.success(t.message)
    else toast(t.message)
    setToastMsg(t)
  }, [])

  const toggleSelection = useCallback((recruiter, checked) => {
    setSelectedRecruiters((prev) => {
      const next = new Map(prev)
      if (checked) next.set(recruiter.recruiter_id, recruiter)
      else next.delete(recruiter.recruiter_id)
      return next
    })
  }, [setSelectedRecruiters])

  const handleUpdateEmail = useCallback((id, newEmail) => {
    setRecruiters((prev) => prev.map((r) => (r.recruiter_id === id ? { ...r, email: newEmail } : r)))
  }, [])

  useEffect(() => {
    const timer = setTimeout(() => setDebouncedCompanyQuery(companyQuery), 120)
    return () => clearTimeout(timer)
  }, [companyQuery])

  useEffect(() => {
    const timer = setTimeout(() => setDebouncedRecruiterQuery(recruiterQuery), 120)
    return () => clearTimeout(timer)
  }, [recruiterQuery])

  useEffect(() => {
    let alive = true
    const qKey = (debouncedCompanyQuery || '').trim().toLowerCase()
    const cachedList = _dirCompaniesCache.get(qKey)
    if (cachedList) {
      setCompanies(cachedList)
      setCompaniesLoading(false)
      setCompaniesReady(true)
      return
    }

    const controller = new AbortController()
    ;(async () => {
      if (companies.length === 0 || qKey) setCompaniesLoading(true)
      try {
        const { data } = await api.get('/analytics/companies-search', {
          params: {
            q: debouncedCompanyQuery || undefined,
            limit: 199,
            skip: 0,
            min_recruiters: 1,
          },
          signal: controller.signal,
        })
        if (!alive) return
        const rows = Array.isArray(data) ? data : []
        _dirCompaniesCache.set(qKey, rows)
        if (!qKey && rows.length > 0) {
          try {
            sessionStorage.setItem(DIRECTORY_COMPANY_CACHE_KEY, JSON.stringify(rows))
          } catch {
            // ignore
          }
        }
        setCompanies(rows)
      } catch (err) {
        if (err?.name !== 'CanceledError' && alive) {
          setToast({ type: 'error', message: getErrorMessage(err, 'Failed to load companies') })
        }
      } finally {
        if (alive) {
          setCompaniesLoading(false)
          setCompaniesReady(true)
        }
      }
    })()

    return () => {
      alive = false
      controller.abort()
    }
  }, [debouncedCompanyQuery, setToast])

  // When arriving from Dashboard company card (?company=...), replace stale selections and auto-select target company
  useEffect(() => {
    if (!urlCompanyParam) return
    const targetLower = urlCompanyParam.toLowerCase()
    pendingAutoSelectRef.current = targetLower
    setCompanyQuery(urlCompanyParam)
    setDebouncedCompanyQuery(urlCompanyParam)
    setSelectedCompany(null)
    setSelectedState(null)
    setStateQuery('')
    setRecruiterQuery('')
    setDebouncedRecruiterQuery('')
    setCompanyStates([])
    setRecruiters([])
    setSelectedRecruiters(new Map())
    setPage(1)
  }, [urlCompanyParam])

  useEffect(() => {
    if (!companiesReady || !pendingAutoSelectRef.current || !companies.length) return
    const target = pendingAutoSelectRef.current
    const match =
      companies.find((c) => (c.company_name || '').trim().toLowerCase() === target) ||
      companies.find((c) => (c.company_name || '').trim().toLowerCase().includes(target)) ||
      companies[0]
    if (match) {
      pendingAutoSelectRef.current = ''
      setSelectedCompany(match)
    }
  }, [companies, companiesReady, setSelectedCompany])

  // A selected company is persisted across visits. Validate it against the
  // current canonical catalogue before starting state/recruiter drill-downs,
  // otherwise removed legacy companies can leave both panes loading forever.
  useEffect(() => {
    if (!companiesReady || debouncedCompanyQuery.trim() || !selectedCompany) return
    const current = companies.find((company) =>
      String(company.company_key) === String(selectedCompany.company_key)
      || (company.company_id != null && String(company.company_id) === String(selectedCompany.company_id))
    )
    if (!current) {
      setSelectedCompany(null)
      setSelectedState(null)
      setCompanyStates([])
      setRecruiters([])
      setRecruitersTotal(0)
      setStatesLoading(false)
      setRecruitersLoading(false)
      return
    }
    if (
      current.recruiter_count !== selectedCompany.recruiter_count
      || current.company_name !== selectedCompany.company_name
    ) {
      setSelectedCompany(current)
    }
  }, [companies, companiesReady, debouncedCompanyQuery, selectedCompany, setSelectedCompany, setSelectedState])

  const prevCompanyRef = useRef(selectedCompany?.company_key)

  useEffect(() => {
    const currentKey = selectedCompany?.company_key
    if (prevCompanyRef.current !== undefined && prevCompanyRef.current !== currentKey) {
      setSelectedState(null)
      setStateQuery('')
      setRecruiterQuery('')
      setDebouncedRecruiterQuery('')
      setPage(1)
      setSelectedRecruiters(new Map())
      const cachedSt = currentKey ? _dirStatesCache.get(currentKey) : null
      setCompanyStates(cachedSt || [])
      if (!cachedSt) {
        setRecruiters([])
        setRecruitersTotal(selectedCompany?.recruiter_count || 0)
      }
    }
    prevCompanyRef.current = currentKey

    if (!currentKey || !companiesReady) return

    const cachedSt = _dirStatesCache.get(currentKey)
    if (cachedSt) {
      setCompanyStates(cachedSt)
      setStatesLoading(false)
      return
    }

    let alive = true
    const controller = new AbortController()

    ;(async () => {
      setStatesLoading(true)
      try {
        const { data } = await api.get('/analytics/company-states', {
          params: {
            company_id: selectedCompany.company_id,
            company_key: currentKey,
          },
          signal: controller.signal,
        })
        if (!alive) return
        const rows = Array.isArray(data) ? data : []
        _dirStatesCache.set(currentKey, rows)
        setCompanyStates(rows)
      } catch (err) {
        if (err?.name !== 'CanceledError' && alive) {
          setToast({ type: 'error', message: getErrorMessage(err, 'Failed to load states') })
        }
      } finally {
        if (alive) setStatesLoading(false)
      }
    })()

    return () => {
      alive = false
      controller.abort()
    }
  }, [selectedCompany, companiesReady, setCompanyStates, setDebouncedRecruiterQuery, setPage, setRecruiterQuery, setRecruiters, setRecruitersTotal, setSelectedRecruiters, setSelectedState, setStateQuery, setStatesLoading, setToast])

  const prevStateRef = useRef(selectedState)

  useEffect(() => {
    if (prevStateRef.current !== undefined && prevStateRef.current !== selectedState) {
      setPage(1)
      setSelectedRecruiters(new Map())
    }
    prevStateRef.current = selectedState
  }, [selectedState, setPage, setSelectedRecruiters])

  useEffect(() => {
    if (statesLoading) return
    if (selectedState) {
      if (companyStates.length === 0 || !companyStates.some((s) => s.state === selectedState)) {
        setSelectedState(null)
      }
    }
  }, [companyStates, selectedState, setSelectedState, statesLoading])

  const [recruitersLoadedKey, setRecruitersLoadedKey] = useState(null)

  useEffect(() => {
    const currentKey = selectedCompany?.company_key
    if (!currentKey || !companiesReady) {
      setRecruitersLoadedKey(null)
      return
    }

    const recCacheKey = `${currentKey}|${selectedState || ''}|${page}|${(debouncedRecruiterQuery || '').trim().toLowerCase()}`
    const cachedRecs = _dirRecruitersCache.get(recCacheKey)
    if (cachedRecs) {
      setRecruiters(cachedRecs.results)
      setRecruitersTotal(cachedRecs.total)
      setRecruitersLoading(false)
      setRecruitersLoadedKey(currentKey)
      return
    }

    let alive = true
    const controller = new AbortController()

    ;(async () => {
      setRecruitersLoading(true)
      try {
        const { data, headers } = await api.get('/recruiters/', {
          params: {
            page,
            limit: PAGE_SIZE,
            company_id: selectedCompany.company_id,
            company_key: currentKey,
            state: selectedState || undefined,
            search: debouncedRecruiterQuery || undefined,
            sort_by: 'created_at',
            sort_desc: true,
          },
          signal: controller.signal,
        })
        if (!alive) return

        const results = Array.isArray(data) ? data : (data?.results || [])
        const count = data?.total_count ?? parseInt(headers?.['x-total-count'] || results.length, 10)
        const total = Number.isFinite(count) ? count : results.length

        if (_dirRecruitersCache.size > 150) _dirRecruitersCache.clear()
        _dirRecruitersCache.set(recCacheKey, { results, total })

        setRecruiters(results)
        setRecruitersTotal(total)
        setRecruitersLoadedKey(currentKey)
      } catch (err) {
        if (err?.name !== 'CanceledError' && alive) {
          setToast({ type: 'error', message: getErrorMessage(err, 'Failed to load recruiters') })
        }
      } finally {
        if (alive) setRecruitersLoading(false)
      }
    })()

    return () => {
      alive = false
      controller.abort()
    }
  }, [selectedCompany, selectedState, page, debouncedRecruiterQuery, companiesReady, setRecruiters, setRecruitersLoading, setRecruitersTotal, setToast])

  useEffect(() => {
    if (recruitersLoading) return
    if (selectedCompany && recruitersLoadedKey === selectedCompany.company_key && !selectedState && !debouncedRecruiterQuery) {
      if (recruitersTotal === 0 && recruiters.length === 0) {
        setSelectedCompany(null)
      }
    }
  }, [recruitersTotal, recruiters.length, recruitersLoadedKey, selectedCompany, selectedState, debouncedRecruiterQuery, recruitersLoading, setSelectedCompany])

  const totalPages = Math.max(1, Math.ceil((recruitersTotal || 0) / PAGE_SIZE))
  const selectedCount = selectedRecruiters.size
  const selectedCompanyName = selectedCompany?.company_name || ''

  const companyRows = useMemo(() => {
    const query = debouncedCompanyQuery.trim().toLowerCase()
    const rows = [...companies]
    rows.sort((a, b) => (b.recruiter_count || 0) - (a.recruiter_count || 0))
    return query ? rows.filter((row) => String(row.company_name || '').toLowerCase().includes(query)) : rows
  }, [companies, debouncedCompanyQuery])

  const mappedStates = useMemo(
    () => companyStates.filter((row) => row.state !== UNKNOWN_STATE),
    [companyStates]
  )

  const unknownStateCount = useMemo(
    () => companyStates.find((row) => row.state === UNKNOWN_STATE)?.count || 0,
    [companyStates]
  )

  const mappedRecruiterCount = useMemo(
    () => mappedStates.reduce((sum, row) => sum + (row.count || 0), 0),
    [mappedStates]
  )

  const allStatesCount = selectedCompany?.recruiter_count || mappedRecruiterCount + unknownStateCount

  const filteredStateRows = useMemo(() => {
    const query = stateQuery.trim().toLowerCase()
    const rows = [...companyStates]
    rows.sort((a, b) => {
      if (a.state === UNKNOWN_STATE) return 1
      if (b.state === UNKNOWN_STATE) return -1
      return (b.count || 0) - (a.count || 0) || String(a.state).localeCompare(String(b.state))
    })
    if (!query) return rows
    return rows.filter((row) => {
      const label = stateLabel(row.state).toLowerCase()
      return label.includes(query) || String(row.state || '').toLowerCase().includes(query)
    })
  }, [companyStates, stateQuery])

  const activeFilterLabel = selectedState ? stateLabel(selectedState) : 'All states'

  const showToast = (message, type = 'info') => {
    setToast({ message, type })
    if (toastRef.current) clearTimeout(toastRef.current)
    toastRef.current = setTimeout(() => setToast(null), 2500)
  }

  const exportRows = useMemo(
    () =>
      recruiters.map((recruiter) => ({
        Name: recruiter.recruiter_name || '',
        Email: recruiter.email || '',
        Company: recruiter.company_name || selectedCompanyName || '',
        'Phone Number': recruiter.phone || '',
        Designation: recruiter.title || recruiter.specialization || '',
      })),
    [recruiters, selectedCompanyName]
  )

  const exportCurrentPage = async () => {
    if (!recruiters.length) return showToast('No recruiters on this page', 'error')
    await exportToExcel(exportRows, `${(selectedCompanyName || 'company').replace(/[^a-z0-9]+/gi, '_')}_page.xlsx`)
  }

  const exportSelected = async () => {
    if (!selectedRecruiters.size) return showToast('No recruiters selected', 'error')
    const rows = Array.from(selectedRecruiters.values()).map((recruiter) => ({
      Name: recruiter.recruiter_name || '',
      Email: recruiter.email || '',
      Company: recruiter.company_name || selectedCompanyName || '',
      'Phone Number': recruiter.phone || '',
      Designation: recruiter.title || recruiter.specialization || '',
    }))
    await exportToExcel(rows, `${(selectedCompanyName || 'company').replace(/[^a-z0-9]+/gi, '_')}_selected.xlsx`)
  }

  const exportEntireCompany = async () => {
    if (!selectedCompany?.company_key) return showToast('No company selected', 'error')

    showToast('Exporting entire company...', 'info')
    try {
      let allRecruiters = []
      let currentPage = 1
      let hasMore = true
      const maxPages = 50

      while (hasMore && currentPage <= maxPages) {
        const { data } = await api.get('/recruiters/', {
          params: {
            company_id: selectedCompany.company_id,
            company_key: selectedCompany.company_key,
            limit: 100,
            page: currentPage,
          },
        })

        const batch = Array.isArray(data) ? data : (data?.results || [])
        if (batch.length > 0) {
          allRecruiters = allRecruiters.concat(batch)
          if (batch.length < 100) hasMore = false
          else currentPage++
        } else {
          hasMore = false
        }
      }

      if (!allRecruiters.length) return showToast('No recruiters found for this company', 'error')
      await exportToExcel(allRecruiters, `${(selectedCompanyName || 'company').replace(/[^a-z0-9]+/gi, '_')}_all.xlsx`)
    } catch (err) {
      showToast('Failed to export: ' + getErrorMessage(err), 'error')
    }
  }

  const toggleSelectAllOnPage = (checked) => {
    setSelectedRecruiters((prev) => {
      const next = new Map(prev)
      recruiters.forEach((recruiter) => {
        if (checked) next.set(recruiter.recruiter_id, recruiter)
        else next.delete(recruiter.recruiter_id)
      })
      return next
    })
  }

  const allOnPageSelected = recruiters.length > 0 && recruiters.every((recruiter) => selectedRecruiters.has(recruiter.recruiter_id))

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 14, minHeight: 0, height: 'calc(100vh - 180px)' }}>
      <SylvaPageHeader
        eyebrow="Directory • Organization Tree"
        title="Company Directory"
        highlight="Directory"
        actions={
          <>
            <SylvaButton type="button" variant="glass" size="sm" onClick={() => setSelectedRecruiters(new Map())} disabled={!selectedCount}>
              Clear Selected
            </SylvaButton>
            <SylvaButton type="button" variant="glass" size="sm" onClick={exportSelected} disabled={!selectedCount}>
              Export Selected
            </SylvaButton>
            <SylvaButton type="button" variant="glass" size="sm" onClick={exportCurrentPage} disabled={!recruiters.length}>
              Export Page
            </SylvaButton>
            <SylvaButton type="button" variant="primary" size="sm" onClick={exportEntireCompany} disabled={!selectedCompany?.company_key}>
              Export Entire Company
            </SylvaButton>
          </>
        }
      />

      <div className="sylva-split-directory">
        {/* Pane 1: Companies */}
        <SylvaCard title="1. Search Company" style={{ minHeight: 0, display: 'flex', flexDirection: 'column', padding: 16 }}>
          <input
            value={companyQuery}
            onChange={(event) => setCompanyQuery(event.target.value)}
            placeholder="Search company..."
          />
          <div className="custom-scrollbar" style={{ marginTop: 10, flex: 1, minHeight: 0, overflowY: 'auto', display: 'flex', flexDirection: 'column', gap: 8 }}>
            {companiesLoading ? <div style={{ color: 'var(--text-muted)', fontSize: 13 }}>Loading companies...</div> : null}
            {!companiesLoading && companyRows.length === 0 ? (
              <div style={{ color: 'var(--text-muted)', fontSize: 13 }}>No companies match this search.</div>
            ) : null}
            {companyRows.map((company, index) => {
              const active = selectedCompany?.company_key === company.company_key
              const count = company.recruiter_count || 0
              return (
                <button
                  key={company.company_key}
                  type="button"
                  onClick={() => setSelectedCompany(company)}
                  style={{
                    textAlign: 'left',
                    padding: '10px 12px',
                    borderRadius: 'var(--radius-sm)',
                    border: active ? '1px solid var(--accent)' : '1px solid var(--card-border)',
                    background: active ? 'var(--tone-lime-bg)' : 'var(--bg-elevated)',
                    cursor: 'pointer',
                    color: 'var(--text-primary)',
                  }}
                >
                  <div style={{ display: 'flex', justifyContent: 'space-between', gap: 10, alignItems: 'center' }}>
                    <div style={{ display: 'flex', alignItems: 'center', gap: 10, flex: 1, minWidth: 0 }}>
                      <div
                        style={{
                          width: 26,
                          height: 26,
                          borderRadius: 7,
                          border: '1px solid var(--card-border)',
                          background: 'var(--pill-bg)',
                          display: 'flex',
                          alignItems: 'center',
                          justifyContent: 'center',
                          fontSize: 11,
                          fontWeight: 700,
                          color: 'var(--text-secondary)',
                          flexShrink: 0,
                        }}
                      >
                        {index + 1}
                      </div>
                      <div style={{ flex: 1, minWidth: 0 }}>
                        <CompanyIdentity
                          domain={company.logo_domain || company.website || company.email_pattern}
                          name={company.company_name}
                          metadata={company.website || company.email_pattern || 'Domain unlisted'}
                          logo_url={company.logo_url}
                          interactive={false}
                          size={38}
                          logoSize={24}
                          style={{ padding: 0 }}
                        />
                        {(company.tags || company.notes || company.linkedin_url) && (
                          <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', marginTop: 6, paddingLeft: 48 }}>
                            {company.linkedin_url && (
                              <a
                                href={company.linkedin_url}
                                target="_blank"
                                rel="noopener noreferrer"
                                onClick={(e) => e.stopPropagation()}
                                title="LinkedIn Profile"
                                style={{
                                  display: 'inline-flex',
                                  alignItems: 'center',
                                  justifyContent: 'center',
                                  width: 22,
                                  height: 22,
                                  background: 'var(--tone-sky-bg)',
                                  color: 'var(--tone-sky-ink)',
                                  borderRadius: 6,
                                  textDecoration: 'none',
                                  flexShrink: 0,
                                }}
                              >
                                <LinkedInIcon size={12} />
                              </a>
                            )}
                            {company.notes && (
                              <SylvaBadge tone="neutral" icon={FileText}>
                                Notes
                              </SylvaBadge>
                            )}
                            {company.tags && (() => {
                              try {
                                const tags = typeof company.tags === 'string' ? JSON.parse(company.tags) : company.tags
                                if (!Array.isArray(tags)) return null
                                return tags.slice(0, 3).map((tag, i) => (
                                  <SylvaBadge key={i} tone="neutral">{tag}</SylvaBadge>
                                ))
                              } catch {
                                return null
                              }
                            })()}
                          </div>
                        )}
                      </div>
                    </div>
                    <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'flex-end', gap: 4, flexShrink: 0 }}>
                      <div style={{ fontFamily: 'var(--mono)', fontWeight: 700, fontSize: 13, color: 'var(--text-primary)' }}>
                        {count.toLocaleString()}
                      </div>
                      <SylvaBadge tone={count >= 500 ? 'lime' : count >= 50 ? 'sky' : 'neutral'}>
                        {count >= 500 ? 'Enterprise' : count >= 50 ? 'Mid-Market' : 'Boutique'}
                      </SylvaBadge>
                    </div>
                  </div>
                </button>
              )
            })}
          </div>
        </SylvaCard>

        {/* Pane 2: States */}
        <SylvaCard title="2. Select State" style={{ minHeight: 0, display: 'flex', flexDirection: 'column', padding: 16 }}>
          {!selectedCompany ? (
            <div style={{ color: 'var(--text-muted)', fontSize: 13 }}>Pick a company first.</div>
          ) : (
            <div style={{ display: 'flex', flexDirection: 'column', minHeight: 0, flex: 1 }}>
              <div style={{ fontSize: 13.5, fontWeight: 700, color: 'var(--text-primary)', marginBottom: 4 }}>
                {selectedCompany.company_name}
              </div>
              <div style={{ fontSize: 12, color: 'var(--text-muted)', marginBottom: 10 }}>
                {mappedStates.length} mapped state{mappedStates.length === 1 ? '' : 's'}
                {unknownStateCount ? ` · ${unknownStateCount} unmapped` : ''}
              </div>
              <input
                value={stateQuery}
                onChange={(event) => setStateQuery(event.target.value)}
                placeholder="Filter states..."
                style={{ marginBottom: 8 }}
              />
              <button
                type="button"
                onClick={() => setSelectedState(null)}
                style={{
                  width: '100%',
                  padding: '9px 12px',
                  borderRadius: 'var(--radius-sm)',
                  marginBottom: 8,
                  border: !selectedState ? '1px solid var(--accent)' : '1px solid var(--card-border)',
                  background: !selectedState ? 'var(--tone-lime-bg)' : 'var(--bg-elevated)',
                  color: 'var(--text-primary)',
                  cursor: 'pointer',
                  textAlign: 'left',
                  display: 'flex',
                  justifyContent: 'space-between',
                  gap: 10,
                }}
              >
                <span><strong>All states</strong></span>
                <span style={{ fontFamily: 'var(--mono)', fontWeight: 700 }}>{allStatesCount}</span>
              </button>
              <div className="custom-scrollbar" style={{ flex: 1, minHeight: 0, overflowY: 'auto', display: 'flex', flexDirection: 'column', gap: 6 }}>
                {statesLoading ? <div style={{ color: 'var(--text-muted)', fontSize: 13 }}>Loading states...</div> : null}
                {!statesLoading && filteredStateRows.length === 0 ? (
                  <div style={{ color: 'var(--text-muted)', fontSize: 13 }}>
                    {stateQuery ? 'No states match this filter.' : 'No state breakdown available for this company.'}
                  </div>
                ) : null}
                {filteredStateRows.map((row) => {
                  const active = selectedState === row.state
                  const isUnknown = row.state === UNKNOWN_STATE
                  return (
                    <button
                      key={row.state}
                      type="button"
                      onClick={() => setSelectedState(row.state)}
                      style={{
                        textAlign: 'left',
                        padding: '9px 12px',
                        borderRadius: 'var(--radius-sm)',
                        border: active ? '1px solid var(--accent)' : '1px solid var(--card-border)',
                        background: active ? 'var(--tone-lime-bg)' : 'var(--bg-elevated)',
                        cursor: 'pointer',
                        display: 'flex',
                        justifyContent: 'space-between',
                        gap: 10,
                        color: 'var(--text-primary)',
                      }}
                    >
                      <span style={{ minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', fontSize: 13 }}>
                        <strong>{isUnknown ? UNKNOWN_STATE : row.state}</strong>
                        {!isUnknown ? ` - ${stateName(row.state)}` : ''}
                      </span>
                      <span style={{ fontFamily: 'var(--mono)', fontWeight: 700, fontSize: 13, flexShrink: 0 }}>{row.count}</span>
                    </button>
                  )
                })}
              </div>
            </div>
          )}
        </SylvaCard>

        {/* Pane 3: Recruiters */}
        <SylvaCard
          title="3. Recruiters"
          subtitle={selectedCompanyName ? `${selectedCompanyName} · ${activeFilterLabel}` : 'Select a company to load recruiters.'}
          actions={<SylvaBadge tone="neutral">{recruitersLoading ? 'Loading...' : `${recruitersTotal.toLocaleString()} recruiters`}</SylvaBadge>}
          style={{ minHeight: 0, display: 'flex', flexDirection: 'column', gap: 10, padding: 16 }}
        >
          <input
            value={recruiterQuery}
            onChange={(event) => {
              setRecruiterQuery(event.target.value)
              setPage(1)
            }}
            disabled={!selectedCompany}
            placeholder={selectedCompany ? 'Search recruiters by name, email, company, location...' : 'Select a company first'}
          />

          <div
            className="custom-scrollbar"
            style={{
              flex: 1,
              minHeight: 220,
              overflowY: 'auto',
              overflowX: 'auto',
              borderRadius: 'var(--radius-sm)',
              border: '1px solid var(--card-border)',
              background: 'var(--bg-elevated)',
            }}
          >
            {!selectedCompany ? (
              <div style={{ padding: 20, color: 'var(--text-muted)', fontSize: 13 }}>Pick a company to see recruiters.</div>
            ) : recruitersLoading ? (
              <div style={{ padding: 20, color: 'var(--text-muted)', fontSize: 13 }}>Loading recruiters...</div>
            ) : recruiters.length === 0 ? (
              <div style={{ padding: 20, color: 'var(--text-muted)', fontSize: 13 }}>
                {debouncedRecruiterQuery
                  ? 'No recruiters match this search.'
                  : selectedState
                  ? `No recruiters found for ${activeFilterLabel}.`
                  : 'No recruiters found for this company.'}
              </div>
            ) : (
              <table className="sylva-table--stack" style={{ width: '100%', borderCollapse: 'collapse', fontSize: 13.5 }}>
                <thead style={{ position: 'sticky', top: 0, zIndex: 10, background: 'var(--table-header-bg)', backdropFilter: 'blur(12px)' }}>
                  <tr style={{ color: 'var(--text-muted)', fontSize: 12, fontWeight: 700, textTransform: 'uppercase', letterSpacing: '0.05em' }}>
                    <th style={{ width: 36, padding: '10px 12px', borderBottom: '1px solid var(--card-border)', textAlign: 'left' }}>
                      <input
                        type="checkbox"
                        checked={allOnPageSelected}
                        onChange={(event) => toggleSelectAllOnPage(event.target.checked)}
                        style={{ width: 'auto' }}
                      />
                    </th>
                    <th style={{ padding: '10px 12px', borderBottom: '1px solid var(--card-border)', textAlign: 'left' }}>Name</th>
                    <th style={{ padding: '10px 12px', borderBottom: '1px solid var(--card-border)', textAlign: 'left' }}>Email</th>
                    <th style={{ padding: '10px 12px', borderBottom: '1px solid var(--card-border)', textAlign: 'left' }}>Location</th>
                    <th style={{ padding: '10px 12px', borderBottom: '1px solid var(--card-border)', textAlign: 'left' }}>Phone</th>
                  </tr>
                </thead>
                <tbody>
                  {recruiters.map((recruiter) => (
                    <RecruiterRow
                      key={recruiter.recruiter_id}
                      recruiter={recruiter}
                      isSelected={selectedRecruiters.has(recruiter.recruiter_id)}
                      toggleSelection={toggleSelection}
                      handleUpdateEmail={handleUpdateEmail}
                    />
                  ))}
                </tbody>
              </table>
            )}
          </div>

          {selectedCompany && (
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 10, fontSize: 12, color: 'var(--text-muted)', flexWrap: 'wrap' }}>
              <div>
                {recruitersLoading ? 'Loading pages...' : `Page ${page} / ${totalPages}`}
                {selectedCount ? ` · ${selectedCount} selected` : ''}
              </div>
              <div style={{ display: 'flex', gap: 8 }}>
                <SylvaButton
                  type="button"
                  variant="glass"
                  size="sm"
                  onClick={() => setPage((currentPage) => Math.max(1, currentPage - 1))}
                  disabled={page <= 1 || recruitersLoading}
                >
                  Prev
                </SylvaButton>
                <SylvaButton
                  type="button"
                  variant="glass"
                  size="sm"
                  onClick={() => setPage((currentPage) => Math.min(totalPages, currentPage + 1))}
                  disabled={page >= totalPages || recruitersLoading}
                >
                  Next
                </SylvaButton>
              </div>
            </div>
          )}
        </SylvaCard>
      </div>

      {toastMsg && (
        <div style={{ position: 'fixed', bottom: 18, right: 18, zIndex: 50 }}>
          <div className="sylva-card" style={{ padding: '10px 14px', fontSize: 13 }}>{toastMsg.message}</div>
        </div>
      )}

      {/* Floating Bulk Selection Dock */}
      {selectedCount > 0 && !isComposeOpen && createPortal(
        <div
          className="sylva-glass-bar"
          style={{
            position: 'fixed',
            bottom: 24,
            left: '50%',
            transform: 'translateX(-50%)',
            background: 'var(--float)',
            border: '1px solid var(--card-border)',
            borderRadius: 999,
            padding: '8px 14px 8px 18px',
            display: 'flex',
            alignItems: 'center',
            gap: 10,
            boxShadow: 'var(--shadow-pop)',
            zIndex: 9999,
            flexWrap: 'wrap',
          }}
        >
          <span style={{ color: 'var(--text-primary)', fontSize: 13, fontWeight: 700 }}>
            {selectedCount} selected
          </span>
          <SylvaButton
            type="button"
            variant="glass"
            size="sm"
            icon={Download}
            onClick={async () => {
              const toastId = toast.loading('Exporting selected recruiters to CSV...')
              try {
                const ids = Array.from(selectedRecruiters.keys())
                const res = await api.post('/recruiters/export', { recruiter_ids: ids }, { responseType: 'blob' })
                const url = window.URL.createObjectURL(new Blob([res.data]))
                const link = document.createElement('a')
                link.href = url
                link.setAttribute('download', `selected_recruiters_${ids.length}.csv`)
                document.body.appendChild(link)
                link.click()
                link.remove()
                toast.success(`Exported ${ids.length} recruiters to CSV!`, { id: toastId })
              } catch {
                toast.error('Failed to export CSV', { id: toastId })
              }
            }}
          >
            Export CSV
          </SylvaButton>
          <SylvaButton type="button" variant="glass" size="sm" icon={FolderPlus} onClick={() => setIsPoolModalOpen(true)}>
            Save to Talent Pool
          </SylvaButton>
          <SylvaButton type="button" variant="primary" size="sm" icon={Mail} onClick={() => setIsComposeOpen(true)}>
            Compose Mail
          </SylvaButton>
          <button
            type="button"
            className="sylva-icon-btn"
            style={{ width: 28, height: 28 }}
            onClick={() => setSelectedRecruiters(new Map())}
            title="Clear selection"
          >
            <X size={13} />
          </button>
        </div>,
        document.body
      )}

      {isPoolModalOpen && (
        <SaveToTalentPoolModal
          isOpen={isPoolModalOpen}
          onClose={() => setIsPoolModalOpen(false)}
          recruiterIds={Array.from(selectedRecruiters.keys())}
          onSaved={() => showToast('Saved candidates to Talent Pool!', 'success')}
        />
      )}

      {isComposeOpen && createPortal(
        <OutlookComposeOverlay
          recipients={Array.from(selectedRecruiters.values())}
          onClose={() => setIsComposeOpen(false)}
          onSend={async (data) => {
            try {
              let sentCount = 0
              for (const rec of data.recipients) {
                await api.post('/accounts/quick-send', {
                  to_email: rec.email,
                  cc: data.cc || undefined,
                  bcc: data.bcc || undefined,
                  subject: data.subject,
                  body: data.body,
                })
                sentCount++
              }
              showToast(`Dispatched ${sentCount} email${sentCount > 1 ? 's' : ''} with CC via local Outlook!`, 'success')
              setIsComposeOpen(false)
            } catch (err) {
              console.error(err)
              showToast(err.response?.data?.detail || 'Failed to dispatch email via Outlook', 'error')
            }
          }}
        />,
        document.body
      )}
    </div>
  )
}
