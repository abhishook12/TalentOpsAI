import React, { useState, useEffect, useRef, useCallback, memo } from 'react'
import {
  Activity,
  AlertCircle,
  AlertTriangle,
  ArrowRight,
  BarChart3,
  BookOpen,
  Building2,
  Calendar,
  CalendarPlus,
  CheckSquare,
  ClipboardCheck,
  Clock,
  Code2,
  Copy,
  CopyCheck,
  Database,
  Download,
  Eye,
  GitMerge,
  HelpCircle,
  LayoutDashboard,
  List,
  Loader2,
  Lock,
  LogOut,
  Mail,
  MailX,
  Map,
  MapPin,
  MapPinOff,
  Phone,
  PhoneOff,
  RefreshCw,
  ScanSearch,
  Search,
  Server,
  Sparkles,
  Table,
  Terminal,
  Trash2,
  UploadCloud,
  Users,
  Wrench,
  X,
  Zap,
} from 'lucide-react'
import { useSessionState } from '../hooks/useSessionState'
import api, { getErrorMessage, logout, setStoredToken, clearStoredToken } from '../services/api'
import { exportToExcel } from '../services/export'
import WorkerDashboard from '../components/WorkerDashboard'

import StatCard from '../components/admin/StatCard'
import Section from '../components/admin/Section'
import Badge from '../components/admin/Badge'
import AdminLock from '../components/admin/AdminLock'
import SqlConsole from '../components/admin/SqlConsole'
import SessionRow from '../components/admin/SessionRow'
// ── Helpers ──────────────────────────────────────────────────────────────────
function fmt(n) { return n?.toLocaleString?.() ?? '—' }
function pct(n, t) { return t ? Math.round(n / t * 100) : 0 }

const LiveRecruiterRow = memo(function LiveRecruiterRow({ r, isSelected, toggleSelection, openEdit, handleDelete }) {
  return (
    <tr style={{ borderTop: '1px solid var(--line)' }}>
      <td style={{ padding: '10px 12px' }}>
        <input type="checkbox" checked={isSelected} onChange={() => toggleSelection(r.recruiter_id)} />
      </td>
      <td style={{ padding: '10px 12px', color: 'var(--text)', fontWeight: 600 }}>{r.recruiter_name || '—'}</td>
      <td style={{ padding: '10px 12px', color: 'var(--muted)' }}>{r.email || '—'}</td>
      <td style={{ padding: '10px 12px', color: 'var(--muted)' }}>{r.company_name || 'Independent / Unlisted'}</td>
      <td style={{ padding: '10px 12px', color: 'var(--muted)' }}>{r.location || r.state || '—'}</td>
      <td style={{ padding: '10px 12px' }}>
        <Badge color={r.is_active ? 'var(--brand)' : 'var(--bad)'}>{r.is_active ? 'Active' : 'Inactive'}</Badge>
      </td>
      <td style={{ padding: '10px 12px' }}>
        <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
          <button type="button" onClick={() => openEdit(r)} className="sylva-btn sylva-btn--sm sylva-btn--glass">
            Edit
          </button>
          <button type="button" onClick={() => handleDelete(r)} className="sylva-btn sylva-btn--sm sylva-btn--danger">
            Delete
          </button>
        </div>
      </td>
    </tr>
  )
})

const ReviewQueueRow = memo(function ReviewQueueRow({ r, openReview, markReviewed }) {
  return (
    <div className="sylva-card" style={{ padding: 14 }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', gap: 12, alignItems: 'flex-start' }}>
        <div style={{ minWidth: 0 }}>
          <div style={{ fontSize: 15, fontWeight: 750, color: 'var(--text)' }}>{r.recruiter_name || 'Unnamed recruiter'}</div>
          <div style={{ fontSize: 12, color: 'var(--faint)', marginTop: 4 }}>
            {r.company?.company_name || r.company_name || 'No company'} · {r.location || 'No location'}
          </div>
        </div>
        <span className="sylva-badge sylva-badge--sand">Needs review</span>
      </div>

      <div style={{ marginTop: 12, display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(200px, 1fr))', gap: 10, fontSize: 12.5 }}>
        <div><span style={{ color: 'var(--faint)' }}>Email:</span> <span style={{ color: 'var(--text)' }}>{r.email || '—'}</span></div>
        <div><span style={{ color: 'var(--faint)' }}>Phone:</span> <span style={{ color: 'var(--text)' }}>{r.phone || '—'}</span></div>
        <div><span style={{ color: 'var(--faint)' }}>State:</span> <span style={{ color: 'var(--text)' }}>{r.state || '—'}</span></div>
        <div><span style={{ color: 'var(--faint)' }}>Source:</span> <span style={{ color: 'var(--text)' }}>{r.state_source || '—'}</span></div>
      </div>

      <div style={{ marginTop: 10, fontSize: 12, color: 'var(--muted)', lineHeight: 1.5 }}>
        {r.review_reason || 'No review reason provided.'}
      </div>

      <div style={{ marginTop: 12, display: 'flex', gap: 10, flexWrap: 'wrap' }}>
        <button
          type="button"
          onClick={() => openReview(r)}
          className="sylva-btn sylva-btn--sm sylva-btn--primary"
        >
          Open editor
        </button>
        <button
          type="button"
          onClick={() => markReviewed(r)}
          className="sylva-btn sylva-btn--sm sylva-btn--glass"
        >
          Mark reviewed
        </button>
      </div>
    </div>
  )
})
// ── Main Terminal ─────────────────────────────────────────────────────────────
export default function AdminTerminal() {

  const [stats, setStats] = useState(null)
  const [opsKpis, setOpsKpis] = useState(null)
  const [topStates, setTopStates] = useState([])
  const [recentImports, setRecentImports] = useState([])
  const [dupes, setDupes] = useState(null)
  const [dataOps, setDataOps] = useState(null)
  const [features, setFeatures] = useState([])
  const [searchIntel, setSearchIntel] = useState(null)
  const [exportIntel, setExportIntel] = useState(null)
  const [alerts, setAlerts] = useState([])
  const [activityFeed, setActivityFeed] = useState(null)
  const [stateCoverage, setStateCoverage] = useState(null)
  const [fieldAudit, setFieldAudit] = useState(null)
  const [dataQuality, setDataQuality] = useState(null)
  const [tableSizes, setTableSizes] = useState([])
  const [sysInfo, setSysInfo] = useState(null)
  const [orphans, setOrphans] = useState(null)
  const [liveRecruiters, setLiveRecruiters] = useState({ results: [], total_count: 0, page: 1, total_pages: 1 })
  const [liveRecruitersLoading, setLiveRecruitersLoading] = useState(false)
  const [liveRecruiterQuery, setLiveRecruiterQuery] = useSessionState('at_lrQuery', '')
  const [liveRecruiterState, setLiveRecruiterState] = useSessionState('at_lrState', '')
  const [liveRecruiterCompany, setLiveRecruiterCompany] = useSessionState('at_lrCompany', '')
  const [liveRecruiterJobId, setLiveRecruiterJobId] = useSessionState('at_lrJobId', '')
  const [liveRecruiterPage, setLiveRecruiterPage] = useSessionState('at_lrPage', 1)
  const [selectedRecruiters, setSelectedRecruiters] = useState([])
  const [reviewPanelOpen, setReviewPanelOpen] = useState(false)
  const [reviewQueue, setReviewQueue] = useState({ results: [], total_count: 0, page: 1, total_pages: 1 })
  const [reviewQueueLoading, setReviewQueueLoading] = useState(false)
  const [reviewQueueError, setReviewQueueError] = useState('')
  const [reviewQueuePage, setReviewQueuePage] = useState(1)
  const [editRecruiter, setEditRecruiter] = useState(null)
  const [resolveAfterSave, setResolveAfterSave] = useState(false)
  const [editRecruiterForm, setEditRecruiterForm] = useState({
    recruiter_name: '',
    email: '',
    phone: '',
    linkedin: '',
    location: '',
    specialization: '',
    company_id: '',
    email2: '',
    phone2: '',
    email3: '',
    phone3: '',
    email4: '',
    phone4: '',
    notes: '',
  })
  const [savingRecruiter, setSavingRecruiter] = useState(false)
  const [cacheMsg, setCacheMsg] = useState(null)
  const [loading, setLoading] = useState(false)
  const [activeTab, setActiveTab] = useState(() => {
    return localStorage.getItem('admin_active_tab') || 'overview'
  })

  useEffect(() => {
    localStorage.setItem('admin_active_tab', activeTab)
  }, [activeTab])
  const [logLines, setLogLines] = useState([])
  const logRef = useRef()
  const [visitorLogs, setVisitorLogs] = useState(null)
  const [visitorSummary, setVisitorSummary] = useState(null)
  const [logDays, setLogDays] = useSessionState('at_logDays', 7)
  const [expandedSession, setExpandedSession] = useState(null)
  const [loadingLogs, setLoadingLogs] = useState(false)
  const [logsError, setLogsError] = useState(null)
  const [actionNotice, setActionNotice] = useState(null)

  const log = useCallback((msg, type = 'info') => {
    const ts = new Date().toLocaleTimeString('en-US', { hour12: false })
    setLogLines(prev => [...prev.slice(-80), { ts, msg, type }])
  }, [])

  const sleep = (ms) => new Promise(resolve => setTimeout(resolve, ms))

  const callWithRetry = useCallback(async (fn, { retries = 1, treat404AsSuccess = false } = {}) => {
    let lastError = null
    for (let attempt = 0; attempt <= retries; attempt += 1) {
      try {
        return await fn()
      } catch (error) {
        lastError = error
        const status = error?.response?.status
        const isNetworkError = error?.message === 'Network Error' || error?.code === 'ERR_NETWORK'
        const isRetryable = isNetworkError || (status >= 500 && status < 600)
        if (attempt < retries && isRetryable) {
          log(`Retrying request after ${isNetworkError ? 'network' : `HTTP ${status}`} error…`, 'warn')
          await sleep(1400)
          continue
        }
        if (treat404AsSuccess && status === 404) {
          return { data: { alreadyDeleted: true } }
        }
        throw error
      }
    }
    throw lastError
  }, [log])

  const [unlocked, setUnlocked] = useState(true)
  const [authError, setAuthError] = useState('')
  const [authChecking, setAuthChecking] = useState(false)

  const unlock = async (pin, opts = {}) => {
    setAuthError('')
    setUnlocked(true)
  }

  const doLogout = async () => {
    clearStoredToken()
    try { await logout() } catch { /* ignore logout error */ }
    setUnlocked(true)
    setActiveTab('overview')
  }

  useEffect(() => {
    setUnlocked(true)
    setAuthChecking(false)
  }, [])

  const loadAll = useCallback(async () => {
    if (!unlocked) return
    setLoading(true)
    log('Connecting to TalentOps backend…')
    let sawUnauthorized = false
    
    const safeGet = async (url) => {
      try {
        const res = await api.get(url)
        if (typeof res.data === 'string' && res.data.trim().startsWith('<')) {
          log(`✗ Invalid response for ${url}`, 'warn')
          return null
        }
        return res.data
      } catch (e) {
        const status = e?.response?.status
        if (status === 401) {
          sawUnauthorized = true
          return null
        }
        log(`✗ Failed to load ${url}`, 'warn')
        return null
      }
    }

    const [s, ok, ts, ri, fa, tbl, sys, orp, dq, dop, uop, si, ei, al, feed, cov] = await Promise.all([
      safeGet('/admin/stats'),
      safeGet('/admin/ops-kpis'),
      safeGet('/admin/top-states'),
      safeGet('/admin/recent-imports'),
      safeGet('/admin/field-audit'),
      safeGet('/admin/table-sizes'),
      safeGet('/admin/system-info'),
      safeGet('/admin/orphan-companies'),
      safeGet('/admin/data-quality'),
      safeGet('/admin/data-operations'),
      safeGet('/admin/search-activity'),
      safeGet('/admin/export-analytics'),
      safeGet('/admin/alerts'),
      safeGet('/admin/activity-feed'),
      safeGet('/admin/state-coverage'),
    ])

    if (s && typeof s === 'object') setStats(s)
    if (ok && typeof ok === 'object') setOpsKpis(ok)
    if (ts) setTopStates(Array.isArray(ts) ? ts : (Array.isArray(ts?.top_states) ? ts.top_states : []))
    if (ri) setRecentImports(Array.isArray(ri) ? ri : (Array.isArray(ri?.recent_imports) ? ri.recent_imports : []))
    if (fa && typeof fa === 'object') setFieldAudit(fa)
    if (tbl) setTableSizes(Array.isArray(tbl) ? tbl : (Array.isArray(tbl?.table_sizes) ? tbl.table_sizes : []))
    if (sys && typeof sys === 'object') setSysInfo(sys)
    if (orp && typeof orp === 'object') setOrphans(orp)
    if (dq && typeof dq === 'object') setDataQuality(dq)
    if (dop && typeof dop === 'object') setDataOps(dop)
    if (si && typeof si === 'object') setSearchIntel(si)
    if (ei && typeof ei === 'object') setExportIntel(ei)
    if (al) setAlerts(Array.isArray(al?.alerts) ? al.alerts : (Array.isArray(al) ? al : []))
    if (feed && typeof feed === 'object') setActivityFeed(feed)
    if (cov && typeof cov === 'object') setStateCoverage(cov)
    
    if (sawUnauthorized) {
      let stillValid = false
      try {
        await api.get('/auth/me')
        stillValid = true
      } catch (err) {
        stillValid = false
      }
      if (!stillValid) {
        setAuthError('Session expired. Please log in again.')
        setUnlocked(false)
        setLoading(false)
        return
      }
      setAuthError('')
    }

    if (s && sys) {
      log(`✓ Stats loaded: ${s.total_recruiters?.toLocaleString()} recruiters, ${s.total_companies?.toLocaleString()} companies`, 'ok')
      log(`✓ DB size: ${sys.database_size} · Uptime: ${sys.uptime}`, 'ok')
    }
    
    setLoading(false)
  }, [unlocked, log])

  useEffect(() => { loadAll() }, [loadAll])

  useEffect(() => {
    if (logRef.current) logRef.current.scrollTop = logRef.current.scrollHeight
  }, [logLines])



  const verifyFeature = async (featureId, status) => {
    try {
      await api.post(`/updates/verify/${featureId}`, { status });
      log(`✓ Feature ${featureId} marked as ${status}`, 'ok');
      const res = await api.get('/updates/features');
      setFeatures(res.data.features || []);
    } catch(e) {
      log(`✗ Failed to update feature: ` + getErrorMessage(e), 'error');
    }
  }

  const runCleanup = async () => {
    if (!window.confirm('This will delete old logs, stale upload staging data, and recruiters missing both email and phone. It will also compact storage to reclaim space. Continue?')) return;
    setLoading(true);
    try {
      const res = await api.post('/admin/cleanup?compact=true');
      log(`✓ Cleanup complete: ${Object.values(res.data || {}).filter(v => typeof v === 'number').reduce((sum, value) => sum + value, 0)} records removed.`, 'ok');
      loadAll();
    } catch (e) {
      log('✗ Cleanup failed: ' + getErrorMessage(e), 'error');
    }
    setLoading(false);
  }

  const exportProblems = () => {
    if (!dataOps) return;
    const all = [...(dataOps.samples?.missing_emails || []), ...(dataOps.samples?.unmapped_states || [])];
    exportToExcel(all, 'problem_records');
  }

  const loadDupes = async () => {
    log('Scanning for duplicate emails…')
    try {
      const res = await api.get('/admin/duplicates')
      setDupes(res.data)
      log(`✓ Found ${res.data.total_duplicate_groups} duplicate email groups`, res.data.total_duplicate_groups > 0 ? 'warn' : 'ok')
    } catch { log('✗ Failed to load duplicates', 'error') }
  }

  const retryImport = async (jobId) => {
    if (!jobId) return
    log(`Retrying import job ${jobId}...`)
    try {
      await api.post(`/upload/jobs/${jobId}/retry`)
      log('✓ Retry triggered', 'ok')
      await loadAll()
    } catch (e) {
      log('✗ Retry failed: ' + getErrorMessage(e, e.message || 'unknown error'), 'error')
    }
  }

  const clearCache = async () => {
    try {
      await api.post('/admin/clear-cache')
      setCacheMsg('✓ Analytics cache cleared!'); setTimeout(() => setCacheMsg(null), 3000)
      log('✓ Analytics cache cleared', 'ok')
    } catch { log('✗ Failed to clear cache', 'error') }
  }

  const createParquetSnapshot = async () => {
    log('Generating forensic Parquet snapshot...', 'warn')
    try {
      const res = await api.post('/admin/backup/snapshot', { reason: 'Admin UI Trigger' })
      log(`✓ Parquet snapshot created: ${res.data.filename} (${res.data.size_mb} MB)`, 'ok')
      alert(`Forensic snapshot created: ${res.data.filename} (${res.data.size_mb} MB)`)
    } catch (e) {
      log('✗ Snapshot creation failed: ' + getErrorMessage(e), 'error')
    }
  }

  const runParquetDedupMerge = async () => {
    if (!window.confirm('Run automated deduplication and profile consolidation on the 367k+ Parquet roster?')) return
    log('Executing Parquet deduplication & contact consolidation...', 'warn')
    try {
      const res = await api.post('/admin/deduplicate/merge', { match_strategy: 'email', max_clusters: 50, dry_run: false })
      log(`✓ Consolidated ${res.data.records_consolidated} duplicate records across ${res.data.clusters_processed} clusters!`, 'ok')
      alert(`Consolidated ${res.data.records_consolidated} duplicate records into canonical profiles!`)
      await loadAll()
    } catch (e) {
      log('✗ Deduplication failed: ' + getErrorMessage(e), 'error')
    }
  }

  const loadVisitorLogs = useCallback(async (days = logDays) => {
    setLoadingLogs(true)
    setLogsError(null)
    log(`Loading visitor logs for last ${days} days…`)
    try {
      const [logsRes, summRes] = await Promise.all([
        api.get(`/admin/visitor-logs?days=${days}&limit=300`),
        api.get(`/admin/visitor-summary?days=${days}`),
      ])
      setVisitorLogs(logsRes.data)
      setVisitorSummary(summRes.data)
      const n = logsRes.data.total
      const v = logsRes.data.total_visits ?? 0
      log(`✓ Loaded ${n} session(s) from ${v} page visit(s)`, 'ok')
    } catch (e) {
      const msg = e.response?.data?.detail || e.message || 'unknown error'
      setLogsError(msg)
      setVisitorLogs(null)
      setVisitorSummary(null)
      log('✗ Failed to load visitor logs: ' + msg, 'error')
    }
    setLoadingLogs(false)
  }, [logDays, log])

  const loadLiveRecruiters = useCallback(async (signal) => {
    if (!unlocked || activeTab !== 'ops') return
    setLiveRecruitersLoading(true)
    try {
      const params = new URLSearchParams()
      params.set('page', String(liveRecruiterPage))
      params.set('limit', '12')
      params.set('sort_by', 'created_at')
      params.set('sort_desc', 'true')
      if (liveRecruiterQuery.trim()) params.set('search', liveRecruiterQuery.trim())
      if (liveRecruiterState.trim()) params.set('state', liveRecruiterState.trim())
      if (liveRecruiterCompany.trim()) params.set('company', liveRecruiterCompany.trim())
      if (liveRecruiterJobId.trim()) params.set('source_job_id', liveRecruiterJobId.trim())
      const { data } = await api.get(`/recruiters/?${params.toString()}`, { signal })
      setLiveRecruiters(data || { results: [], total_count: 0, page: 1, total_pages: 1 })
      setSelectedRecruiters([])
    } catch (e) {
      if (e?.name === 'CanceledError' || e?.code === 'ERR_CANCELED') return
      log('✗ Failed to load live recruiter data: ' + getErrorMessage(e), 'error')
      setLiveRecruiters({ results: [], total_count: 0, page: 1, total_pages: 1 })
    } finally {
      setLiveRecruitersLoading(false)
    }
  }, [unlocked, activeTab, liveRecruiterPage, liveRecruiterQuery, liveRecruiterState, liveRecruiterCompany, liveRecruiterJobId, log])

  const loadReviewQueue = useCallback(async () => {
    if (!unlocked) return
    setReviewQueueLoading(true)
    setReviewQueueError('')
    try {
      const params = new URLSearchParams()
      params.set('page', String(reviewQueuePage))
      params.set('limit', '8')
      params.set('needs_review', 'true')
      params.set('sort_by', 'created_at')
      params.set('sort_desc', 'true')
      const { data } = await api.get(`/recruiters/?${params.toString()}`)
      setReviewQueue(data || { results: [], total_count: 0, page: 1, total_pages: 1 })
    } catch (e) {
      const message = getErrorMessage(e)
      setReviewQueueError(message)
      log('✗ Failed to load review queue: ' + message, 'error')
      setReviewQueue({ results: [], total_count: 0, page: 1, total_pages: 1 })
    } finally {
      setReviewQueueLoading(false)
    }
  }, [unlocked, reviewQueuePage, log])

  useEffect(() => {
    if (unlocked && activeTab === 'ops') {
      const controller = new AbortController()
      const t = setTimeout(() => loadLiveRecruiters(controller.signal), 250)
      return () => {
        clearTimeout(t)
        controller.abort()
      }
    }
  }, [unlocked, activeTab, liveRecruiterPage, liveRecruiterQuery, liveRecruiterState, liveRecruiterCompany, loadLiveRecruiters])

  useEffect(() => {
    if (!reviewPanelOpen || !unlocked) return undefined
    const t = setTimeout(() => loadReviewQueue(), 150)
    return () => clearTimeout(t)
  }, [loadReviewQueue, reviewPanelOpen, unlocked, reviewQueuePage])

  const toggleRecruiterSelection = useCallback((id) => {
    setSelectedRecruiters(prev => prev.includes(id) ? prev.filter(item => item !== id) : [...prev, id])
  }, [])

  const openRecruiterEdit = useCallback((recruiter) => {
    setEditRecruiter(recruiter)
    setResolveAfterSave(false)
    setEditRecruiterForm({
      recruiter_name: recruiter.recruiter_name || '',
      email: recruiter.email || '',
      phone: recruiter.phone || '',
      linkedin: recruiter.linkedin || '',
      specialization: recruiter.specialization || '',
      company_id: recruiter.company_id || '',
      location: recruiter.location || '',
      is_active: recruiter.is_active !== false,
      email2: recruiter.email2 || '',
      phone2: recruiter.phone2 || '',
      notes: recruiter.notes || '',
    })
  }, [])

  const openReviewRecruiter = useCallback((recruiter) => {
    setEditRecruiter(recruiter)
    setResolveAfterSave(true)
    setEditRecruiterForm({
      recruiter_name: recruiter.recruiter_name || '',
      email: recruiter.email || '',
      phone: recruiter.phone || '',
      linkedin: recruiter.linkedin || '',
      specialization: recruiter.specialization || '',
      company_id: recruiter.company_id || '',
      location: recruiter.location || '',
      is_active: recruiter.is_active !== false,
      email2: recruiter.email2 || '',
      phone2: recruiter.phone2 || '',
      notes: recruiter.notes || '',
    })
  }, [])

  const saveRecruiter = async () => {
    if (!editRecruiter) return
    if (!editRecruiterForm.recruiter_name.trim() || !editRecruiterForm.email.trim()) {
      log('Recruiter name and email are required.', 'warn')
      return
    }
    setSavingRecruiter(true)
    try {
      const payload = {
        ...editRecruiterForm,
        company_id: editRecruiterForm.company_id ? Number(editRecruiterForm.company_id) : null,
        needs_review: resolveAfterSave ? false : editRecruiter.needs_review,
        review_reason: resolveAfterSave ? '' : editRecruiter.review_reason,
      }
      await api.put(`/recruiters/${editRecruiter.recruiter_id}`, payload)
      log(`✓ Updated ${editRecruiter.recruiter_name}`, 'ok')
      setEditRecruiter(null)
      setResolveAfterSave(false)
      await loadLiveRecruiters()
      if (reviewPanelOpen) await loadReviewQueue()
    } catch (e) {
      log('✗ Failed to update recruiter: ' + getErrorMessage(e), 'error')
    } finally {
      setSavingRecruiter(false)
    }
  }

  const markRecruiterReviewed = useCallback(async (recruiter) => {
    if (!recruiter?.recruiter_id) return
    try {
      await api.put(`/recruiters/${recruiter.recruiter_id}`, {
        recruiter_name: recruiter.recruiter_name || '',
        email: recruiter.email || '',
        phone: recruiter.phone || '',
        linkedin: recruiter.linkedin || '',
        specialization: recruiter.specialization || '',
        company_id: recruiter.company_id ? Number(recruiter.company_id) : null,
        location: recruiter.location || '',
        is_active: recruiter.is_active !== false,
        email2: recruiter.email2 || '',
        phone2: recruiter.phone2 || '',
        email3: recruiter.email3 || '',
        phone3: recruiter.phone3 || '',
        email4: recruiter.email4 || '',
        phone4: recruiter.phone4 || '',
        notes: recruiter.notes || '',
        needs_review: false,
        review_reason: '',
      })
      log(`✓ Marked ${recruiter.recruiter_name || 'recruiter'} as reviewed`, 'ok')
      await loadReviewQueue()
      await loadLiveRecruiters()
    } catch (e) {
      log('✗ Failed to mark recruiter reviewed: ' + getErrorMessage(e), 'error')
    }
  }, [loadReviewQueue, loadLiveRecruiters, log])

  const deleteRecruiter = useCallback(async (recruiter) => {
    if (!window.confirm(`Delete ${recruiter.recruiter_name}?`)) return
    try {
      await callWithRetry(() => api.delete(`/recruiters/${recruiter.recruiter_id}`), { retries: 1, treat404AsSuccess: true })
      setLiveRecruiters(prev => ({
        ...prev,
        results: (prev.results || []).filter(item => item.recruiter_id !== recruiter.recruiter_id),
        total_count: Math.max(0, (prev.total_count || 0) - 1),
      }))
      log(`✓ Deleted ${recruiter.recruiter_name}`, 'ok')
      setActionNotice({ type: 'success', text: `Deleted ${recruiter.recruiter_name}` })
      setSelectedRecruiters(prev => prev.filter(id => id !== recruiter.recruiter_id))
      await loadLiveRecruiters()
    } catch (e) {
      const msg = getErrorMessage(e)
      setActionNotice({ type: 'error', text: `Delete failed: ${msg}` })
      log('✗ Failed to delete recruiter: ' + msg, 'error')
    }
  }, [callWithRetry, loadLiveRecruiters, log])

  const batchUpdateRecruiters = async (updates) => {
    if (!selectedRecruiters.length) return
    try {
      await api.post('/recruiters/batch-update', { ids: selectedRecruiters, ...updates })
      log(`✓ Updated ${selectedRecruiters.length} recruiter(s)`, 'ok')
      setSelectedRecruiters([])
      await loadLiveRecruiters()
    } catch (e) {
      log('✗ Batch update failed: ' + getErrorMessage(e), 'error')
    }
  }

  const batchDeleteRecruiters = async () => {
    if (!selectedRecruiters.length) return
    if (!window.confirm(`Delete ${selectedRecruiters.length} selected recruiter(s)?`)) return
    try {
      await callWithRetry(() => api.post('/recruiters/batch-delete', { ids: selectedRecruiters }), { retries: 1, treat404AsSuccess: true })
      setLiveRecruiters(prev => ({
        ...prev,
        results: (prev.results || []).filter(item => !selectedRecruiters.includes(item.recruiter_id)),
        total_count: Math.max(0, (prev.total_count || 0) - selectedRecruiters.length),
      }))
      log(`✓ Deleted ${selectedRecruiters.length} recruiter(s)`, 'ok')
      setActionNotice({ type: 'success', text: `Deleted ${selectedRecruiters.length} selected recruiter(s)` })
      setSelectedRecruiters([])
      await loadLiveRecruiters()
    } catch (e) {
      const msg = getErrorMessage(e)
      setActionNotice({ type: 'error', text: `Batch delete failed: ${msg}` })
      log('✗ Batch delete failed: ' + msg, 'error')
    }
  }

  const exportSelectedRecruiters = () => {
    const rows = liveRecruiters.results.filter(r => selectedRecruiters.includes(r.recruiter_id))
    exportToExcel(rows, 'selected_recruiters')
  }

  const openReviewPanel = () => {
    setReviewQueuePage(1)
    setReviewQueueError('')
    setReviewPanelOpen(true)
  }

  const closeRecruiterEditor = () => {
    setEditRecruiter(null)
    setResolveAfterSave(false)
  }

  const clearRecruiterBatchFilter = () => {
    setLiveRecruiterJobId('')
    setLiveRecruiterPage(1)
  }


  useEffect(() => {
    if (unlocked && activeTab === 'logbook') {
      loadVisitorLogs(logDays)
    }
  }, [unlocked, activeTab, loadVisitorLogs, logDays])

  const TABS = [
    { id: 'overview', icon: LayoutDashboard, label: 'Overview' },
    { id: 'ops', icon: Database, label: 'Data Operations' },
    { id: 'intel', icon: Sparkles, label: 'Search Logs' },
    { id: 'exports', icon: Download, label: 'Export Analytics' },
    { id: 'system', icon: Server, label: 'System Health' },
    { id: 'logbook', icon: BookOpen, label: 'Visitor Log Book' },
    { id: 'sql', icon: Code2, label: 'SQL Console' },
    { id: 'logs', icon: Terminal, label: 'Activity Log' },
  ]

  const baseStyle = {
    height: '100%',
    minHeight: 0,
    display: 'flex',
    flexDirection: 'column',
    overflow: 'hidden',
    background: 'transparent',
    fontFamily: 'var(--font)',
    color: 'var(--text)',
  }

  return (
    <div style={baseStyle}>
      <style>{`
        @keyframes spin { from { transform: rotate(0deg); } to { transform: rotate(360deg); } }
        @keyframes fadeUp { from { opacity: 0; transform: translateY(10px); } to { opacity: 1; transform: translateY(0); } }
      `}</style>

      {/* Header */}
      <div style={{ background: 'var(--glass)', backdropFilter: 'blur(14px)', borderBottom: '1px solid var(--line)', padding: '14px 24px', display: 'flex', alignItems: 'center', flexWrap: 'wrap', gap: 12, position: 'sticky', top: 0, zIndex: 50 }}>
        <div style={{ width: 36, height: 36, borderRadius: 10, background: 'var(--brand-bg)', border: '1px solid var(--brand-border)', display: 'flex', alignItems: 'center', justifyContent: 'center', color: 'var(--brand)' }}>
          <Terminal size={18} />
        </div>
        <div>
          <div style={{ fontSize: 17, fontWeight: 700, color: 'var(--text)' }}>Operational Command Center</div>
          <div style={{ fontSize: 12.5, color: 'var(--muted)' }}>TalentOps · Privileged Access</div>
        </div>
        <div style={{ marginLeft: 'auto', display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
          {loading && <span style={{ fontSize: 12.5, color: 'var(--muted)', display: 'flex', alignItems: 'center', gap: 6 }}><Loader2 size={14} className="animate-spin" /> Loading…</span>}
          <button
            type="button"
            onClick={openReviewPanel}
            title="Open the review queue"
            className="sylva-btn sylva-btn--sm sylva-btn--primary"
          >
            <ClipboardCheck size={14} /> Review Panel
            {dataQuality?.needs_review_count != null && (
              <span style={{ marginLeft: 4, padding: '1px 7px', borderRadius: 999, background: 'rgba(19, 23, 26, 0.16)', color: 'var(--on-accent)', fontSize: 11, fontWeight: 700 }}>
                {fmt(dataQuality.needs_review_count)}
              </span>
            )}
          </button>
          <button type="button" onClick={loadAll} className="sylva-btn sylva-btn--sm sylva-btn--glass">
            <RefreshCw size={14} /> Refresh
          </button>
          <button type="button" onClick={runCleanup} className="sylva-btn sylva-btn--sm sylva-btn--glass">
            <Trash2 size={14} /> Shrink Storage
          </button>
          {cacheMsg && <span style={{ fontSize: 12.5, color: 'var(--brand)', fontWeight: 600 }}>{cacheMsg}</span>}
          <button type="button" onClick={doLogout} className="sylva-btn sylva-btn--sm sylva-btn--danger">
            <LogOut size={14} /> Logout
          </button>
        </div>
      </div>

      {/* Tabs */}
      <div style={{ display: 'flex', gap: 4, padding: '0 24px', background: 'var(--well)', borderBottom: '1px solid var(--line)', overflowX: 'auto' }}>
        {TABS.map((t) => {
          const TabIcon = t.icon
          const active = activeTab === t.id
          return (
            <button
              key={t.id}
              type="button"
              onClick={() => setActiveTab(t.id)}
              style={{
                background: 'none', border: 'none', padding: '12px 14px', fontSize: 13, fontWeight: active ? 650 : 500,
                color: active ? 'var(--brand)' : 'var(--muted)', cursor: 'pointer', whiteSpace: 'nowrap',
                borderBottom: active ? '2px solid var(--brand)' : '2px solid transparent',
                display: 'flex', alignItems: 'center', gap: 7, transition: 'all 0.15s',
              }}
            >
              <TabIcon size={15} />{t.label}
            </button>
          )
        })}
      </div>

      {actionNotice && (
        <div style={{
          margin: '14px 24px 0',
          padding: '10px 14px',
          borderRadius: 10,
          border: `1px solid ${actionNotice.type === 'success' ? 'var(--brand-border)' : 'color-mix(in srgb, var(--bad) 28%, transparent)'}`,
          background: actionNotice.type === 'success' ? 'var(--brand-bg)' : 'color-mix(in srgb, var(--bad) 10%, transparent)',
          color: actionNotice.type === 'success' ? 'var(--brand)' : 'var(--bad)',
          fontSize: 12.5,
          fontWeight: 600,
        }}>
          {actionNotice.text}
        </div>
      )}

      {/* Content — scrollable */}
      <div style={{ flex: 1, minHeight: 0, overflowY: 'auto', padding: '20px 24px 28px', maxWidth: 1320, margin: '0 auto', width: '100%' }}>

        {/* ── OVERVIEW TAB ── */}
        {activeTab === 'overview' && (
          <div style={{ animation: 'fadeUp 0.25s ease' }}>
            {/* KPI Grid */}
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(200px, 1fr))', gap: 14, marginBottom: 16 }}>
              <StatCard icon={Users} label="Total Recruiters" value={opsKpis?.total_recruiters != null ? fmt(opsKpis.total_recruiters) : 'No Data Available'} color="var(--brand)" glow />
              <StatCard icon={Building2} label="Total Companies" value={opsKpis?.total_companies != null ? fmt(opsKpis.total_companies) : 'No Data Available'} color="var(--sky)" />
              <StatCard icon={Map} label="Total States" value={opsKpis?.total_states != null ? fmt(opsKpis.total_states) : 'No Data Available'} color="var(--violet)" />
              <StatCard icon={Search} label="Searches Today" value={opsKpis?.searches_today != null ? fmt(opsKpis.searches_today) : 'No Data Available'} color="var(--sand)" />
              <StatCard icon={Database} label="Database Size" value={opsKpis?.database_size != null ? opsKpis.database_size : 'No Data Available'} color="var(--text)" glow />
            </div>

            {stats && (
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(200px, 1fr))', gap: 14, marginBottom: 24 }}>
                <StatCard icon={Mail} label="With Email" value={fmt(stats.with_email)} sub={`${pct(stats.with_email, stats.total_recruiters)}% coverage`} color="var(--brand)" />
                <StatCard icon={Phone} label="With Phone" value={fmt(stats.with_phone)} sub={`${pct(stats.with_phone, stats.total_recruiters)}% coverage`} color="var(--sky)" />
                <StatCard icon={MapPin} label="Unique Locations" value={fmt(stats.unique_locations)} color="var(--violet)" />
                <StatCard icon={CalendarPlus} label="Added Today" value={fmt(stats.added_today)} sub={`${fmt(stats.added_week)} this week`} color="var(--brand)" glow={stats.added_today > 0} />
              </div>
            )}

            {/* Top States + Recent Imports */}
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 320px), 1fr))', gap: 20 }}>
              <Section title="Top States by Recruiter Count" icon={Map}>
                <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                  {(Array.isArray(topStates) ? topStates : []).map((s, i) => {
                    const max = (Array.isArray(topStates) && topStates[0]?.count) || 1
                    const w = Math.round(s.count / max * 100)
                    return (
                      <div key={i} style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                        <span style={{ fontSize: 11, color: 'var(--faint)', minWidth: 18, textAlign: 'right' }}>{i+1}</span>
                        <span style={{ fontSize: 12, color: 'var(--muted)', minWidth: 100, fontFamily: 'var(--mono)' }}>{s.state || '(blank)'}</span>
                        <div style={{ flex: 1, height: 6, background: 'var(--well)', borderRadius: 99, overflow: 'hidden' }}>
                          <div style={{ width: `${w}%`, height: '100%', background: 'var(--brand)', borderRadius: 99, transition: 'width 0.6s ease' }} />
                        </div>
                        <span style={{ fontSize: 12, fontWeight: 650, color: 'var(--text)', minWidth: 50, textAlign: 'right', fontFamily: 'var(--mono)' }}>{fmt(s.count)}</span>
                      </div>
                    )
                  })}
                  {(!Array.isArray(topStates) || topStates.length === 0) && (
                    <span style={{ color: 'var(--faint)', fontSize: 12 }}>No state data available.</span>
                  )}
                </div>
              </Section>

              <Section title="Recent Import Activity" icon={Calendar}>
                <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
                  {(Array.isArray(recentImports) ? recentImports : []).map((r, i) => (
                    <div key={i} style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', padding: '7px 12px', background: 'var(--well)', borderRadius: 8, fontSize: 12 }}>
                      <span style={{ color: 'var(--muted)', fontFamily: 'var(--mono)' }}>{r.import_date}</span>
                      <span style={{ fontWeight: 650, color: 'var(--text)' }}>+{fmt(r.count)} records</span>
                    </div>
                  ))}
                  {(!Array.isArray(recentImports) || recentImports.length === 0) && <span style={{ color: 'var(--faint)', fontSize: 12 }}>No import history found.</span>}
                </div>
              </Section>
            </div>

            {/* Operational panels */}
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 320px), 1fr))', gap: 20, marginTop: 20 }}>
              <Section
                title="System Alerts"
                icon={AlertTriangle}
                action={<Badge color={(Array.isArray(alerts) && alerts.some(a => a.severity === 'critical') ? 'var(--bad)' : 'var(--brand)')}>{Array.isArray(alerts) && alerts.some(a => a.severity === 'critical') ? 'CRITICAL' : 'ACTIVE'}</Badge>}
                style={{ marginBottom: 0 }}
              >
                {(!Array.isArray(alerts) || alerts.length === 0) ? (
                  <div style={{ color: 'var(--faint)', fontSize: 12 }}>No alerts detected.</div>
                ) : (
                  <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
                    {(Array.isArray(alerts) ? alerts : []).slice(0, 4).map((a, i) => {
                      const AlertIcon = a.severity === 'critical' ? AlertTriangle : AlertCircle
                      return (
                        <div key={i} style={{ background: 'var(--well)', border: '1px solid var(--line)', borderRadius: 10, padding: 12, display: 'flex', gap: 12, alignItems: 'flex-start' }}>
                          <div style={{ width: 34, height: 34, borderRadius: 10, background: a.severity === 'critical' ? 'color-mix(in srgb, var(--bad) 14%, transparent)' : 'var(--glass)', border: `1px solid ${a.severity === 'critical' ? 'color-mix(in srgb, var(--bad) 28%, transparent)' : 'var(--line)'}`, display: 'flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0, color: a.severity === 'critical' ? 'var(--bad)' : 'var(--warning)' }}>
                            <AlertIcon size={16} />
                          </div>
                          <div style={{ flex: 1 }}>
                            <div style={{ fontSize: 12.5, fontWeight: 700, color: 'var(--text)' }}>{a.title}</div>
                            <div style={{ marginTop: 4, fontSize: 11.5, color: 'var(--muted)', lineHeight: 1.5 }}>{a.detail}</div>
                            {a.action?.tab && (
                              <button
                                type="button"
                                onClick={() => setActiveTab(a.action.tab)}
                                className="sylva-btn sylva-btn--sm sylva-btn--glass"
                                style={{ marginTop: 10 }}
                              >
                                <ArrowRight size={13} /> {a.action.label || 'Open'}
                              </button>
                            )}
                          </div>
                        </div>
                      )
                    })}
                  </div>
                )}
              </Section>

              <div style={{ display: 'flex', flexDirection: 'column', gap: 20 }}>
                <Section title="Search Logs" icon={Sparkles} style={{ marginBottom: 0 }}>
                  <div style={{ display: 'grid', gap: 10 }}>
                    <div style={{ display: 'grid', gridTemplateColumns: '1fr auto', gap: 10, alignItems: 'center' }}>
                      <div style={{ fontSize: 11, color: 'var(--faint)', textTransform: 'uppercase', letterSpacing: '0.08em' }}>Most Searched States</div>
                      <Badge color="var(--muted)">Last 24h</Badge>
                    </div>
                    {(searchIntel?.most_searched_states?.length ? searchIntel.most_searched_states : []).slice(0, 5).map((r, i) => (
                      <div key={i} style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', padding: '7px 12px', background: 'var(--well)', borderRadius: 10, border: '1px solid var(--line)' }}>
                        <span style={{ fontSize: 12, color: 'var(--muted)', fontFamily: 'var(--mono)' }}>{r.key}</span>
                        <span style={{ fontSize: 12, fontWeight: 700, color: 'var(--text)', fontFamily: 'var(--mono)' }}>{fmt(r.count)}</span>
                      </div>
                    ))}
                    {!(searchIntel?.most_searched_states?.length) && <div style={{ color: 'var(--faint)', fontSize: 12 }}>No Data Available</div>}
                  </div>
                </Section>

                <Section title="Activity Feed" icon={Activity} style={{ marginBottom: 0 }}>
                  <div style={{ maxHeight: 210, overflowY: 'auto', display: 'flex', flexDirection: 'column', gap: 8 }}>
                    {(activityFeed?.items || []).slice(0, 10).map((it, i) => {
                      const FeedIcon = it.type === 'upload' ? UploadCloud : it.action_type?.startsWith('EXPORT_') ? Download : it.action_type?.startsWith('SEARCH_') ? Search : Zap
                      return (
                        <div key={i} style={{ display: 'flex', gap: 10, alignItems: 'center', padding: '8px 10px', background: 'var(--well)', borderRadius: 10, border: '1px solid var(--line)' }}>
                          <div style={{ width: 28, height: 28, borderRadius: 8, background: 'var(--glass)', border: '1px solid var(--line)', display: 'flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0, color: 'var(--brand)' }}>
                            <FeedIcon size={14} />
                          </div>
                          <div style={{ flex: 1, minWidth: 0 }}>
                            <div style={{ fontSize: 12, fontWeight: 650, color: 'var(--text)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                              {it.type === 'upload'
                                ? `Import: ${it.filename || it.job_id}`
                                : `${it.action_type || 'ACTION'}`}
                            </div>
                            <div style={{ fontSize: 10.5, color: 'var(--faint)', marginTop: 2, fontFamily: 'var(--mono)' }}>
                              {String(it.ts || '').replace('T', ' ').slice(0, 19)} · {it.status || ''}
                            </div>
                          </div>
                        </div>
                      )
                    })}
                    {!(activityFeed?.items?.length) && <div style={{ color: 'var(--faint)', fontSize: 12 }}>No Data Available</div>}
                  </div>
                </Section>
              </div>
            </div>
          </div>
        )}

        {/* ── DATA HEALTH TAB ── */}
        {activeTab === 'ops' && (
          <div style={{ animation: 'fadeUp 0.25s ease' }}>
            {dataOps && (
              <>
                <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(200px, 1fr))', gap: 14, marginBottom: 20 }}>
                  <StatCard icon={Copy} label="Duplicate Groups" value={fmt(dataOps.counts?.duplicate_email_groups)} sub={`${fmt(dataOps.counts?.duplicate_email_rows)} rows involved`} color="var(--bad)" glow={(dataOps.counts?.duplicate_email_groups || 0) > 0} />
                  <StatCard icon={MailX} label="Missing Emails" value={fmt(dataOps.counts?.missing_emails)} color="var(--warning)" glow={(dataOps.counts?.missing_emails || 0) > 0} />
                  <StatCard icon={PhoneOff} label="Missing Phones" value={fmt(dataOps.counts?.missing_phones)} color="var(--sand)" glow={(dataOps.counts?.missing_phones || 0) > 0} />
                  <StatCard icon={MapPinOff} label="Missing Locations" value={fmt(dataOps.counts?.missing_locations)} color="var(--sky)" glow={(dataOps.counts?.missing_locations || 0) > 0} />
                  <StatCard icon={Building2} label="Unknown Companies" value={fmt(dataOps.counts?.unknown_companies)} color="var(--violet)" glow={(dataOps.counts?.unknown_companies || 0) > 0} />
                  <StatCard icon={HelpCircle} label="Unmapped States" value={fmt(dataOps.counts?.unmapped_states)} color="var(--muted)" glow={(dataOps.counts?.unmapped_states || 0) > 0} />
                </div>

                
            <Section title="Feature Verification Center" icon={CheckSquare} action={<Badge color="var(--brand)">Live Tracking</Badge>}>
              {(!Array.isArray(features) || features.length === 0) ? (
                <div style={{ color: 'var(--faint)', fontSize: 12 }}>No features found. DB might be empty.</div>
              ) : (
                <div style={{ overflowX: 'auto' }}>
                <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 12 }}>
                  <thead>
                    <tr style={{ background: 'var(--well)' }}>
                      <th style={{ padding: '10px 12px', textAlign: 'left', color: 'var(--faint)', fontSize: 10.5, borderBottom: '1px solid var(--line)' }}>Feature Name</th>
                      <th style={{ padding: '10px 12px', textAlign: 'left', color: 'var(--faint)', fontSize: 10.5, borderBottom: '1px solid var(--line)' }}>Status</th>
                      <th style={{ padding: '10px 12px', textAlign: 'left', color: 'var(--faint)', fontSize: 10.5, borderBottom: '1px solid var(--line)' }}>Last Tested</th>
                      <th style={{ padding: '10px 12px', textAlign: 'left', color: 'var(--faint)', fontSize: 10.5, borderBottom: '1px solid var(--line)' }}>Actions</th>
                    </tr>
                  </thead>
                  <tbody>
                    {(Array.isArray(features) ? features : []).map(f => (
                      <tr key={f.id} style={{ borderBottom: '1px solid var(--line)' }}>
                        <td style={{ padding: '10px 12px', color: 'var(--text)', fontWeight: 550 }}>{f.name}</td>
                        <td style={{ padding: '10px 12px' }}>
                          <Badge color={f.status.includes('Verified') ? 'var(--brand)' : f.status.includes('Failed') ? 'var(--bad)' : 'var(--warning)'}>
                            {f.status.toUpperCase()}
                          </Badge>
                        </td>
                        <td style={{ padding: '10px 12px', color: 'var(--faint)' }}>{f.last_tested ? new Date(f.last_tested).toLocaleDateString() : 'Never'}</td>
                        <td style={{ padding: '10px 12px' }}>
                          <div style={{ display: 'flex', gap: 6 }}>
                            <button type="button" onClick={() => verifyFeature(f.id, 'Verified')} className="sylva-btn sylva-btn--sm sylva-btn--glass" style={{ color: 'var(--brand)', borderColor: 'var(--brand-border)' }}>Verify</button>
                            <button type="button" onClick={() => verifyFeature(f.id, 'Failed Verification')} className="sylva-btn sylva-btn--sm sylva-btn--danger">Fail</button>
                            <button type="button" onClick={() => verifyFeature(f.id, 'Pending Verification')} className="sylva-btn sylva-btn--sm sylva-btn--glass">Retest</button>
                          </div>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
                </div>
              )}
            </Section>
                
                <WorkerDashboard />

                <Section title="Data Operations" icon={Wrench} action={
                  <div style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
                    <Badge color="var(--brand)">DB-driven</Badge>
                    <Badge color="var(--muted)">No fake values</Badge>
                  </div>
                }>
                  <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(280px, 1fr))', gap: 18 }}>
                    <div>
                      <div style={{ fontSize: 11, color: 'var(--faint)', textTransform: 'uppercase', letterSpacing: '0.08em', marginBottom: 10 }}>Quick Actions</div>
                      <div style={{ display: 'grid', gap: 10 }}>
                        {[
                          { label: 'Export Problem Records', icon: Download, disabled: false, onClick: exportProblems },
                          { label: 'Run Cleanup', icon: Trash2, disabled: false, onClick: runCleanup },
                          { label: 'Consolidate Duplicates', icon: CopyCheck, disabled: false, onClick: runParquetDedupMerge },
                          { label: 'Parquet Forensic Snapshot', icon: Database, disabled: false, onClick: createParquetSnapshot },
                          { label: 'Run Duplicate Scan', icon: ScanSearch, onClick: loadDupes, disabled: false },
                          { label: 'Refresh Analytics', icon: RefreshCw, onClick: clearCache, disabled: false },
                        ].map((b) => {
                          const ActionIcon = b.icon
                          return (
                            <button
                              key={b.label}
                              type="button"
                              onClick={b.onClick}
                              disabled={b.disabled}
                              title={b.disabled ? 'Coming soon' : b.label}
                              className="sylva-btn sylva-btn--glass"
                              style={{ justifyContent: 'space-between', opacity: b.disabled ? 0.65 : 1 }}
                            >
                              <span style={{ display: 'inline-flex', alignItems: 'center', gap: 8 }}><ActionIcon size={15} /> {b.label}</span>
                              {b.disabled ? <Lock size={14} /> : <ArrowRight size={14} />}
                            </button>
                          )
                        })}
                      </div>
                    </div>

                    <div>
                      <div style={{ fontSize: 11, color: 'var(--faint)', textTransform: 'uppercase', letterSpacing: '0.08em', marginBottom: 10 }}>State Coverage Center</div>
                      <div style={{ display: 'flex', flexDirection: 'column', gap: 8, maxHeight: 260, overflowY: 'auto' }}>
                        {(stateCoverage?.states || []).slice(0, 12).map((r, i) => (
                          <div key={i} style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', padding: '8px 12px', background: 'var(--well)', border: '1px solid var(--line)', borderRadius: 10 }}>
                            <span style={{ color: 'var(--muted)', fontFamily: 'var(--mono)' }}>{r.state}</span>
                            <span style={{ color: 'var(--text)', fontWeight: 700, fontFamily: 'var(--mono)' }}>{fmt(r.recruiters)} rec</span>
                          </div>
                        ))}
                        {!(stateCoverage?.states?.length) && <div style={{ color: 'var(--faint)', fontSize: 12 }}>No Data Available</div>}
                      </div>
                    </div>
                  </div>
                </Section>

                <Section title="Live Recruiter Control Center" icon={Table} action={<Badge color="var(--muted)">Select · Edit · Delete</Badge>}>
                  {liveRecruiterJobId && (
                    <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 12, flexWrap: 'wrap', marginBottom: 12, padding: '10px 12px', borderRadius: 10, background: 'var(--brand-bg)', border: '1px solid var(--brand-border)' }}>
                      <div style={{ fontSize: 12.5, color: 'var(--muted)' }}>
                        Viewing batch <strong style={{ color: 'var(--text)' }}>{liveRecruiterJobId}</strong>
                      </div>
                      <button type="button" onClick={clearRecruiterBatchFilter} className="sylva-btn sylva-btn--sm sylva-btn--glass">
                        Clear Batch Filter
                      </button>
                    </div>
                  )}
                  <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap', marginBottom: 14 }}>
                    <div style={{ position: 'relative', flex: '1 1 260px' }}>
                      <Search size={14} style={{ position: 'absolute', left: 12, top: '50%', transform: 'translateY(-50%)', color: 'var(--faint)', pointerEvents: 'none' }} />
                      <input
                        value={liveRecruiterQuery}
                        onChange={(e) => { setLiveRecruiterQuery(e.target.value); setLiveRecruiterPage(1) }}
                        placeholder="Search name, email, company..."
                        className="sylva-input"
                        style={{ width: '100%', paddingLeft: 36 }}
                      />
                    </div>
                    <input
                      value={liveRecruiterState}
                      onChange={(e) => { setLiveRecruiterState(e.target.value.toUpperCase()); setLiveRecruiterPage(1) }}
                      placeholder="State"
                      className="sylva-input"
                      style={{ width: 110 }}
                    />
                    <input
                      value={liveRecruiterCompany}
                      onChange={(e) => { setLiveRecruiterCompany(e.target.value); setLiveRecruiterPage(1) }}
                      placeholder="Company"
                      className="sylva-input"
                      style={{ width: 180 }}
                    />
                    <button
                      type="button"
                      onClick={() => {
                        setLiveRecruiterQuery('')
                        setLiveRecruiterState('')
                        setLiveRecruiterCompany('')
                        setLiveRecruiterPage(1)
                      }}
                      className="sylva-btn sylva-btn--glass"
                    >
                      Reset Filters
                    </button>
                  </div>

                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 12, flexWrap: 'wrap', marginBottom: 12 }}>
                    <div style={{ fontSize: 12.5, color: 'var(--faint)' }}>
                      {liveRecruitersLoading ? 'Loading live recruiter records…' : `${fmt(liveRecruiters.total_count)} live recruiter records`}
                      {selectedRecruiters.length > 0 && ` · ${selectedRecruiters.length} selected`}
                    </div>
                    <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                      <button type="button" onClick={() => setSelectedRecruiters([])} disabled={!selectedRecruiters.length} className="sylva-btn sylva-btn--sm sylva-btn--glass">
                        Clear Selected
                      </button>
                      <button type="button" onClick={() => batchUpdateRecruiters({ is_active: true })} disabled={!selectedRecruiters.length} className="sylva-btn sylva-btn--sm sylva-btn--glass" style={{ color: 'var(--brand)' }}>
                        Activate Selected
                      </button>
                      <button type="button" onClick={() => batchUpdateRecruiters({ is_active: false })} disabled={!selectedRecruiters.length} className="sylva-btn sylva-btn--sm sylva-btn--glass">
                        Deactivate Selected
                      </button>
                      <button type="button" onClick={exportSelectedRecruiters} disabled={!selectedRecruiters.length} className="sylva-btn sylva-btn--sm sylva-btn--glass">
                        Export Selected
                      </button>
                      <button type="button" onClick={batchDeleteRecruiters} disabled={!selectedRecruiters.length} className="sylva-btn sylva-btn--sm sylva-btn--danger">
                        Delete Selected
                      </button>
                    </div>
                  </div>

                  <div style={{ overflowX: 'auto', border: '1px solid var(--line)', borderRadius: 12, background: 'var(--well)' }}>
                    <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 12.5 }}>
                      <thead>
                        <tr style={{ background: 'var(--glass)' }}>
                          <th style={{ padding: '10px 12px', textAlign: 'left', color: 'var(--faint)', textTransform: 'uppercase', letterSpacing: '0.06em', fontSize: 10.5 }}>Select</th>
                          <th style={{ padding: '10px 12px', textAlign: 'left', color: 'var(--faint)', textTransform: 'uppercase', letterSpacing: '0.06em', fontSize: 10.5 }}>Name</th>
                          <th style={{ padding: '10px 12px', textAlign: 'left', color: 'var(--faint)', textTransform: 'uppercase', letterSpacing: '0.06em', fontSize: 10.5 }}>Email</th>
                          <th style={{ padding: '10px 12px', textAlign: 'left', color: 'var(--faint)', textTransform: 'uppercase', letterSpacing: '0.06em', fontSize: 10.5 }}>Company</th>
                          <th style={{ padding: '10px 12px', textAlign: 'left', color: 'var(--faint)', textTransform: 'uppercase', letterSpacing: '0.06em', fontSize: 10.5 }}>Location</th>
                          <th style={{ padding: '10px 12px', textAlign: 'left', color: 'var(--faint)', textTransform: 'uppercase', letterSpacing: '0.06em', fontSize: 10.5 }}>Status</th>
                          <th style={{ padding: '10px 12px', textAlign: 'left', color: 'var(--faint)', textTransform: 'uppercase', letterSpacing: '0.06em', fontSize: 10.5 }}>Actions</th>
                        </tr>
                      </thead>
                      <tbody>
                        {!liveRecruitersLoading && (liveRecruiters.results || []).map((r) => (
                          <LiveRecruiterRow
                            key={r.recruiter_id}
                            r={r}
                            isSelected={selectedRecruiters.includes(r.recruiter_id)}
                            toggleSelection={toggleRecruiterSelection}
                            openEdit={openRecruiterEdit}
                            handleDelete={deleteRecruiter}
                          />
                        ))}
                        {liveRecruitersLoading && (
                          <tr>
                            <td colSpan="7" style={{ padding: 20, textAlign: 'center', color: 'var(--muted)' }}>
                              <span style={{ display: 'inline-flex', alignItems: 'center', gap: 8 }}>
                                <Loader2 size={14} className="animate-spin" />
                                Loading live recruiter data…
                              </span>
                            </td>
                          </tr>
                        )}
                        {!liveRecruitersLoading && (!liveRecruiters.results || liveRecruiters.results.length === 0) && (
                          <tr>
                            <td colSpan="7" style={{ padding: 20, textAlign: 'center', color: 'var(--faint)' }}>
                              No live recruiter data found.
                            </td>
                          </tr>
                        )}
                      </tbody>
                    </table>
                  </div>

                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginTop: 12 }}>
                    <div style={{ fontSize: 12, color: 'var(--faint)' }}>
                      Page {liveRecruiters.page || 1} of {liveRecruiters.total_pages || 1}
                    </div>
                    <div style={{ display: 'flex', gap: 8 }}>
                      <button
                        type="button"
                        onClick={() => setLiveRecruiterPage(p => Math.max(1, p - 1))}
                        disabled={(liveRecruiters.page || 1) <= 1}
                        className="sylva-btn sylva-btn--sm sylva-btn--glass"
                      >
                        Prev
                      </button>
                      <button
                        type="button"
                        onClick={() => setLiveRecruiterPage(p => p + 1)}
                        disabled={(liveRecruiters.page || 1) >= (liveRecruiters.total_pages || 1)}
                        className="sylva-btn sylva-btn--sm sylva-btn--glass"
                      >
                        Next
                      </button>
                    </div>
                  </div>
                </Section>

                <Section title="Duplicate Resolution Center" icon={GitMerge} action={<Badge color="var(--muted)">Marked</Badge>}>
                  <div style={{ color: 'var(--muted)', fontSize: 12.5, lineHeight: 1.6 }}>
                    Open the review panel to check flagged records, fix details, and clear them when they are correct.
                  </div>
                  <div style={{ marginTop: 12, display: 'flex', gap: 10, flexWrap: 'wrap' }}>
                    <button
                      type="button"
                      onClick={openReviewPanel}
                      className="sylva-btn sylva-btn--sm sylva-btn--primary"
                    >
                      <ClipboardCheck size={14} /> Open Review Panel
                    </button>
                    <button
                      type="button"
                      onClick={() => loadDupes()}
                      className="sylva-btn sylva-btn--sm sylva-btn--glass"
                    >
                      <RefreshCw size={14} /> Refresh Scan
                    </button>
                  </div>
                </Section>
            {/* Field Audit */}
            {fieldAudit && (
              <Section title="Field Coverage Audit" icon={ClipboardCheck}>
                <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(180px, 1fr))', gap: 12 }}>
                  {Object.entries(fieldAudit.fields || {}).map(([field, info]) => {
                    const filled = fieldAudit.total - info.missing
                    const coverage = 100 - info.pct
                    const color = coverage > 80 ? 'var(--brand)' : coverage > 50 ? 'var(--warning)' : 'var(--bad)'
                    return (
                      <div key={field} style={{ background: 'var(--well)', border: '1px solid var(--line)', borderRadius: 12, padding: 16 }}>
                        <div style={{ fontSize: 10.5, color: 'var(--faint)', textTransform: 'uppercase', letterSpacing: '0.06em', marginBottom: 8 }}>{field.replace('missing_', '')}</div>
                        <div style={{ fontSize: 22, fontWeight: 750, color, marginBottom: 4, fontFamily: 'var(--mono)' }}>{coverage}%</div>
                        <div style={{ height: 4, background: 'var(--line)', borderRadius: 99, overflow: 'hidden', marginBottom: 8 }}>
                          <div style={{ width: `${coverage}%`, height: '100%', background: color, borderRadius: 99, transition: 'width 0.6s' }} />
                        </div>
                        <div style={{ fontSize: 11, color: 'var(--faint)' }}>{fmt(filled)} / {fmt(fieldAudit.total)} filled</div>
                      </div>
                    )
                  })}
                </div>
              </Section>
            )}

            {/* Duplicates */}
            <Section title="Duplicate Email Detection" icon={Copy} action={
              <button type="button" onClick={loadDupes} className="sylva-btn sylva-btn--sm sylva-btn--glass">
                <Search size={13} /> Scan Duplicates
              </button>
            }>
              {!dupes && <span style={{ fontSize: 12.5, color: 'var(--muted)' }}>Click &ldquo;Scan Duplicates&rdquo; to detect emails appearing more than once in the database.</span>}
              {dupes && (
                <>
                  <div style={{ marginBottom: 14, display: 'flex', gap: 14 }}>
                    <div style={{ background: 'var(--well)', border: '1px solid var(--line)', borderRadius: 12, padding: '12px 20px', textAlign: 'center' }}>
                      <div style={{ fontSize: 28, fontWeight: 750, color: dupes.total_duplicate_groups > 0 ? 'var(--bad)' : 'var(--brand)', fontFamily: 'var(--mono)' }}>{dupes.total_duplicate_groups}</div>
                      <div style={{ fontSize: 11, color: 'var(--faint)' }}>duplicate groups</div>
                    </div>
                  </div>
                  <div style={{ display: 'flex', flexDirection: 'column', gap: 8, maxHeight: 400, overflowY: 'auto' }}>
                    {dupes.duplicates.slice(0, 30).map((d, i) => (
                      <div key={i} style={{ background: 'var(--well)', border: '1px solid color-mix(in srgb, var(--bad) 28%, var(--line))', borderRadius: 10, padding: '10px 14px', display: 'flex', alignItems: 'flex-start', gap: 12 }}>
                        <span className="sylva-badge sylva-badge--coral" style={{ whiteSpace: 'nowrap' }}>×{d.count}</span>
                        <div>
                          <div style={{ fontSize: 12, color: 'var(--text)', fontFamily: 'var(--mono)', marginBottom: 4 }}>{d.email}</div>
                          <div style={{ fontSize: 11, color: 'var(--muted)' }}>{d.names.join(' · ')}</div>
                        </div>
                      </div>
                    ))}
                    {dupes.duplicates.length === 0 && <span style={{ fontSize: 12.5, color: 'var(--brand)' }}>No duplicate emails found. Database is clean.</span>}
                  </div>
                </>
              )}
            </Section>

            {/* Orphan Companies */}
            {orphans && (
              <Section title={`Companies with No Recruiters (${fmt(orphans.count)} found)`} icon={Building2}>
                <div style={{ display: 'flex', flexDirection: 'column', gap: 6, maxHeight: 300, overflowY: 'auto' }}>
                  {orphans.companies.slice(0, 30).map((c, i) => (
                    <div key={i} style={{ display: 'flex', justifyContent: 'space-between', padding: '7px 12px', background: 'var(--well)', border: '1px solid var(--line)', borderRadius: 8, fontSize: 12 }}>
                      <span style={{ color: 'var(--text)' }}>{c.company_name}</span>
                      <span style={{ color: 'var(--faint)' }}>{c.location || '—'}</span>
                    </div>
                  ))}
                  {orphans.count === 0 && <span style={{ color: 'var(--brand)', fontSize: 12.5 }}>All companies have linked recruiters.</span>}
                </div>
              </Section>
            )}
              </>
            )}
          </div>
        )}

        {/* Search Logs */}
        {activeTab === 'intel' && (
          <div style={{ animation: 'fadeUp 0.25s ease' }}>
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(260px, 1fr))', gap: 20 }}>
              <Section title="Most Searched States" icon={Map} style={{ marginBottom: 0 }}>
                {(searchIntel?.most_searched_states || []).slice(0, 12).map((r, i) => (
                  <div key={i} style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', padding: '7px 12px', background: 'var(--well)', borderRadius: 10, border: '1px solid var(--line)', marginBottom: 8 }}>
                    <span style={{ color: 'var(--muted)', fontFamily: 'var(--mono)' }}>{r.key}</span>
                    <span style={{ color: 'var(--text)', fontWeight: 700, fontFamily: 'var(--mono)' }}>{fmt(r.count)}</span>
                  </div>
                ))}
                {!(searchIntel?.most_searched_states?.length) && <div style={{ color: 'var(--faint)', fontSize: 12 }}>No Data Available</div>}
              </Section>

              <Section title="Most Searched Companies" icon={Building2} style={{ marginBottom: 0 }}>
                {(searchIntel?.most_searched_companies || []).slice(0, 12).map((r, i) => (
                  <div key={i} style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', padding: '7px 12px', background: 'var(--well)', borderRadius: 10, border: '1px solid var(--line)', marginBottom: 8 }}>
                    <span style={{ color: 'var(--muted)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{r.key}</span>
                    <span style={{ color: 'var(--text)', fontWeight: 700, fontFamily: 'var(--mono)' }}>{fmt(r.count)}</span>
                  </div>
                ))}
                {!(searchIntel?.most_searched_companies?.length) && <div style={{ color: 'var(--faint)', fontSize: 12 }}>No Data Available</div>}
              </Section>

              <Section title="Most Searched Recruiters" icon={Users} style={{ marginBottom: 0 }}>
                {(searchIntel?.most_searched_recruiters || []).slice(0, 12).map((r, i) => (
                  <div key={i} style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', padding: '7px 12px', background: 'var(--well)', borderRadius: 10, border: '1px solid var(--line)', marginBottom: 8 }}>
                    <span style={{ color: 'var(--muted)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{r.key}</span>
                    <span style={{ color: 'var(--brand)', fontWeight: 700, fontFamily: 'var(--mono)' }}>{fmt(r.count)}</span>
                  </div>
                ))}
                {!(searchIntel?.most_searched_recruiters?.length) && <div style={{ color: 'var(--faint)', fontSize: 12 }}>No Data Available</div>}
              </Section>
            </div>
          </div>
        )}

        {/* Export Analytics */}
        {activeTab === 'exports' && (
          <div style={{ animation: 'fadeUp 0.25s ease' }}>
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(220px, 1fr))', gap: 14, marginBottom: 20 }}>
              <StatCard icon={Download} label="Exports (Last 24h)" value={exportIntel?.exports != null ? fmt(exportIntel.exports) : 'No Data Available'} color="var(--brand)" glow />
              <StatCard icon={Building2} label="Top Exported Company" value={exportIntel?.most_exported_companies?.[0]?.key || 'No Data Available'} sub={exportIntel?.most_exported_companies?.[0] ? `${fmt(exportIntel.most_exported_companies[0].count)} exports` : null} color="var(--sky)" />
              <StatCard icon={Map} label="Top Exported State" value={exportIntel?.most_exported_states?.[0]?.key || 'No Data Available'} sub={exportIntel?.most_exported_states?.[0] ? `${fmt(exportIntel.most_exported_states[0].count)} exports` : null} color="var(--violet)" />
            </div>
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 300px), 1fr))', gap: 20 }}>
              <Section title="Most Exported States" icon={Map} style={{ marginBottom: 0 }}>
                {(exportIntel?.most_exported_states || []).slice(0, 15).map((r, i) => (
                  <div key={i} style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', padding: '7px 12px', background: 'var(--well)', borderRadius: 10, border: '1px solid var(--line)', marginBottom: 8 }}>
                    <span style={{ color: 'var(--muted)', fontFamily: 'var(--mono)' }}>{r.key}</span>
                    <span style={{ color: 'var(--brand)', fontWeight: 700, fontFamily: 'var(--mono)' }}>{fmt(r.count)}</span>
                  </div>
                ))}
                {!(exportIntel?.most_exported_states?.length) && <div style={{ color: 'var(--faint)', fontSize: 12 }}>No Data Available</div>}
              </Section>
              <Section title="Most Exported Companies" icon={Building2} style={{ marginBottom: 0 }}>
                {(exportIntel?.most_exported_companies || []).slice(0, 15).map((r, i) => (
                  <div key={i} style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', padding: '7px 12px', background: 'var(--well)', borderRadius: 10, border: '1px solid var(--line)', marginBottom: 8 }}>
                    <span style={{ color: 'var(--muted)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{r.key}</span>
                    <span style={{ color: 'var(--text)', fontWeight: 700, fontFamily: 'var(--mono)' }}>{fmt(r.count)}</span>
                  </div>
                ))}
                {!(exportIntel?.most_exported_companies?.length) && <div style={{ color: 'var(--faint)', fontSize: 12 }}>No Data Available</div>}
              </Section>
            </div>
          </div>
        )}

        {activeTab === 'sql' && (
          <div style={{ animation: 'fadeUp 0.25s ease' }}>
            <SqlConsole />
          </div>
        )}

        {/* ── SYSTEM TAB ── */}
        {activeTab === 'system' && sysInfo && (
          <div style={{ animation: 'fadeUp 0.25s ease' }}>
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(200px, 1fr))', gap: 14, marginBottom: 24 }}>
              <StatCard icon={Database} label="Database Size" value={sysInfo.database_size} color="var(--brand)" glow />
              <StatCard icon={Clock} label="PG Uptime" value={sysInfo.uptime} color="var(--sky)" />
              <StatCard icon={Users} label="Connections" value={sysInfo.active_connections} color="var(--violet)" />
              <StatCard icon={AlertTriangle} label="Slow Queries" value={sysInfo.slow_queries} color={sysInfo.slow_queries > 0 ? 'var(--bad)' : 'var(--brand)'} glow={sysInfo.slow_queries > 0} />
            </div>

            <Section title="PostgreSQL Version" icon={Server}>
              <pre style={{ fontFamily: 'var(--mono)', fontSize: 12, color: 'var(--muted)', whiteSpace: 'pre-wrap', margin: 0 }}>{sysInfo.postgres_version}</pre>
            </Section>

            <Section title="Table Storage Sizes" icon={Table}>
              <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                {(Array.isArray(tableSizes) ? tableSizes : []).map((t, i) => (
                  <div key={i} style={{ display: 'flex', alignItems: 'center', gap: 12, padding: '8px 14px', background: 'var(--well)', borderRadius: 10 }}>
                    <span style={{ fontSize: 12, color: 'var(--text)', minWidth: 160, fontFamily: 'var(--mono)' }}>{t.table_name}</span>
                    <span style={{ fontSize: 12, color: 'var(--muted)', minWidth: 80 }}>{t.total_size}</span>
                    <span style={{ fontSize: 11.5, color: 'var(--faint)' }}>{fmt(t.live_rows)} rows</span>
                    <div style={{ flex: 1, height: 4, background: 'var(--line)', borderRadius: 99, overflow: 'hidden' }}>
                      <div style={{ width: `${Math.round(t.size_bytes / ((Array.isArray(tableSizes) && tableSizes[0]?.size_bytes) || 1) * 100)}%`, height: '100%', background: 'var(--brand)', borderRadius: 99 }} />
                    </div>
                  </div>
                ))}
                {(!Array.isArray(tableSizes) || tableSizes.length === 0) && (
                  <span style={{ color: 'var(--faint)', fontSize: 12 }}>No table storage data available.</span>
                )}
              </div>
            </Section>
          </div>
        )}

        {/* ── VISITOR LOG BOOK TAB ── */}
        {activeTab === 'logbook' && (
          <div style={{ animation: 'fadeUp 0.25s ease' }}>
            <div style={{ display: 'flex', gap: 10, alignItems: 'center', marginBottom: 16, flexWrap: 'wrap' }}>
              {[1, 7, 14, 30].map(d => (
                <button
                  key={d}
                  type="button"
                  onClick={() => { setLogDays(d); loadVisitorLogs(d) }}
                  className={`sylva-btn sylva-btn--sm ${logDays === d ? 'sylva-btn--primary' : 'sylva-btn--glass'}`}
                >
                  Last {d} day{d > 1 ? 's' : ''}
                </button>
              ))}
              <button
                type="button"
                onClick={() => loadVisitorLogs(logDays)}
                className="sylva-btn sylva-btn--sm sylva-btn--glass"
                style={{ marginLeft: 'auto' }}
              >
                {loadingLogs
                  ? <><Loader2 size={14} className="animate-spin" /> Loading…</>
                  : <><RefreshCw size={14} /> Refresh</>}
              </button>
            </div>

            {logsError && (
              <div style={{ background: 'color-mix(in srgb, var(--bad) 10%, transparent)', border: '1px solid color-mix(in srgb, var(--bad) 28%, transparent)', borderRadius: 10, padding: '12px 16px', marginBottom: 16, color: 'var(--bad)', fontSize: 12.5, display: 'flex', alignItems: 'center', gap: 8 }}>
                <AlertCircle size={15} />
                Could not load visitor log: {logsError}
              </div>
            )}

            {loadingLogs && !visitorSummary && (
              <div className="sylva-card" style={{ padding: 32, textAlign: 'center', color: 'var(--muted)', fontSize: 13 }}>
                <Loader2 size={26} className="animate-spin" style={{ margin: '0 auto 10px', color: 'var(--brand)' }} />
                Loading visitor log book…
              </div>
            )}

            {visitorSummary && (
              <>
                <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(160px, 1fr))', gap: 12, marginBottom: 20 }}>
                  <StatCard icon={Users} label="Unique Sessions" value={fmt(visitorLogs?.total ?? 0)} color="var(--brand)" />
                  <StatCard icon={Eye} label="Page Views"
                    value={fmt(visitorLogs?.total_visits ?? visitorSummary.daily.reduce((s, d) => s + Number(d.page_views), 0))} color="var(--sky)" />
                  <StatCard icon={Mail} label="Unique Users"
                    value={fmt(visitorSummary.top_users?.length ?? 0)} color="var(--violet)" />
                  <StatCard icon={BarChart3} label="Top Page"
                    value={visitorSummary.top_pages?.[0]?.page || '—'} color="var(--text)" />
                </div>

                <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 300px), 1fr))', gap: 20, marginBottom: 20 }}>
                  <Section title="Daily Activity" icon={Calendar} style={{ marginBottom: 0 }}>
                    <div style={{ height: 280, overflowY: 'auto', display: 'flex', flexDirection: 'column', gap: 6 }}>
                      {(visitorSummary.daily?.length ? [...visitorSummary.daily].reverse() : []).map((d, i) => {
                        const max = Math.max(...(visitorSummary.daily || []).map(x => Number(x.page_views)), 1)
                        const w = Math.round(Number(d.page_views) / max * 100)
                        return (
                          <div key={i} style={{ display: 'flex', alignItems: 'center', gap: 10, flexShrink: 0 }}>
                            <span style={{ fontSize: 11, color: 'var(--faint)', minWidth: 80, fontFamily: 'var(--mono)' }}>{String(d.day).slice(0, 10)}</span>
                            <div style={{ flex: 1, height: 6, background: 'var(--well)', borderRadius: 99, overflow: 'hidden' }}>
                              <div style={{ width: `${w}%`, height: '100%', background: 'var(--brand)', borderRadius: 99 }} />
                            </div>
                            <span style={{ fontSize: 11, fontWeight: 650, color: 'var(--text)', minWidth: 30, textAlign: 'right', fontFamily: 'var(--mono)' }}>{d.page_views}</span>
                          </div>
                        )
                      })}
                      {!(visitorSummary.daily?.length) && (
                        <div style={{ color: 'var(--faint)', fontSize: 12, textAlign: 'center', paddingTop: 40 }}>No daily data yet</div>
                      )}
                    </div>
                  </Section>

                  <Section title="Top Pages" icon={Map} style={{ marginBottom: 0 }}>
                    <div style={{ height: 280, overflowY: 'auto', display: 'flex', flexDirection: 'column', gap: 6 }}>
                      {(visitorSummary.top_pages || []).map((p, i) => {
                        const max = visitorSummary.top_pages[0]?.views || 1
                        return (
                          <div key={i} style={{ display: 'flex', alignItems: 'center', gap: 10, flexShrink: 0 }}>
                            <span style={{ fontSize: 11, color: 'var(--faint)', minWidth: 16, textAlign: 'right' }}>{i + 1}</span>
                            <span style={{ fontSize: 12, color: 'var(--muted)', minWidth: 90, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{p.page}</span>
                            <div style={{ flex: 1, height: 5, background: 'var(--well)', borderRadius: 99, overflow: 'hidden' }}>
                              <div style={{ width: `${Math.round(p.views / max * 100)}%`, height: '100%', background: 'var(--sky)', borderRadius: 99 }} />
                            </div>
                            <span style={{ fontSize: 11, fontWeight: 650, color: 'var(--text)', minWidth: 28, textAlign: 'right', fontFamily: 'var(--mono)' }}>{p.views}</span>
                          </div>
                        )
                      })}
                      {!(visitorSummary.top_pages?.length) && (
                        <div style={{ color: 'var(--faint)', fontSize: 12, textAlign: 'center', paddingTop: 40 }}>No page data yet</div>
                      )}
                    </div>
                  </Section>
                </div>
              </>
            )}

            {visitorLogs && (
              <Section title={`Session Log (${visitorLogs.total} sessions)`} icon={List} style={{ marginBottom: 0 }}>
                <div style={{ maxHeight: 550, overflowY: 'auto', display: 'flex', flexDirection: 'column', gap: 8 }}>
                  {visitorLogs.sessions.length > 0
                    ? visitorLogs.sessions.map((s, i) => (
                      <SessionRow
                        key={s.session_id || i}
                        session={s}
                        index={i}
                        isOpen={expandedSession === s.session_id}
                        onToggle={() => setExpandedSession(expandedSession === s.session_id ? null : s.session_id)}
                      />
                    ))
                    : (
                      <div style={{ color: 'var(--muted)', fontSize: 12.5, textAlign: 'center', padding: '48px 16px', lineHeight: 1.6 }}>
                        <Users size={30} style={{ color: 'var(--faint)', margin: '0 auto 12px' }} />
                        No sessions in the last {logDays} day{logDays > 1 ? 's' : ''}.
                        {visitorLogs.total_visits > 0
                          ? <> ({visitorLogs.total_visits} raw visits found — try a longer range.)</>
                          : <> Browse the app (Dashboard, Recruiters, etc.) while logged in, then click <strong style={{ color: 'var(--text)' }}>Refresh</strong>.</>}
                      </div>
                    )}
                </div>
              </Section>
            )}
          </div>
        )}

        {/* ── ACTIVITY LOG TAB ── */}
        {activeTab === 'logs' && (
          <div style={{ animation: 'fadeUp 0.25s ease' }}>
            <Section title="Activity Log" icon={Terminal}>
              <div ref={logRef} style={{
                background: 'var(--well)', border: '1px solid var(--line)', borderRadius: 12, padding: 16, height: 420, overflowY: 'auto',
                fontFamily: 'var(--mono)', fontSize: 12.5, lineHeight: 1.9,
              }}>
                {logLines.length === 0 && <span style={{ color: 'var(--faint)' }}>— No activity yet —</span>}
                {logLines.map((l, i) => (
                  <div key={i} style={{ color: l.type === 'error' ? 'var(--bad)' : l.type === 'warn' ? 'var(--warning)' : l.type === 'ok' ? 'var(--brand)' : 'var(--muted)' }}>
                    <span style={{ color: 'var(--faint)', userSelect: 'none' }}>[{l.ts}] </span>{l.msg}
                  </div>
                ))}
                <span style={{ color: 'var(--brand)', animation: 'blink 1.2s step-end infinite' }}>▌</span>
              </div>
            </Section>
          </div>
        )}

        {reviewPanelOpen && (
          <div
            onClick={() => setReviewPanelOpen(false)}
            style={{
              position: 'fixed',
              inset: 0,
              background: 'var(--scrim)',
              backdropFilter: 'blur(6px)',
              zIndex: 1990,
              display: 'grid',
              placeItems: 'center',
              padding: 20,
            }}
          >
            <div
              className="sylva-card"
              onClick={(e) => e.stopPropagation()}
              style={{
                width: '100%',
                maxWidth: 1020,
                maxHeight: '90vh',
                background: 'var(--float)',
                border: '1px solid var(--line)',
                overflow: 'hidden',
                padding: 0,
                display: 'flex',
                flexDirection: 'column',
              }}
            >
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', padding: '18px 22px', borderBottom: '1px solid var(--line)' }}>
                <div>
                  <div style={{ fontSize: 15, fontWeight: 750, color: 'var(--text)' }}>Review Panel</div>
                  <div style={{ fontSize: 12, color: 'var(--muted)' }}>
                    Simple place to check flagged records, fix them, and mark them clean
                  </div>
                </div>
                <button type="button" onClick={() => setReviewPanelOpen(false)} className="sylva-circle-btn" aria-label="Close">
                  <X size={16} />
                </button>
              </div>

              <div style={{ padding: 18, borderBottom: '1px solid var(--line)', display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(150px, 1fr))', gap: 12 }}>
                <div style={{ background: 'var(--well)', border: '1px solid var(--line)', borderRadius: 12, padding: 14 }}>
                  <div style={{ fontSize: 11, color: 'var(--faint)', textTransform: 'uppercase' }}>Flagged records</div>
                  <div style={{ fontSize: 24, fontWeight: 750, color: 'var(--text)', marginTop: 4 }}>{fmt(reviewQueue.total_count || 0)}</div>
                </div>
                <div style={{ background: 'var(--well)', border: '1px solid var(--line)', borderRadius: 12, padding: 14 }}>
                  <div style={{ fontSize: 11, color: 'var(--faint)', textTransform: 'uppercase' }}>Page</div>
                  <div style={{ fontSize: 24, fontWeight: 750, color: 'var(--text)', marginTop: 4 }}>{reviewQueue.page || 1}</div>
                </div>
                <div style={{ background: 'var(--well)', border: '1px solid var(--line)', borderRadius: 12, padding: 14 }}>
                  <div style={{ fontSize: 11, color: 'var(--faint)', textTransform: 'uppercase' }}>Shown now</div>
                  <div style={{ fontSize: 24, fontWeight: 750, color: 'var(--text)', marginTop: 4 }}>{(reviewQueue.results || []).length}</div>
                </div>
                <div style={{ background: 'var(--well)', border: '1px solid var(--line)', borderRadius: 12, padding: 14 }}>
                  <div style={{ fontSize: 11, color: 'var(--faint)', textTransform: 'uppercase' }}>Status</div>
                  <div style={{ fontSize: 16, fontWeight: 750, color: reviewQueueError ? 'var(--bad)' : (reviewQueueLoading ? 'var(--warning)' : 'var(--brand)'), marginTop: 8 }}>{reviewQueueError ? 'Unavailable' : (reviewQueueLoading ? 'Loading' : 'Ready')}</div>
                </div>
              </div>

              <div style={{ padding: 18, overflowY: 'auto', flex: 1 }}>
                {reviewQueueError && (
                  <div style={{
                    marginBottom: 14,
                    padding: '12px 14px',
                    borderRadius: 10,
                    border: '1px solid color-mix(in srgb, var(--bad) 30%, transparent)',
                    background: 'color-mix(in srgb, var(--bad) 12%, transparent)',
                    color: 'var(--bad)',
                    fontSize: 13,
                    lineHeight: 1.5,
                  }}>
                    <div style={{ fontWeight: 750, marginBottom: 4 }}>Review queue unavailable</div>
                    <div>{reviewQueueError}</div>
                  </div>
                )}
                {reviewQueueLoading && (
                  <div style={{ color: 'var(--muted)', fontSize: 13, padding: '18px 4px' }}>Loading review records…</div>
                )}
                {!reviewQueueLoading && !reviewQueueError && (reviewQueue.results || []).length === 0 && (
                  <div style={{ color: 'var(--faint)', fontSize: 13, padding: '18px 4px' }}>No flagged records were found.</div>
                )}
                <div style={{ display: 'grid', gap: 12 }}>
                  {(reviewQueue.results || []).map((r) => (
                    <ReviewQueueRow
                      key={r.recruiter_id}
                      r={r}
                      openReview={openReviewRecruiter}
                      markReviewed={markRecruiterReviewed}
                    />
                  ))}
                </div>
              </div>

              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', padding: '14px 18px', borderTop: '1px solid var(--line)' }}>
                <div style={{ fontSize: 12, color: 'var(--faint)' }}>
                  Page {reviewQueue.page || 1} of {reviewQueue.total_pages || 1}
                </div>
                <div style={{ display: 'flex', gap: 8 }}>
                  <button
                    type="button"
                    onClick={() => setReviewQueuePage(p => Math.max(1, p - 1))}
                    disabled={(reviewQueue.page || 1) <= 1}
                    className="sylva-btn sylva-btn--sm sylva-btn--glass"
                  >
                    Prev
                  </button>
                  <button
                    type="button"
                    onClick={() => setReviewQueuePage(p => p + 1)}
                    disabled={(reviewQueue.page || 1) >= (reviewQueue.total_pages || 1)}
                    className="sylva-btn sylva-btn--sm sylva-btn--glass"
                  >
                    Next
                  </button>
                </div>
              </div>
            </div>
          </div>
        )}

        {editRecruiter && (
          <div
            onClick={closeRecruiterEditor}
            style={{
              position: 'fixed',
              inset: 0,
              background: 'var(--scrim)',
              backdropFilter: 'blur(6px)',
              zIndex: 2000,
              display: 'grid',
              placeItems: 'center',
              padding: 20,
            }}
          >
            <div
              className="sylva-card"
              onClick={(e) => e.stopPropagation()}
              style={{
                width: '100%',
                maxWidth: 720,
                background: 'var(--float)',
                border: '1px solid var(--line)',
                overflow: 'hidden',
                padding: 0,
              }}
            >
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', padding: '18px 22px', borderBottom: '1px solid var(--line)' }}>
                <div>
                  <div style={{ fontSize: 15, fontWeight: 750, color: 'var(--text)' }}>Edit Recruiter</div>
                  <div style={{ fontSize: 12, color: 'var(--muted)' }}>{editRecruiter.recruiter_name || 'Selected recruiter'}</div>
                </div>
                <button type="button" onClick={closeRecruiterEditor} className="sylva-circle-btn" aria-label="Close">
                  <X size={16} />
                </button>
              </div>
              <div style={{ padding: 22, display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))', gap: 14 }}>
                {[
                  ['recruiter_name', 'Name *'],
                  ['email', 'Email *'],
                  ['phone', 'Phone'],
                  ['company_id', 'Company ID'],
                  ['location', 'Location'],
                  ['linkedin', 'LinkedIn'],
                  ['specialization', 'Specialization'],
                  ['email2', 'Email 2'],
                  ['phone2', 'Phone 2'],
                  ['email3', 'Email 3'],
                  ['phone3', 'Phone 3'],
                  ['email4', 'Email 4'],
                  ['phone4', 'Phone 4'],
                ].map(([key, label]) => (
                  <div key={key} style={{ gridColumn: key === 'location' || key === 'linkedin' || key === 'specialization' || key === 'notes' ? '1 / -1' : 'auto' }}>
                    <label style={{ display: 'block', fontSize: 11, color: 'var(--faint)', marginBottom: 6, textTransform: 'uppercase', letterSpacing: '0.06em' }}>{label}</label>
                    <input
                      value={editRecruiterForm[key] ?? ''}
                      onChange={(e) => setEditRecruiterForm(prev => ({ ...prev, [key]: e.target.value }))}
                      className="sylva-input"
                      style={{ width: '100%' }}
                    />
                  </div>
                ))}
                <div style={{ gridColumn: '1 / -1' }}>
                  <label style={{ display: 'block', fontSize: 11, color: 'var(--faint)', marginBottom: 6, textTransform: 'uppercase', letterSpacing: '0.06em' }}>Notes</label>
                  <textarea
                    value={editRecruiterForm.notes}
                    onChange={(e) => setEditRecruiterForm(prev => ({ ...prev, notes: e.target.value }))}
                    className="sylva-input"
                    style={{ width: '100%', minHeight: 88, padding: 12, resize: 'vertical' }}
                  />
                </div>
                <div style={{ gridColumn: '1 / -1', display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 12, flexWrap: 'wrap' }}>
                  <label style={{ display: 'flex', alignItems: 'center', gap: 8, color: 'var(--muted)', fontSize: 13 }}>
                    <input
                      type="checkbox"
                      checked={editRecruiterForm.is_active}
                      onChange={(e) => setEditRecruiterForm(prev => ({ ...prev, is_active: e.target.checked }))}
                    />
                    Active
                  </label>
                  <div style={{ display: 'flex', gap: 10 }}>
                    <button type="button" onClick={closeRecruiterEditor} className="sylva-btn sylva-btn--glass">Cancel</button>
                    <button type="button" onClick={saveRecruiter} disabled={savingRecruiter} className="sylva-btn sylva-btn--primary">
                      {savingRecruiter ? 'Saving...' : 'Save Changes'}
                    </button>
                  </div>
                </div>
              </div>
            </div>
          </div>
        )}
      </div>
    </div>
  )
}

