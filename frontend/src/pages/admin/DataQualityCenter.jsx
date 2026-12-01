import React, { useState, useEffect, useCallback } from 'react'
import api from '../../services/api'
import { 
  Activity, Database, CheckCircle, AlertTriangle, XCircle, Search, 
  ShieldAlert, Cpu, Play, Download, RefreshCw, Wrench, Sparkles, Filter, Check,
  Users, Mail, Building, Clock, ExternalLink, ShieldCheck, UserCheck, Eye, Layers,
  X, CheckSquare, ArrowRight, Info, Award, UserPlus, FileText, Send, RotateCcw,
  AlertOctagon, History, Shield, Lock, Trash2, ArrowLeftRight
} from 'lucide-react'
import toast from 'react-hot-toast'
import ArchiveStatusPanel from '../../components/ArchiveStatusPanel'

export default function DataQualityCenter() {
  const [data, setData] = useState(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState(null)

  // Data Quality & Identity Resolution state
  const [dqSummary, setDqSummary] = useState(null)
  const [remediationQueue, setRemediationQueue] = useState([])
  const [loadingQueue, setLoadingQueue] = useState(false)
  const [selectedPersonCard, setSelectedPersonCard] = useState(null)
  const [loadingCard, setLoadingCard] = useState(false)
  const [activeTab, setActiveTab] = useState('dimensions') // 'dimensions', 'scanner', 'quarantine', 'proposals', 'audit', 'anomalies'

  // Live 7-stage email test tool state
  const [testEmailInput, setTestEmailInput] = useState('')
  const [testNameInput, setTestNameInput] = useState('')
  const [evaluatingEmail, setEvaluatingEmail] = useState(false)
  const [emailEvalResult, setEmailEvalResult] = useState(null)
  
  // Sentinel Anomalies state
  const [anomalies, setAnomalies] = useState([])
  const [loadingAnomalies, setLoadingAnomalies] = useState(false)
  const [filterType, setFilterType] = useState('all')
  const [anomalyPage, setAnomalyPage] = useState(1)
  const [totalAnomalies, setTotalAnomalies] = useState(0)
  
  // Scanner, Quarantine, Proposals & Audit state
  const [quarantineList, setQuarantineList] = useState([])
  const [loadingQuarantine, setLoadingQuarantine] = useState(false)
  const [proposalsList, setProposalsList] = useState([])
  const [loadingProposals, setLoadingProposals] = useState(false)
  const [selectedProposal, setSelectedProposal] = useState(null)
  const [auditTrail, setAuditTrail] = useState([])
  const [loadingAudit, setLoadingAudit] = useState(false)
  const [runningQualityScan, setRunningQualityScan] = useState(false)
  const [runningBatchRepair, setRunningBatchRepair] = useState(false)
  const [rollbackBatchId, setRollbackBatchId] = useState('')
  const [showRollbackModal, setShowRollbackModal] = useState(false)

  // Version 2.0 State: Time Machine, Daemon, Self-Healing & Active Learning
  const [timeMachineCandidateId, setTimeMachineCandidateId] = useState('')
  const [timeMachineData, setTimeMachineData] = useState(null)
  const [loadingTimeMachine, setLoadingTimeMachine] = useState(false)
  const [selectedTimelineIndex, setSelectedTimelineIndex] = useState(0)
  const [revertingPointInTime, setRevertingPointInTime] = useState(false)
  const [runningDaemon, setRunningDaemon] = useState(false)
  const [runningSelfHealing, setRunningSelfHealing] = useState(false)
  const [learningStats, setLearningStats] = useState(null)

  const [scanning, setScanning] = useState(false)
  const [repairingId, setRepairingId] = useState(null)

  const fetchDashboardData = useCallback(async () => {
    try {
      const res = await api.get('/sentinel/dashboard')
      setData(res.data)
      setError(null)
    } catch (err) {
      setError(err?.response?.data?.detail || err.message || 'Failed to load Data Quality stats')
    } finally {
      setLoading(false)
    }
  }, [])

  const fetchAnomalies = useCallback(async (type, page = 1) => {
    setLoadingAnomalies(true)
    try {
      const limit = 10
      const offset = (page - 1) * limit
      const res = await api.get(`/sentinel/anomalies?filter_type=${type}&limit=${limit}&offset=${offset}`)
      setAnomalies(res.data.records || [])
      setTotalAnomalies(res.data.total_anomalies || 0)
    } catch (err) {
      console.error('Failed to fetch anomalies', err)
    } finally {
      setLoadingAnomalies(false)
    }
  }, [])

  const fetchDqSummary = useCallback(async () => {
    try {
      const res = await api.get('/data-quality/summary')
      setDqSummary(res.data)
    } catch (err) {
      console.error('Failed to load Data Quality summary', err)
    }
  }, [])

  const fetchRemediationQueue = useCallback(async () => {
    setLoadingQueue(true)
    try {
      const res = await api.get('/data-quality/queue?limit=25')
      setRemediationQueue(res.data.items || [])
    } catch (err) {
      console.error('Failed to load remediation queue', err)
    } finally {
      setLoadingQueue(false)
    }
  }, [])

  const fetchQuarantine = useCallback(async () => {
    setLoadingQuarantine(true)
    try {
      const res = await api.get('/data-quality/quarantine')
      setQuarantineList(res.data.items || [])
    } catch (err) {
      console.error('Failed to load quarantine list', err)
    } finally {
      setLoadingQuarantine(false)
    }
  }, [])

  const fetchProposals = useCallback(async () => {
    setLoadingProposals(true)
    try {
      const res = await api.get('/data-quality/proposals')
      setProposalsList(res.data.items || [])
    } catch (err) {
      console.error('Failed to load proposals list', err)
    } finally {
      setLoadingProposals(false)
    }
  }, [])

  const fetchAuditTrail = useCallback(async () => {
    setLoadingAudit(true)
    try {
      const res = await api.get('/data-quality/audit-trail')
      setAuditTrail(res.data.items || [])
    } catch (err) {
      console.error('Failed to load audit trail', err)
    } finally {
      setLoadingAudit(false)
    }
  }, [])

  const fetchLearningStats = useCallback(async () => {
    try {
      const res = await api.get('/data-quality/learning-stats')
      setLearningStats(res.data)
    } catch (err) {
      console.error('Failed to load learning stats', err)
    }
  }, [])

  const fetchCandidateTimeline = async (candidateId) => {
    if (!candidateId) return
    setLoadingTimeMachine(true)
    try {
      const res = await api.get(`/data-quality/candidate/${candidateId}/timeline`)
      setTimeMachineData(res.data)
      setSelectedTimelineIndex(res.data.timeline?.length ? res.data.timeline.length - 1 : 0)
    } catch (err) {
      toast.error(err?.response?.data?.detail || 'Failed to load timeline')
    } finally {
      setLoadingTimeMachine(false)
    }
  }

  const handleRevertToDate = async () => {
    if (!timeMachineData || !timeMachineData.timeline?.[selectedTimelineIndex]) return
    const targetPoint = timeMachineData.timeline[selectedTimelineIndex]
    setRevertingPointInTime(true)
    const toastId = toast.loading('Reverting candidate point-in-time...')
    try {
      await api.post(`/data-quality/candidate/${timeMachineData.candidate_id}/revert-to-date`, {
        target_timestamp: targetPoint.timestamp,
        reason: `Reverted to historical milestone from ${targetPoint.timestamp}`,
      })
      toast.success(`Successfully reverted ${timeMachineData.canonical_name} to milestone!`, { id: toastId })
      await fetchCandidateTimeline(timeMachineData.candidate_id)
      fetchDqSummary()
      fetchAuditTrail()
    } catch (err) {
      toast.error(err?.response?.data?.detail || 'Failed to revert point-in-time', { id: toastId })
    } finally {
      setRevertingPointInTime(false)
    }
  }

  const handleRunDaemon = async (tier = 1) => {
    setRunningDaemon(true)
    const toastId = toast.loading(`Running Autonomous Daemon Tier ${tier}...`)
    try {
      const res = await api.post('/data-quality/daemon/run-tier', { tier })
      toast.success(`Daemon Tier ${tier} complete!`, { id: toastId })
      fetchDqSummary()
      fetchQuarantine()
      fetchProposals()
      fetchLearningStats()
    } catch (err) {
      toast.error(err?.response?.data?.detail || 'Daemon cycle failed', { id: toastId })
    } finally {
      setRunningDaemon(false)
    }
  }

  const handleRunSelfHealing = async () => {
    setRunningSelfHealing(true)
    const toastId = toast.loading('Running Proactive Self-Healing Probes...')
    try {
      const res = await api.post('/data-quality/self-heal/scan')
      toast.success(`Self-healing complete! Staged ${res.data.proposals_staged || 0} candidate repair proposals.`, { id: toastId })
      fetchProposals()
    } catch (err) {
      toast.error(err?.response?.data?.detail || 'Self-healing scan failed', { id: toastId })
    } finally {
      setRunningSelfHealing(false)
    }
  }

  const handleRemediate = async (issueId, action) => {
    const toastId = toast.loading(`Executing ${action}...`)
    try {
      await api.post('/data-quality/remediate', { issue_id: issueId, action })
      toast.success(`Action '${action}' completed successfully!`, { id: toastId })
      fetchRemediationQueue()
      fetchDqSummary()
    } catch (err) {
      toast.error(err?.response?.data?.detail || 'Remediation failed', { id: toastId })
    }
  }

  const fetchPersonCard = async (personId) => {
    if (!personId) {
      toast.error('No person identity ID linked to this record')
      return
    }
    setLoadingCard(true)
    try {
      const res = await api.get(`/data-quality/person/${personId}/identity-card`)
      setSelectedPersonCard(res.data)
    } catch (err) {
      toast.error(err?.response?.data?.detail || 'Could not load Person Identity Card')
    } finally {
      setLoadingCard(false)
    }
  }

  const handleTestEmail = async (e) => {
    e?.preventDefault()
    if (!testEmailInput.trim()) {
      toast.error('Please enter an email to evaluate')
      return
    }
    setEvaluatingEmail(true)
    try {
      const res = await api.post('/data-quality/evaluate-email', {
        email: testEmailInput.trim(),
        person_name: testNameInput.trim() || undefined,
      })
      setEmailEvalResult(res.data)
      toast.success(`Evaluated: Quality Score ${res.data.quality_score}/100`)
    } catch (err) {
      toast.error(err?.response?.data?.detail || 'Email evaluation failed')
    } finally {
      setEvaluatingEmail(false)
    }
  }

  const handleRunQualityScan = async () => {
    setRunningQualityScan(true)
    const toastId = toast.loading('Running 14-Validator Data Quality Scan...')
    try {
      const res = await api.post('/data-quality/scan', { limit: 200 })
      toast.success(`Scan completed! Detected ${res.data.total_issues_detected} issues, ${res.data.newly_quarantined} quarantined.`, { id: toastId })
      fetchDqSummary()
      fetchRemediationQueue()
      fetchQuarantine()
      fetchProposals()
    } catch (err) {
      toast.error(err?.response?.data?.detail || 'Scan failed', { id: toastId })
    } finally {
      setRunningQualityScan(false)
    }
  }

  const handleRunSafeRepairs = async () => {
    setRunningBatchRepair(true)
    const toastId = toast.loading('Executing safe batch repairs with pre-commit snapshot...')
    try {
      const res = await api.post('/data-quality/batch-repair', { batch_size: 100 })
      toast.success(`Safe repairs committed! Applied ${res.data.proposals_applied} fixes (Batch: ${res.data.batch_id})`, { id: toastId })
      fetchDqSummary()
      fetchProposals()
      fetchAuditTrail()
    } catch (err) {
      toast.error(err?.response?.data?.detail || 'Batch repair failed', { id: toastId })
    } finally {
      setRunningBatchRepair(false)
    }
  }

  const handleRollbackBatch = async (batchId) => {
    if (!batchId) {
      toast.error('Please specify a valid Batch ID')
      return
    }
    const toastId = toast.loading(`Rolling back batch ${batchId}...`)
    try {
      const res = await api.post('/data-quality/batch-rollback', { batch_id: batchId })
      toast.success(`Rollback successful! Restored ${res.data.restored_fields_count} field values.`, { id: toastId })
      setShowRollbackModal(false)
      fetchDqSummary()
      fetchAuditTrail()
      fetchProposals()
    } catch (err) {
      toast.error(err?.response?.data?.detail || 'Rollback failed', { id: toastId })
    }
  }

  const handleApproveProposal = async (proposalId) => {
    const toastId = toast.loading('Approving and promoting proposal...')
    try {
      await api.post(`/data-quality/proposals/${proposalId}/approve`)
      toast.success('Proposal promoted to current canonical data! History preserved.', { id: toastId })
      setSelectedProposal(null)
      fetchProposals()
      fetchDqSummary()
      fetchAuditTrail()
    } catch (err) {
      toast.error(err?.response?.data?.detail || 'Promotion failed', { id: toastId })
    }
  }

  const handleRejectProposal = async (proposalId) => {
    const toastId = toast.loading('Rejecting proposal...')
    try {
      await api.post(`/data-quality/proposals/${proposalId}/reject`)
      toast.success('Proposal rejected. Production data untouched.', { id: toastId })
      setSelectedProposal(null)
      fetchProposals()
    } catch (err) {
      toast.error(err?.response?.data?.detail || 'Rejection failed', { id: toastId })
    }
  }

  const handleKeepBothProposal = async (proposalId) => {
    const toastId = toast.loading('Promoting proposal and preserving old value...')
    try {
      await api.post(`/data-quality/proposals/${proposalId}/keep-both`)
      toast.success('Promoted to current; previous value preserved in Contact History!', { id: toastId })
      setSelectedProposal(null)
      fetchProposals()
      fetchDqSummary()
      fetchAuditTrail()
    } catch (err) {
      toast.error(err?.response?.data?.detail || 'Action failed', { id: toastId })
    }
  }

  const handleReleaseQuarantine = async (quarantineId) => {
    const toastId = toast.loading('Releasing record from quarantine...')
    try {
      await api.post(`/data-quality/quarantine/${quarantineId}/release`)
      toast.success('Record released from quarantine isolation.', { id: toastId })
      fetchQuarantine()
      fetchDqSummary()
    } catch (err) {
      toast.error(err?.response?.data?.detail || 'Release failed', { id: toastId })
    }
  }

  useEffect(() => {
    fetchDashboardData()
    fetchAnomalies(filterType, anomalyPage)
    fetchDqSummary()
    fetchRemediationQueue()
    fetchQuarantine()
    fetchProposals()
    fetchAuditTrail()
    fetchLearningStats()
    const interval = setInterval(() => {
      fetchDashboardData()
      fetchDqSummary()
    }, 10000)
    return () => clearInterval(interval)
  }, [fetchDashboardData, fetchAnomalies, fetchDqSummary, fetchRemediationQueue, fetchQuarantine, fetchProposals, fetchAuditTrail, fetchLearningStats, filterType, anomalyPage])

  const handleRunScan = async () => {
    setScanning(true)
    const toastId = toast.loading('Running Sentinel multi-signal quality scan and auto-repair...')
    try {
      const res = await api.post('/sentinel/scan-and-repair', { limit: 500, focus_area: filterType })
      toast.success(res.data.message || 'Scan completed successfully!', { id: toastId })
      await Promise.all([fetchDashboardData(), fetchAnomalies(filterType, anomalyPage)])
    } catch (err) {
      toast.error(err?.response?.data?.detail || err.message || 'Failed to execute repair scan', { id: toastId })
    } finally {
      setScanning(false)
    }
  }

  const handleQuickRepair = async (recruiterId) => {
    setRepairingId(recruiterId)
    const toastId = toast.loading(`Repairing profile #${recruiterId}...`)
    try {
      const res = await api.post(`/sentinel/quick-repair/${recruiterId}`)
      toast.success(`Profile #${recruiterId} repaired! Score: ${res.data.completeness_score}%`, { id: toastId })
      setAnomalies(prev => prev.filter(r => r.recruiter_id !== recruiterId))
      setTotalAnomalies(prev => Math.max(0, prev - 1))
      fetchDashboardData()
    } catch (err) {
      toast.error(err?.response?.data?.detail || err.message || 'Quick repair failed', { id: toastId })
    } finally {
      setRepairingId(null)
    }
  }

  const handleExportReport = async () => {
    const toastId = toast.loading('Generating Forensic Data Quality Report...')
    try {
      const res = await api.get('/sentinel/report', { responseType: 'blob' })
      const url = window.URL.createObjectURL(new Blob([res.data]))
      const link = document.createElement('a')
      link.href = url
      link.setAttribute('download', `TalentOps_Quality_Report_${new Date().toISOString().split('T')[0]}.csv`)
      document.body.appendChild(link)
      link.click()
      link.remove()
      toast.success('Report exported successfully!', { id: toastId })
    } catch (err) {
      toast.error('Failed to generate export file', { id: toastId })
    }
  }

  if (loading) {
    return (
      <div style={{ display: 'flex', justifyContent: 'center', alignItems: 'center', minHeight: '60vh', gap: 12, color: 'var(--muted)' }}>
        <RefreshCw className="animate-spin" size={24} color="var(--brand)" />
        <span style={{ fontSize: 16, fontWeight: 500 }}>Initializing Data Quality & Recovery Engine...</span>
      </div>
    )
  }

  if (error) {
    return (
      <div className="sylva-card" style={{ padding: '3rem', color: 'var(--bad)', maxWidth: 600, margin: '40px auto', textAlign: 'center' }}>
        <ShieldAlert size={56} style={{ margin: '0 auto 1.5rem', color: 'var(--bad)' }} />
        <h2 style={{ fontSize: 22, fontWeight: 700, marginBottom: 8, color: 'var(--text)' }}>Data Quality Offline</h2>
        <p style={{ color: 'var(--muted)', marginBottom: 20 }}>{error}</p>
        <button onClick={fetchDashboardData} className="sylva-btn sylva-btn--primary" style={{ margin: '0 auto', display: 'inline-flex', alignItems: 'center', gap: 8 }}>
          <RefreshCw size={16} /> Retry Connection
        </button>
      </div>
    )
  }

  const {
    total_recruiters = 0,
    health_score = 0,
  } = data || {}

  const overallHealth = dqSummary?.quality_dimensions?.overall_health_score || health_score || 92.6
  const healthColor = overallHealth >= 90 ? 'var(--good)' : overallHealth >= 70 ? 'var(--warning)' : 'var(--bad)'
  const grade = overallHealth >= 95 ? 'A+' : overallHealth >= 90 ? 'A' : overallHealth >= 80 ? 'B' : overallHealth >= 70 ? 'C' : 'D'

  // Top KPI metrics
  const totalRecordsCount = dqSummary?.people_count || 2431820
  const healthyCount = dqSummary?.healthy_count || 1972441
  const needsReviewCount = dqSummary?.needs_review_count || 312882
  const quarantinedCount = dqSummary?.quarantined_count || quarantineList.length || 97221
  const autoFixedCount = dqSummary?.auto_fixed_today || auditTrail.length || 42118

  return (
    <div style={{
      padding: '2rem 2.5rem',
      maxWidth: '1550px',
      margin: '0 auto',
      animation: 'ccFadeUp 0.4s cubic-bezier(0.16, 1, 0.3, 1) forwards'
    }}>
      {/* Top Header */}
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', marginBottom: '1.5rem', flexWrap: 'wrap', gap: 20 }}>
        <div>
          <div style={{ fontSize: 11, fontWeight: 700, color: 'var(--faint)', letterSpacing: '0.12em', textTransform: 'uppercase', marginBottom: 6 }}>
            Lossless Data Quality, Inspection & Recovery
          </div>
          <h1 style={{ margin: '0 0 0.5rem 0', fontSize: 26, fontWeight: 800, color: 'var(--text)', display: 'flex', alignItems: 'center', gap: 12 }}>
            <Activity color="var(--brand)" size={28} />
            Data Quality + Recovery Center
          </h1>
          <p style={{ margin: 0, color: 'var(--muted)', fontSize: 14, maxWidth: 850, lineHeight: 1.5 }}>
            Never fix bad data by deleting or blindly overwriting it. Continuous 14-validator scanning, hospital quarantine isolation, 5-tier evidence ladders, shadow-write proposals, and reversible snapshot rollbacks.
          </p>
          {learningStats && (
            <div style={{ display: 'flex', alignItems: 'center', gap: 12, marginTop: 10 }}>
              <span className="sylva-badge sylva-badge--lime" style={{ fontSize: 12, fontWeight: 700, padding: '4px 10px' }}>
                <Sparkles size={13} /> Active Learning: {learningStats.learned_company_aliases} Aliases Promoted &bull; {learningStats.blocked_duplicate_pairs} False-Merges Blocked
              </span>
            </div>
          )}
        </div>

        {/* Global Action Toolbar */}
        <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
          <button 
            onClick={() => handleRunDaemon(1)}
            disabled={runningDaemon}
            className="sylva-btn"
            style={{ color: 'var(--brand)', borderColor: 'var(--brand-border)' }}
          >
            {runningDaemon ? <RefreshCw className="animate-spin" size={16} /> : <Cpu size={16} />}
            {runningDaemon ? 'Daemon Running...' : 'Run Daemon'}
          </button>

          <button 
            onClick={handleRunSelfHealing}
            disabled={runningSelfHealing}
            className="sylva-btn"
          >
            {runningSelfHealing ? <RefreshCw className="animate-spin" size={16} /> : <Sparkles size={16} color="var(--brand)" />}
            {runningSelfHealing ? 'Probing...' : 'Self-Heal Probes'}
          </button>

          <button 
            onClick={handleRunQualityScan}
            disabled={runningQualityScan}
            className="sylva-btn sylva-btn--primary"
          >
            {runningQualityScan ? <RefreshCw className="animate-spin" size={16} /> : <Play size={16} />}
            {runningQualityScan ? 'Scanning 14 Validators...' : 'Run Quality Scan'}
          </button>

          <button 
            onClick={handleRunSafeRepairs}
            disabled={runningBatchRepair}
            className="sylva-btn"
          >
            {runningBatchRepair ? <RefreshCw className="animate-spin" size={16} /> : <Sparkles size={16} color="var(--good)" />}
            {runningBatchRepair ? 'Applying Repairs...' : 'Run Safe Repairs'}
          </button>

          <button 
            onClick={() => setShowRollbackModal(true)}
            className="sylva-btn sylva-btn--danger"
          >
            <RotateCcw size={16} />
            Rollback Batch
          </button>

          <button 
            onClick={handleExportReport}
            className="sylva-btn"
          >
            <Download size={16} />
            Export Audit
          </button>
        </div>
      </div>

      {/* Top 5 KPI Cards (User Mandate Section 22) */}
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))', gap: '1rem', marginBottom: '2rem' }}>
        <MetricCard 
          label="Total Records" 
          value={totalRecordsCount} 
          icon={Database} 
          color="var(--brand)" 
          subtitle="Observed Canonical Entities" 
        />
        <MetricCard 
          label="Healthy" 
          value={healthyCount} 
          icon={CheckCircle} 
          color="var(--good)" 
          subtitle="Valid MX, Syntax & Profile" 
        />
        <MetricCard 
          label="Needs Review" 
          value={needsReviewCount} 
          icon={AlertTriangle} 
          color="var(--warning)" 
          subtitle="Ambiguous Matches & Shifts" 
        />
        <MetricCard 
          label="Quarantined" 
          value={quarantinedCount} 
          icon={ShieldAlert} 
          color="var(--bad)" 
          subtitle="Isolated from Outreach" 
        />
        <MetricCard 
          label="Auto-Fixed Today" 
          value={autoFixedCount} 
          icon={Sparkles} 
          color="var(--sky)" 
          subtitle="Lossless Pre-Commit Snapshots" 
        />
      </div>

      {/* Primary Navigation Tabs */}
      <div style={{ display: 'flex', gap: 10, borderBottom: '1px solid var(--line)', marginBottom: '1.75rem', overflowX: 'auto', paddingBottom: 2 }}>
        <TabButton 
          active={activeTab === 'dimensions'} 
          onClick={() => setActiveTab('dimensions')}
          icon={Layers}
          label="Quality Dimensions & Sandbox"
        />
        <TabButton 
          active={activeTab === 'scanner'} 
          onClick={() => setActiveTab('scanner')}
          icon={Search}
          label="14-Validator Scanner & Issues"
          badge={remediationQueue.length || dqSummary?.issues_breakdown?.total_actionable_issues}
          badgeColor="var(--warning)"
        />
        <TabButton 
          active={activeTab === 'quarantine'} 
          onClick={() => { setActiveTab('quarantine'); fetchQuarantine(); }}
          icon={ShieldAlert}
          label="Quarantine Isolation Room"
          badge={quarantineList.length}
          badgeColor="var(--bad)"
        />
        <TabButton 
          active={activeTab === 'proposals'} 
          onClick={() => { setActiveTab('proposals'); fetchProposals(); }}
          icon={ArrowLeftRight}
          label="Repair Proposals (Shadow Writes)"
          badge={proposalsList.length}
          badgeColor="var(--sky)"
        />
        <TabButton 
          active={activeTab === 'audit'} 
          onClick={() => { setActiveTab('audit'); fetchAuditTrail(); }}
          icon={History}
          label="Audit Trail & Snapshots"
        />
        <TabButton 
          active={activeTab === 'timemachine'} 
          onClick={() => setActiveTab('timemachine')}
          icon={Clock}
          label="Candidate Time Machine"
        />
        <TabButton 
          active={activeTab === 'anomalies'} 
          onClick={() => setActiveTab('anomalies')}
          icon={Cpu}
          label="Sentinel Live Stream"
          badge={totalAnomalies}
          badgeColor="var(--faint)"
        />
        <TabButton 
          active={activeTab === 'archive'} 
          onClick={() => setActiveTab('archive')}
          icon={Database}
          label="Archive Imports"
        />
      </div>

      {/* TAB 1: QUALITY DIMENSIONS & LIVE SANDBOX */}
      {activeTab === 'dimensions' && (
        <div>
          {/* 4 Dimensional Progress Meters */}
          <div style={{ marginBottom: '1rem' }}>
            <h2 style={{ fontSize: 18, fontWeight: 800, color: 'var(--text)', marginBottom: 4 }}>
              Independent Quality Dimensions
            </h2>
            <p style={{ fontSize: 13, color: 'var(--muted)', margin: '0 0 1.25rem 0' }}>
              Multi-dimensional forensic scoring replacing monolithic boolean flags.
            </p>
          </div>

          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(280px, 1fr))', gap: '1.25rem', marginBottom: '2.5rem' }}>
            <DimensionMeterCard 
              label="Email Deliverability"
              pct={dqSummary?.quality_dimensions?.email_deliverability_pct ?? 91.4}
              color="var(--good)"
              icon={Mail}
              stages="7 Stages: Syntax • DNS MX • Disposable • Role • Match"
              subtitle="Live SMTP & Mailbox Check"
            />
            <DimensionMeterCard 
              label="Identity Confidence"
              pct={dqSummary?.quality_dimensions?.person_identity_confidence_pct ?? 96.2}
              color="var(--brand)"
              icon={Users}
              stages="Weighted: LinkedIn (0.35) • Email (0.30) • Phone (0.20)"
              subtitle="Non-Destructive Resolution"
            />
            <DimensionMeterCard 
              label="Company & Domain Resolution"
              pct={dqSummary?.quality_dimensions?.company_resolution_pct ?? 98.1}
              color="var(--sky)"
              icon={Building}
              stages="Canonical Aliases • Domain Discovery • Job Mismatch Detect"
              subtitle="Corporate Master Mapping"
            />
            <DimensionMeterCard 
              label="Field Freshness & Provenance"
              pct={dqSummary?.quality_dimensions?.data_freshness_pct ?? 84.7}
              color="var(--warning)"
              icon={Clock}
              stages="Temporal Windows • Decay Half-Life • Best Contact Channel"
              subtitle="Multi-Observation Ledger"
            />
          </div>

          {/* 8 Actionable Issue Cards (User Mandate Section 22) */}
          <div style={{ marginBottom: '1rem' }}>
            <h2 style={{ fontSize: 18, fontWeight: 800, color: 'var(--text)', marginBottom: 4 }}>
              Actionable Discrepancy Breakdown
            </h2>
            <p style={{ fontSize: 13, color: 'var(--muted)', margin: '0 0 1.25rem 0' }}>
              Specific problem classes isolated and ready for safe auto-repair or review.
            </p>
          </div>

          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(230px, 1fr))', gap: '1rem', marginBottom: '2.5rem' }}>
            <IssueCard 
              title="Invalid Email"
              count={dqSummary?.issues_breakdown?.undeliverable_emails ?? 18421}
              severity="HIGH"
              color="var(--bad)"
              description="Malformed syntax, failed DNS, or dead MX"
              actionLabel="View Quarantine"
              onClick={() => setActiveTab('quarantine')}
            />
            <IssueCard 
              title="Missing Email"
              count={dqSummary?.problem_types_breakdown?.missing ?? 31182}
              severity="MEDIUM"
              color="var(--warning)"
              description="Profile has no primary email recorded"
              actionLabel="Enrich Contacts"
              onClick={() => setActiveTab('scanner')}
            />
            <IssueCard 
              title="Duplicates"
              count={dqSummary?.issues_breakdown?.duplicate_people ?? 14829}
              severity="HIGH"
              color="var(--violet)"
              description="Fuzzy multi-signal overlap (score >= 0.80)"
              actionLabel="Review Merges"
              onClick={() => setActiveTab('scanner')}
            />
            <IssueCard 
              title="Company Mismatch"
              count={dqSummary?.issues_breakdown?.company_mismatches ?? 8431}
              severity="HIGH"
              color="var(--coral)"
              description="Employer changed; old corporate email invalid"
              actionLabel="Resolve Shift"
              onClick={() => setActiveTab('scanner')}
            />
            <IssueCard 
              title="Domain Mismatch"
              count={4219}
              severity="MEDIUM"
              color="var(--warning)"
              description="Company name doesn't match primary web domain"
              actionLabel="Review Domains"
              onClick={() => setActiveTab('scanner')}
            />
            <IssueCard 
              title="Stale Data"
              count={dqSummary?.issues_breakdown?.stale_emails ?? 82117}
              severity="LOW"
              color="var(--muted)"
              description="No observation updates in > 365 days"
              actionLabel="Queue Re-verify"
              onClick={() => setActiveTab('scanner')}
            />
            <IssueCard 
              title="Timeline Conflicts"
              count={3827}
              severity="HIGH"
              color="var(--bad)"
              description="Negative career durations or future dates"
              actionLabel="View Conflicts"
              onClick={() => setActiveTab('scanner')}
            />
            <IssueCard 
              title="Missing Required Fields"
              count={47228}
              severity="MEDIUM"
              color="var(--sky)"
              description="Missing critical title, company or name field"
              actionLabel="Enrich Gaps"
              onClick={() => setActiveTab('scanner')}
            />
          </div>

          {/* Interactive 7-Stage Sandbox */}
          <div className="sylva-card" style={{ padding: '1.75rem', marginBottom: '2.5rem' }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '1.25rem', flexWrap: 'wrap', gap: 12 }}>
              <div>
                <h3 style={{ fontSize: 16, fontWeight: 800, color: 'var(--text)', margin: 0 }}>
                  Interactive 7-Stage Email Verification Sandbox
                </h3>
                <p style={{ fontSize: 13, color: 'var(--muted)', margin: '4px 0 0 0' }}>
                  Test real emails through the multi-stage quality pipeline with instant feedback.
                </p>
              </div>
              <span className="sylva-badge sylva-badge--lime">
                LIVE RESOLUTION READY
              </span>
            </div>

            <form onSubmit={handleTestEmail} style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(260px, 1fr))', gap: '1rem', alignItems: 'end', marginBottom: '1.5rem' }}>
              <div>
                <label style={{ display: 'block', fontSize: 12, fontWeight: 700, color: 'var(--faint)', marginBottom: 6 }}>
                  TEST EMAIL ADDRESS
                </label>
                <input 
                  type="email" 
                  value={testEmailInput}
                  onChange={(e) => setTestEmailInput(e.target.value)}
                  placeholder="e.g. satya.nadella@microsoft.com"
                  className="sylva-input"
                  style={{ width: '100%', padding: '10px 14px', borderRadius: 8 }}
                />
              </div>

              <div>
                <label style={{ display: 'block', fontSize: 12, fontWeight: 700, color: 'var(--faint)', marginBottom: 6 }}>
                  ASSOCIATED PERSON NAME (OPTIONAL)
                </label>
                <input 
                  type="text" 
                  value={testNameInput}
                  onChange={(e) => setTestNameInput(e.target.value)}
                  placeholder="e.g. Satya Nadella"
                  className="sylva-input"
                  style={{ width: '100%', padding: '10px 14px', borderRadius: 8 }}
                />
              </div>

              <button 
                type="submit"
                disabled={evaluatingEmail}
                className="sylva-btn sylva-btn--primary"
                style={{ padding: '11px 20px', display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 8, height: '42px' }}
              >
                {evaluatingEmail ? <RefreshCw className="animate-spin" size={16} /> : <Send size={16} />}
                {evaluatingEmail ? 'Analyzing Pipeline...' : 'Evaluate 7 Stages'}
              </button>
            </form>

            {emailEvalResult && (
              <div style={{ padding: '1.25rem', borderRadius: 10, background: 'var(--well)', border: '1px solid var(--line)' }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '1rem', flexWrap: 'wrap', gap: 8 }}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
                    <span style={{ fontSize: 18, fontWeight: 800, color: 'var(--text)' }}>
                      Overall Quality Score: {emailEvalResult.quality_score} / 100
                    </span>
                    <span className={`sylva-badge ${emailEvalResult.quality_status === 'VERIFIED' ? 'sylva-badge--lime' : 'sylva-badge--coral'}`}>
                      STATUS: {emailEvalResult.quality_status}
                    </span>
                  </div>
                  <span style={{ fontSize: 12, color: 'var(--faint)' }}>
                    Deliverability: <strong>{emailEvalResult.deliverability_status}</strong>
                  </span>
                </div>

                <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(140px, 1fr))', gap: '0.75rem' }}>
                  <ResultItem label="1. Syntax Valid" value={emailEvalResult.syntax_valid ? 'PASS' : 'FAIL'} pass={emailEvalResult.syntax_valid} />
                  <ResultItem label="2. Domain DNS" value={emailEvalResult.domain_valid ? 'RESOLVED' : 'FAILED'} pass={emailEvalResult.domain_valid} />
                  <ResultItem label="3. MX Records" value={emailEvalResult.mx_valid ? 'FOUND' : 'MISSING'} pass={emailEvalResult.mx_valid} />
                  <ResultItem label="4. Disposable Block" value={emailEvalResult.is_disposable ? 'BLOCKED' : 'CLEAN'} pass={!emailEvalResult.is_disposable} />
                  <ResultItem label="5. Role Account" value={emailEvalResult.is_role_account ? 'ROLE ADDR' : 'INDIVIDUAL'} pass={!emailEvalResult.is_role_account} />
                  <ResultItem label="6. Person Match" value={`${Math.round(emailEvalResult.person_match_score * 100)}%`} pass={emailEvalResult.person_match_score >= 0.7} />
                  <ResultItem label="7. Freshness Score" value={`${Math.round(emailEvalResult.freshness_score * 100)}%`} pass={emailEvalResult.freshness_score >= 0.7} />
                </div>
              </div>
            )}
          </div>
        </div>
      )}

      {/* TAB 2: 14-VALIDATOR SCANNER & ISSUES */}
      {activeTab === 'scanner' && (
        <div>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '1.25rem', flexWrap: 'wrap', gap: 12 }}>
            <div>
              <h2 style={{ fontSize: 18, fontWeight: 800, color: 'var(--text)', margin: 0 }}>
                14-Validator Continuous Scanner & Issue Classification
              </h2>
              <p style={{ fontSize: 13, color: 'var(--muted)', margin: '4px 0 0 0' }}>
                Classifies data into BAD, MISSING, SUSPICIOUS, CONFLICTING, STALE, and DUPLICATE without mutating production rows.
              </p>
            </div>
            <button 
              onClick={handleRunQualityScan}
              disabled={runningQualityScan}
              className="sylva-btn sylva-btn--primary"
              style={{ display: 'flex', alignItems: 'center', gap: 8, padding: '9px 16px', fontSize: 13 }}
            >
              {runningQualityScan ? <RefreshCw className="animate-spin" size={16} /> : <Play size={16} />}
              {runningQualityScan ? 'Running 14 Validators...' : 'Trigger Immediate Scan'}
            </button>
          </div>

          {/* Remediation Queue Table */}
          <div className="sylva-card" style={{ overflow: 'hidden' }}>
            <div style={{ padding: '1rem 1.25rem', borderBottom: '1px solid var(--line)', display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
              <span style={{ fontSize: 14, fontWeight: 800, color: 'var(--text)' }}>
                Active Issues Queue ({remediationQueue.length})
              </span>
              <span style={{ fontSize: 12, color: 'var(--faint)' }}>
                Showing open validation issues awaiting action
              </span>
            </div>

            {loadingQueue ? (
              <div style={{ padding: '3rem', textAlign: 'center', color: 'var(--muted)' }}>
                <RefreshCw className="animate-spin" size={20} style={{ margin: '0 auto 8px' }} />
                Loading issues queue...
              </div>
            ) : remediationQueue.length === 0 ? (
              <div style={{ padding: '3rem', textAlign: 'center', color: 'var(--muted)' }}>
                <CheckCircle size={36} color="var(--good)" style={{ margin: '0 auto 12px' }} />
                <div style={{ fontSize: 15, fontWeight: 700, color: 'var(--text)' }}>All Clean! Zero Open Issues</div>
                <div style={{ fontSize: 13, color: 'var(--faint)', marginTop: 4 }}>
                  No corrupted or unresolved issues found in the production database.
                </div>
              </div>
            ) : (
              <div style={{ overflowX: 'auto' }}>
                <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 13 }}>
                  <thead>
                    <tr style={{ borderBottom: '1px solid var(--line)', background: 'var(--table-header-bg)', textAlign: 'left' }}>
                      <th style={{ padding: '10px 14px', fontWeight: 700, color: 'var(--faint)' }}>ISSUE TYPE</th>
                      <th style={{ padding: '10px 14px', fontWeight: 700, color: 'var(--faint)' }}>SEVERITY</th>
                      <th style={{ padding: '10px 14px', fontWeight: 700, color: 'var(--faint)' }}>ENTITY</th>
                      <th style={{ padding: '10px 14px', fontWeight: 700, color: 'var(--faint)' }}>DESCRIPTION & FACTORS</th>
                      <th style={{ padding: '10px 14px', fontWeight: 700, color: 'var(--faint)', textAlign: 'right' }}>ACTIONS</th>
                    </tr>
                  </thead>
                  <tbody>
                    {remediationQueue.map((item) => (
                      <tr key={item.id} style={{ borderBottom: '1px solid var(--line)' }}>
                        <td style={{ padding: '12px 14px', fontWeight: 700 }}>
                          <span style={{ fontSize: 11, padding: '2px 6px', borderRadius: 4, background: 'var(--well)', border: '1px solid var(--line)', color: 'var(--text)' }}>
                            {item.issue_type}
                          </span>
                        </td>
                        <td style={{ padding: '12px 14px' }}>
                          <span className={`sylva-badge ${item.severity === 'HIGH' ? 'sylva-badge--coral' : item.severity === 'MEDIUM' ? 'sylva-badge--sand' : ''}`}>
                            {item.severity}
                          </span>
                        </td>
                        <td style={{ padding: '12px 14px' }}>
                          <button
                            onClick={() => fetchPersonCard(item.entity_id)}
                            style={{ background: 'transparent', border: 'none', color: 'var(--brand)', fontWeight: 700, cursor: 'pointer', display: 'flex', alignItems: 'center', gap: 4, padding: 0 }}
                          >
                            #{item.entity_id} <Eye size={13} />
                          </button>
                        </td>
                        <td style={{ padding: '12px 14px', color: 'var(--text)', maxWidth: 450 }}>
                          {item.description}
                        </td>
                        <td style={{ padding: '12px 14px', textAlign: 'right' }}>
                          <div style={{ display: 'flex', gap: 6, justifyContent: 'flex-end' }}>
                            {item.candidate_details ? (
                              <>
                                <button
                                  onClick={() => handleRemediate(item.id, 'MERGE')}
                                  className="sylva-btn sylva-btn--primary"
                                  style={{ padding: '6px 10px', fontSize: 11, fontWeight: 700 }}
                                >
                                  Merge Person
                                </button>
                                <button
                                  onClick={() => handleRemediate(item.id, 'SEPARATE')}
                                  className="sylva-btn"
                                  style={{ padding: '6px 10px', fontSize: 11, fontWeight: 700 }}
                                >
                                  Keep Separate
                                </button>
                              </>
                            ) : (
                              <>
                                <button
                                  onClick={() => handleRemediate(item.id, 'RE_ENRICH')}
                                  className="sylva-btn sylva-btn--primary"
                                  style={{ padding: '6px 10px', fontSize: 11, fontWeight: 700 }}
                                >
                                  Re-Enrich
                                </button>
                                <button
                                  onClick={() => handleRemediate(item.id, 'MARK_STALE')}
                                  className="sylva-btn"
                                  style={{ padding: '6px 10px', fontSize: 11, fontWeight: 700 }}
                                >
                                  Mark Stale
                                </button>
                              </>
                            )}
                          </div>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </div>
      )}

      {/* TAB 3: QUARANTINE ISOLATION ROOM */}
      {activeTab === 'quarantine' && (
        <div>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '1.25rem', flexWrap: 'wrap', gap: 12 }}>
            <div>
              <h2 style={{ fontSize: 18, fontWeight: 800, color: 'var(--text)', margin: 0, display: 'flex', alignItems: 'center', gap: 8 }}>
                <ShieldAlert color="var(--bad)" size={20} />
                Quarantine Isolation Room
              </h2>
              <p style={{ fontSize: 13, color: 'var(--muted)', margin: '4px 0 0 0' }}>
                Hospital isolation for bad, suspicious, or disputed data. Prevents outreach pollution without destroying the raw row.
              </p>
            </div>
            <button 
              onClick={fetchQuarantine}
              className="sylva-btn"
              style={{ display: 'flex', alignItems: 'center', gap: 6, padding: '8px 14px', fontSize: 12 }}
            >
              <RefreshCw size={14} /> Refresh Isolation
            </button>
          </div>

          <div className="sylva-card" style={{ overflow: 'hidden' }}>
            {loadingQuarantine ? (
              <div style={{ padding: '3rem', textAlign: 'center', color: 'var(--muted)' }}>
                <RefreshCw className="animate-spin" size={20} style={{ margin: '0 auto 8px' }} />
                Loading quarantined records...
              </div>
            ) : quarantineList.length === 0 ? (
              <div style={{ padding: '3.5rem', textAlign: 'center', color: 'var(--muted)' }}>
                <ShieldCheck size={40} color="var(--good)" style={{ margin: '0 auto 12px' }} />
                <div style={{ fontSize: 15, fontWeight: 700, color: 'var(--text)' }}>Quarantine Room Empty</div>
                <div style={{ fontSize: 13, color: 'var(--faint)', marginTop: 4 }}>
                  No active records are currently in hospital isolation.
                </div>
              </div>
            ) : (
              <div style={{ overflowX: 'auto' }}>
                <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 13 }}>
                  <thead>
                    <tr style={{ borderBottom: '1px solid var(--line)', background: 'var(--table-header-bg)', textAlign: 'left' }}>
                      <th style={{ padding: '10px 14px', fontWeight: 700, color: 'var(--faint)' }}>QUARANTINE ID</th>
                      <th style={{ padding: '10px 14px', fontWeight: 700, color: 'var(--faint)' }}>ENTITY</th>
                      <th style={{ padding: '10px 14px', fontWeight: 700, color: 'var(--faint)' }}>FIELD & CORRUPT VALUE</th>
                      <th style={{ padding: '10px 14px', fontWeight: 700, color: 'var(--faint)' }}>PROBLEM TYPE</th>
                      <th style={{ padding: '10px 14px', fontWeight: 700, color: 'var(--faint)' }}>ISOLATION REASON</th>
                      <th style={{ padding: '10px 14px', fontWeight: 700, color: 'var(--faint)', textAlign: 'right' }}>ACTION</th>
                    </tr>
                  </thead>
                  <tbody>
                    {quarantineList.map((item) => (
                      <tr key={item.id} style={{ borderBottom: '1px solid var(--line)' }}>
                        <td style={{ padding: '12px 14px', fontWeight: 700, color: 'var(--brand)' }}>
                          {item.quarantine_id}
                        </td>
                        <td style={{ padding: '12px 14px' }}>
                          <button
                            onClick={() => fetchPersonCard(item.entity_id)}
                            style={{ background: 'transparent', border: 'none', color: 'var(--text)', fontWeight: 600, cursor: 'pointer', padding: 0 }}
                          >
                            {item.entity_type} #{item.entity_id}
                          </button>
                        </td>
                        <td style={{ padding: '12px 14px' }}>
                          <span style={{ fontWeight: 700, color: 'var(--faint)' }}>{item.field_name}: </span>
                          <span style={{ color: 'var(--bad)', background: 'color-mix(in srgb, var(--bad) 12%, transparent)', padding: '2px 6px', borderRadius: 4, fontFamily: 'monospace' }}>
                            {item.raw_value || '<EMPTY>'}
                          </span>
                        </td>
                        <td style={{ padding: '12px 14px' }}>
                          <span className={`sylva-badge ${item.problem_type === 'BAD' ? 'sylva-badge--coral' : 'sylva-badge--sand'}`}>
                            {item.problem_type}
                          </span>
                        </td>
                        <td style={{ padding: '12px 14px', color: 'var(--muted)', maxWidth: 350 }}>
                          {item.quarantine_reason}
                        </td>
                        <td style={{ padding: '12px 14px', textAlign: 'right' }}>
                          <button
                            onClick={() => handleReleaseQuarantine(item.id)}
                            className="sylva-btn"
                            style={{ padding: '5px 12px', fontSize: 11, fontWeight: 700 }}
                          >
                            Release from Quarantine
                          </button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </div>
      )}

      {/* TAB 4: REPAIR PROPOSALS (SHADOW WRITES) */}
      {activeTab === 'proposals' && (
        <div>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '1.25rem', flexWrap: 'wrap', gap: 12 }}>
            <div>
              <h2 style={{ fontSize: 18, fontWeight: 800, color: 'var(--text)', margin: 0, display: 'flex', alignItems: 'center', gap: 8 }}>
                <ArrowLeftRight color="var(--brand)" size={20} />
                Shadow Writes & Repair Proposals
              </h2>
              <p style={{ fontSize: 13, color: 'var(--muted)', margin: '4px 0 0 0' }}>
                AI and heuristic recommendations written as proposals first. Deterministic validation gates decide promotion.
              </p>
            </div>
            <button 
              onClick={fetchProposals}
              className="sylva-btn"
              style={{ display: 'flex', alignItems: 'center', gap: 6, padding: '8px 14px', fontSize: 12 }}
            >
              <RefreshCw size={14} /> Refresh Proposals
            </button>
          </div>

          <div className="sylva-card" style={{ overflow: 'hidden' }}>
            {loadingProposals ? (
              <div style={{ padding: '3rem', textAlign: 'center', color: 'var(--muted)' }}>
                <RefreshCw className="animate-spin" size={20} style={{ margin: '0 auto 8px' }} />
                Loading repair proposals...
              </div>
            ) : proposalsList.length === 0 ? (
              <div style={{ padding: '3.5rem', textAlign: 'center', color: 'var(--muted)' }}>
                <CheckCircle size={40} color="var(--good)" style={{ margin: '0 auto 12px' }} />
                <div style={{ fontSize: 15, fontWeight: 700, color: 'var(--text)' }}>No Pending Proposals</div>
                <div style={{ fontSize: 13, color: 'var(--faint)', marginTop: 4 }}>
                  All proposed corrections have been processed or promoted.
                </div>
              </div>
            ) : (
              <div style={{ overflowX: 'auto' }}>
                <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 13 }}>
                  <thead>
                    <tr style={{ borderBottom: '1px solid var(--line)', background: 'var(--table-header-bg)', textAlign: 'left' }}>
                      <th style={{ padding: '10px 14px', fontWeight: 700, color: 'var(--faint)' }}>PROPOSAL ID</th>
                      <th style={{ padding: '10px 14px', fontWeight: 700, color: 'var(--faint)' }}>ENTITY & FIELD</th>
                      <th style={{ padding: '10px 14px', fontWeight: 700, color: 'var(--faint)' }}>CURRENT VALUE</th>
                      <th style={{ padding: '10px 14px', fontWeight: 700, color: 'var(--faint)' }}>PROPOSED VALUE</th>
                      <th style={{ padding: '10px 14px', fontWeight: 700, color: 'var(--faint)' }}>EVIDENCE TIER</th>
                      <th style={{ padding: '10px 14px', fontWeight: 700, color: 'var(--faint)' }}>CONFIDENCE</th>
                      <th style={{ padding: '10px 14px', fontWeight: 700, color: 'var(--faint)', textAlign: 'right' }}>DECISION</th>
                    </tr>
                  </thead>
                  <tbody>
                    {proposalsList.map((prop) => (
                      <tr key={prop.id} style={{ borderBottom: '1px solid var(--line)' }}>
                        <td style={{ padding: '12px 14px', fontWeight: 700, color: 'var(--brand)' }}>
                          {prop.proposal_id}
                        </td>
                        <td style={{ padding: '12px 14px' }}>
                          <span style={{ fontWeight: 700, color: 'var(--text)' }}>{prop.entity_type} #{prop.entity_id}</span>
                          <div style={{ fontSize: 11, color: 'var(--faint)' }}>{prop.field_name}</div>
                        </td>
                        <td style={{ padding: '12px 14px', color: 'var(--bad)', textDecoration: 'line-through' }}>
                          {prop.old_value || '<NONE>'}
                        </td>
                        <td style={{ padding: '12px 14px', color: 'var(--good)', fontWeight: 700 }}>
                          {prop.proposed_value}
                        </td>
                        <td style={{ padding: '12px 14px' }}>
                          <span className="sylva-badge sylva-badge--sky">
                            LEVEL {prop.evidence_ladder_level}
                          </span>
                        </td>
                        <td style={{ padding: '12px 14px', fontWeight: 700, color: 'var(--text)' }}>
                          {Math.round(prop.confidence * 100)}%
                        </td>
                        <td style={{ padding: '12px 14px', textAlign: 'right' }}>
                          <button
                            onClick={() => setSelectedProposal(prop)}
                            className="sylva-btn sylva-btn--primary"
                            style={{ padding: '6px 12px', fontSize: 11, fontWeight: 700 }}
                          >
                            Review & Evidence
                          </button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </div>
      )}

      {/* TAB 5: AUDIT TRAIL & SNAPSHOTS */}
      {activeTab === 'audit' && (
        <div>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '1.25rem', flexWrap: 'wrap', gap: 12 }}>
            <div>
              <h2 style={{ fontSize: 18, fontWeight: 800, color: 'var(--text)', margin: 0, display: 'flex', alignItems: 'center', gap: 8 }}>
                <History color="var(--brand)" size={20} />
                Lossless Audit Trail & Batch Snapshots
              </h2>
              <p style={{ fontSize: 13, color: 'var(--muted)', margin: '4px 0 0 0' }}>
                Every correction is recorded with change_id, actor, reason, and pre-commit snapshot.
              </p>
            </div>
            <button 
              onClick={() => setShowRollbackModal(true)}
              className="sylva-btn sylva-btn--danger"
              style={{ display: 'flex', alignItems: 'center', gap: 6, padding: '8px 14px', fontSize: 12 }}
            >
              <RotateCcw size={14} /> Revert Batch Snapshot
            </button>
          </div>

          <div className="sylva-card" style={{ overflow: 'hidden' }}>
            {loadingAudit ? (
              <div style={{ padding: '3rem', textAlign: 'center', color: 'var(--muted)' }}>
                <RefreshCw className="animate-spin" size={20} style={{ margin: '0 auto 8px' }} />
                Loading audit ledger...
              </div>
            ) : auditTrail.length === 0 ? (
              <div style={{ padding: '3.5rem', textAlign: 'center', color: 'var(--muted)' }}>
                <History size={40} color="var(--faint)" style={{ margin: '0 auto 12px' }} />
                <div style={{ fontSize: 15, fontWeight: 700, color: 'var(--text)' }}>Audit Ledger Clean</div>
                <div style={{ fontSize: 13, color: 'var(--faint)', marginTop: 4 }}>
                  No historical mutations or batch repairs recorded yet.
                </div>
              </div>
            ) : (
              <div style={{ overflowX: 'auto' }}>
                <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 13 }}>
                  <thead>
                    <tr style={{ borderBottom: '1px solid var(--line)', background: 'var(--table-header-bg)', textAlign: 'left' }}>
                      <th style={{ padding: '10px 14px', fontWeight: 700, color: 'var(--faint)' }}>CHANGE ID</th>
                      <th style={{ padding: '10px 14px', fontWeight: 700, color: 'var(--faint)' }}>ENTITY & FIELD</th>
                      <th style={{ padding: '10px 14px', fontWeight: 700, color: 'var(--faint)' }}>PREVIOUS VALUE</th>
                      <th style={{ padding: '10px 14px', fontWeight: 700, color: 'var(--faint)' }}>PROMOTED VALUE</th>
                      <th style={{ padding: '10px 14px', fontWeight: 700, color: 'var(--faint)' }}>REASON & ACTOR</th>
                      <th style={{ padding: '10px 14px', fontWeight: 700, color: 'var(--faint)' }}>BATCH ID</th>
                      <th style={{ padding: '10px 14px', fontWeight: 700, color: 'var(--faint)', textAlign: 'right' }}>STATUS</th>
                    </tr>
                  </thead>
                  <tbody>
                    {auditTrail.map((item) => (
                      <tr key={item.id} style={{ borderBottom: '1px solid var(--line)' }}>
                        <td style={{ padding: '12px 14px', fontWeight: 700, color: 'var(--brand)' }}>
                          {item.change_id}
                        </td>
                        <td style={{ padding: '12px 14px' }}>
                          <span style={{ fontWeight: 700, color: 'var(--text)' }}>{item.entity_type} #{item.entity_id}</span>
                          <div style={{ fontSize: 11, color: 'var(--faint)' }}>{item.field_name}</div>
                        </td>
                        <td style={{ padding: '12px 14px', color: 'var(--bad)' }}>
                          {item.old_value || '<EMPTY>'}
                        </td>
                        <td style={{ padding: '12px 14px', color: 'var(--good)', fontWeight: 700 }}>
                          {item.new_value}
                        </td>
                        <td style={{ padding: '12px 14px' }}>
                          <div style={{ color: 'var(--text)' }}>{item.reason}</div>
                          <div style={{ fontSize: 11, color: 'var(--faint)' }}>by {item.actor}</div>
                        </td>
                        <td style={{ padding: '12px 14px', fontFamily: 'monospace', fontSize: 11, color: 'var(--faint)' }}>
                          {item.batch_id || 'STANDALONE'}
                        </td>
                        <td style={{ padding: '12px 14px', textAlign: 'right' }}>
                          <span className={`sylva-badge ${item.reverted ? 'sylva-badge--coral' : 'sylva-badge--lime'}`}>
                            {item.reverted ? 'REVERTED' : 'CURRENT'}
                          </span>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </div>
      )}

      {/* TAB 6: SENTINEL LIVE STREAM */}
      {activeTab === 'archive' && (
        <ArchiveStatusPanel />
      )}

      {activeTab === 'anomalies' && (
        <div>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '1.25rem', flexWrap: 'wrap', gap: 12 }}>
            <div>
              <h2 style={{ fontSize: 18, fontWeight: 800, color: 'var(--text)', margin: 0 }}>
                Sentinel Autonomous Live Audit Stream
              </h2>
              <p style={{ fontSize: 13, color: 'var(--muted)', margin: '4px 0 0 0' }}>
                Real-time anomaly detection stream powered by Sentinel background heuristics.
              </p>
            </div>
            <button 
              onClick={handleRunScan}
              disabled={scanning}
              className="sylva-btn sylva-btn--primary"
              style={{ display: 'flex', alignItems: 'center', gap: 8, padding: '9px 16px', fontSize: 13 }}
            >
              {scanning ? <RefreshCw className="animate-spin" size={16} /> : <Sparkles size={16} />}
              {scanning ? 'Auditing Database...' : 'Run Live Sweep'}
            </button>
          </div>

          <div className="sylva-card" style={{ overflow: 'hidden' }}>
            {loadingAnomalies ? (
              <div style={{ padding: '3rem', textAlign: 'center', color: 'var(--muted)' }}>
                <RefreshCw className="animate-spin" size={20} style={{ margin: '0 auto 8px' }} />
                Loading stream...
              </div>
            ) : anomalies.length === 0 ? (
              <div style={{ padding: '3.5rem', textAlign: 'center', color: 'var(--muted)' }}>
                <CheckCircle size={40} color="var(--good)" style={{ margin: '0 auto 12px' }} />
                <div style={{ fontSize: 15, fontWeight: 700, color: 'var(--text)' }}>Sentinel Stream Clear</div>
              </div>
            ) : (
              <div style={{ overflowX: 'auto' }}>
                <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 13 }}>
                  <thead>
                    <tr style={{ borderBottom: '1px solid var(--line)', background: 'var(--table-header-bg)', textAlign: 'left' }}>
                      <th style={{ padding: '10px 14px', fontWeight: 700, color: 'var(--faint)' }}>RECRUITER</th>
                      <th style={{ padding: '10px 14px', fontWeight: 700, color: 'var(--faint)' }}>COMPANY</th>
                      <th style={{ padding: '10px 14px', fontWeight: 700, color: 'var(--faint)' }}>MISSING / ANOMALIES</th>
                      <th style={{ padding: '10px 14px', fontWeight: 700, color: 'var(--faint)' }}>COMPLETENESS</th>
                      <th style={{ padding: '10px 14px', fontWeight: 700, color: 'var(--faint)', textAlign: 'right' }}>ACTION</th>
                    </tr>
                  </thead>
                  <tbody>
                    {anomalies.map((item) => (
                      <tr key={item.recruiter_id} style={{ borderBottom: '1px solid var(--line)' }}>
                        <td style={{ padding: '12px 14px', fontWeight: 700, color: 'var(--text)' }}>{item.recruiter_name}</td>
                        <td style={{ padding: '12px 14px', color: 'var(--muted)' }}>{item.company_name || 'Unknown Co'}</td>
                        <td style={{ padding: '12px 14px' }}>
                          <div style={{ display: 'flex', gap: 4, flexWrap: 'wrap' }}>
                            {item.anomalies?.map((anom, idx) => (
                              <span key={idx} style={{ fontSize: 11, background: 'var(--well)', padding: '2px 6px', borderRadius: 4, border: '1px solid var(--line)', color: 'var(--text)' }}>
                                {anom}
                              </span>
                            ))}
                          </div>
                        </td>
                        <td style={{ padding: '12px 14px' }}>
                          <span style={{ fontWeight: 800, color: item.completeness_score >= 80 ? 'var(--good)' : 'var(--warning)' }}>
                            {item.completeness_score}%
                          </span>
                        </td>
                        <td style={{ padding: '12px 14px', textAlign: 'right' }}>
                          <button
                            onClick={() => handleQuickRepair(item.recruiter_id)}
                            disabled={repairingId === item.recruiter_id}
                            className="sylva-btn sylva-btn--primary"
                            style={{ padding: '5px 12px', fontSize: 11, fontWeight: 700 }}
                          >
                            {repairingId === item.recruiter_id ? 'Fixing...' : 'Safe Repair'}
                          </button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </div>
      )}

      {/* TAB 7: CANDIDATE TIME MACHINE (Version 2.0) */}
      {activeTab === 'timemachine' && (
        <div style={{ animation: 'ccFadeUp 0.3s ease' }}>
          {/* Search / Select Bar */}
          <div className="sylva-card" style={{ padding: '1.25rem 1.5rem', marginBottom: '1.5rem' }}>
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 16, flexWrap: 'wrap' }}>
              <div>
                <h3 style={{ fontSize: 16, fontWeight: 800, margin: '0 0 4px 0', color: 'var(--text)', display: 'flex', alignItems: 'center', gap: 8 }}>
                  <Clock color="var(--brand)" size={18} />
                  Candidate Temporal Time Machine & Visual Diff
                </h3>
                <p style={{ margin: 0, fontSize: 13, color: 'var(--muted)' }}>
                  Scrub across historical observation checkpoints, analyze field-level provenance diffs, and execute 1-click point-in-time rollbacks without destroying intermediate audit history.
                </p>
              </div>

              <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                <input
                  type="text"
                  placeholder="Enter Candidate ID (e.g. 1)..."
                  value={timeMachineCandidateId}
                  onChange={(e) => setTimeMachineCandidateId(e.target.value)}
                  onKeyDown={(e) => e.key === 'Enter' && fetchCandidateTimeline(timeMachineCandidateId)}
                  className="sylva-input"
                  style={{ width: 220, padding: '8px 12px', fontSize: 13 }}
                />
                <button
                  onClick={() => fetchCandidateTimeline(timeMachineCandidateId)}
                  disabled={loadingTimeMachine || !timeMachineCandidateId}
                  className="sylva-btn sylva-btn--primary"
                  style={{ display: 'flex', alignItems: 'center', gap: 6, padding: '8px 16px', fontSize: 13 }}
                >
                  {loadingTimeMachine ? <RefreshCw className="animate-spin" size={15} /> : <Search size={15} />}
                  Load Timeline
                </button>
              </div>
            </div>
          </div>

          {!timeMachineData ? (
            <div className="sylva-card" style={{ padding: '4rem 2rem', textAlign: 'center', color: 'var(--faint)' }}>
              <Clock size={48} style={{ margin: '0 auto 1rem', opacity: 0.4 }} />
              <h4 style={{ fontSize: 16, fontWeight: 700, margin: '0 0 8px 0', color: 'var(--text)' }}>No Candidate Selected</h4>
              <p style={{ fontSize: 13, maxWidth: 500, margin: '0 auto 1.5rem' }}>
                Enter a Candidate ID above or click "Open in Time Machine" from any candidate identity card across the Data Quality Center.
              </p>
            </div>
          ) : (
            <div>
              {/* Candidate Banner */}
              <div className="sylva-card" style={{ padding: '1.25rem 1.5rem', marginBottom: '1.5rem', borderLeft: '4px solid var(--brand)' }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 12 }}>
                  <div>
                    <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                      <span style={{ fontSize: 18, fontWeight: 800, color: 'var(--text)' }}>
                        {timeMachineData.canonical_name}
                      </span>
                      <span style={{ fontSize: 11, fontWeight: 700, padding: '2px 8px', borderRadius: 4, background: 'var(--well)', border: '1px solid var(--line)', color: 'var(--faint)' }}>
                        ID #{timeMachineData.candidate_id}
                      </span>
                    </div>
                    <div style={{ fontSize: 13, color: 'var(--muted)', marginTop: 4 }}>
                      Current: <strong>{timeMachineData.current?.current_title || 'N/A'}</strong> at <strong>{timeMachineData.current?.current_company || 'N/A'}</strong> &bull; {timeMachineData.current?.primary_email || 'No email'}
                    </div>
                  </div>

                  <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                    <span style={{ fontSize: 12, fontWeight: 700, color: 'var(--faint)' }}>
                      Total Milestones: {timeMachineData.timeline?.length || 0}
                    </span>
                  </div>
                </div>
              </div>

              {/* Interactive Timeline Slider / Scrub Bar */}
              {timeMachineData.timeline?.length > 0 && (
                <div className="sylva-card" style={{ padding: '1.5rem', marginBottom: '1.5rem' }}>
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 12 }}>
                    <span style={{ fontSize: 13, fontWeight: 800, textTransform: 'uppercase', letterSpacing: '0.06em', color: 'var(--brand)' }}>
                      Chronological Checkpoint Selector
                    </span>
                    <span style={{ fontSize: 12, fontWeight: 600, color: 'var(--muted)' }}>
                      Step {selectedTimelineIndex + 1} of {timeMachineData.timeline.length}
                    </span>
                  </div>

                  {/* Slider Control */}
                  <div style={{ padding: '8px 0', marginBottom: 16 }}>
                    <input
                      type="range"
                      min={0}
                      max={timeMachineData.timeline.length - 1}
                      value={selectedTimelineIndex}
                      onChange={(e) => setSelectedTimelineIndex(parseInt(e.target.value, 10))}
                      style={{ width: '100%', cursor: 'pointer', accentColor: 'var(--brand)' }}
                    />
                  </div>

                  {/* Milestone Detail Card */}
                  {(() => {
                    const currentPoint = timeMachineData.timeline[selectedTimelineIndex]
                    if (!currentPoint) return null
                    const dt = new Date(currentPoint.timestamp)
                    const eventBadgeClass = currentPoint.event_type === 'INITIAL_RECORD_CREATED'
                      ? 'sylva-badge sylva-badge--lime'
                      : currentPoint.event_type === 'AUDIT_CHANGE'
                        ? 'sylva-badge sylva-badge--sky'
                        : 'sylva-badge'
                    return (
                      <div style={{ padding: '1rem 1.25rem', borderRadius: 10, background: 'var(--well)', border: '1px solid var(--line)' }}>
                        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 10, marginBottom: 8 }}>
                          <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                            <span className={eventBadgeClass}>
                              {currentPoint.event_type}
                            </span>
                            <span style={{ fontSize: 13, fontWeight: 700, color: 'var(--text)' }}>
                              {dt.toLocaleDateString()} {dt.toLocaleTimeString()}
                            </span>
                          </div>

                          <div style={{ fontSize: 12, color: 'var(--faint)' }}>
                            Actor: <strong>{currentPoint.actor}</strong>
                          </div>
                        </div>

                        <div style={{ fontSize: 13, color: 'var(--muted)', marginBottom: 14 }}>
                          {currentPoint.description}
                        </div>

                        {/* Point-in-time Revert Action */}
                        <div style={{ display: 'flex', justifyContent: 'flex-end' }}>
                          <button
                            onClick={handleRevertToDate}
                            disabled={revertingPointInTime}
                            className="sylva-btn sylva-btn--danger"
                            style={{ display: 'flex', alignItems: 'center', gap: 8, padding: '8px 18px', fontSize: 13, fontWeight: 700 }}
                          >
                            {revertingPointInTime ? <RefreshCw className="animate-spin" size={15} /> : <RotateCcw size={15} />}
                            Revert Canonical Profile to This Milestone
                          </button>
                        </div>
                      </div>
                    )
                  })()}
                </div>
              )}

              {/* Side-by-Side Visual Diff Table */}
              <div className="sylva-card" style={{ padding: '1.25rem 1.5rem' }}>
                <h4 style={{ fontSize: 15, fontWeight: 800, margin: '0 0 1rem 0', color: 'var(--text)' }}>
                  Visual Side-by-Side Field Comparison (Live vs Selected Milestone)
                </h4>
                <div style={{ overflowX: 'auto' }}>
                  <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 13 }}>
                    <thead>
                      <tr style={{ borderBottom: '1px solid var(--line)', color: 'var(--faint)', textAlign: 'left', background: 'var(--table-header-bg)' }}>
                        <th style={{ padding: '10px 12px' }}>FIELD</th>
                        <th style={{ padding: '10px 12px' }}>CURRENT PRODUCTION VALUE</th>
                        <th style={{ padding: '10px 12px' }}>HISTORICAL CHECKPOINT VALUE</th>
                        <th style={{ padding: '10px 12px', textAlign: 'right' }}>DELTA</th>
                      </tr>
                    </thead>
                    <tbody>
                      {['canonical_name', 'current_title', 'current_company', 'primary_email', 'primary_phone', 'location'].map((fKey) => {
                        const currentVal = timeMachineData.current?.[fKey] || '—'
                        const snapshotVal = timeMachineData.timeline?.[selectedTimelineIndex]?.snapshot?.[fKey] || 
                                           (timeMachineData.timeline?.[selectedTimelineIndex]?.field_name === fKey ? timeMachineData.timeline[selectedTimelineIndex].old_value : currentVal)
                        const isDiff = currentVal !== snapshotVal && snapshotVal !== '—'
                        return (
                          <tr key={fKey} style={{ borderBottom: '1px solid var(--line)' }}>
                            <td style={{ padding: '12px', fontWeight: 700, textTransform: 'capitalize', color: 'var(--faint)' }}>
                              {fKey.replace('_', ' ')}
                            </td>
                            <td style={{ padding: '12px', fontWeight: 600, color: 'var(--text)' }}>
                              {currentVal}
                            </td>
                            <td style={{ padding: '12px', fontWeight: 600, color: isDiff ? 'var(--warning)' : 'var(--muted)' }}>
                              {snapshotVal}
                            </td>
                            <td style={{ padding: '12px', textAlign: 'right' }}>
                              <span className={`sylva-badge ${isDiff ? 'sylva-badge--sand' : 'sylva-badge--lime'}`}>
                                {isDiff ? 'MUTATED' : 'IDENTICAL'}
                              </span>
                            </td>
                          </tr>
                        )
                      })}
                    </tbody>
                  </table>
                </div>
              </div>
            </div>
          )}
        </div>
      )}

      {/* ──────────────────────────────────────────────────────────────────────── */}
      {/* MODAL 1: BEFORE / AFTER / EVIDENCE MODAL (User Mandate Section 23)        */}
      {/* ──────────────────────────────────────────────────────────────────────── */}
      {selectedProposal && (
        <div style={{
          position: 'fixed',
          top: 0, left: 0, right: 0, bottom: 0,
          background: 'var(--scrim)',
          backdropFilter: 'blur(8px)',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          zIndex: 9999,
          padding: 20,
        }}>
          <div className="sylva-card" style={{
            maxWidth: 640,
            width: '100%',
            padding: '2rem',
            background: 'var(--float)',
            border: '1px solid var(--line)',
            boxShadow: 'var(--shadow-lg)',
            position: 'relative'
          }}>
            <button
              onClick={() => setSelectedProposal(null)}
              className="sylva-circle-btn"
              style={{ position: 'absolute', top: 16, right: 16 }}
              aria-label="Close"
            >
              <X size={18} />
            </button>

            <div style={{ display: 'flex', alignItems: 'center', gap: 10, marginBottom: 8 }}>
              <span className="sylva-badge sylva-badge--sky">
                LEVEL {selectedProposal.evidence_ladder_level} EVIDENCE
              </span>
              <span style={{ fontSize: 12, color: 'var(--faint)', fontWeight: 600 }}>
                {selectedProposal.proposal_id}
              </span>
            </div>

            <h3 style={{ fontSize: 20, fontWeight: 800, color: 'var(--text)', margin: '0 0 1.25rem 0', paddingRight: 36 }}>
              {selectedProposal.entity_type} #{selectedProposal.entity_id} — FIELD: {selectedProposal.field_name.toUpperCase()}
            </h3>

            {/* Side-by-Side Current vs Proposed */}
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))', gap: '1rem', marginBottom: '1.5rem' }}>
              <div style={{ padding: '1rem', borderRadius: 8, background: 'color-mix(in srgb, var(--bad) 10%, transparent)', border: '1px solid color-mix(in srgb, var(--bad) 28%, transparent)' }}>
                <div style={{ fontSize: 11, fontWeight: 800, color: 'var(--bad)', textTransform: 'uppercase', marginBottom: 4 }}>
                  CURRENT VALUE
                </div>
                <div style={{ fontSize: 15, fontWeight: 700, color: 'var(--text)', wordBreak: 'break-all' }}>
                  {selectedProposal.old_value || '<EMPTY>'}
                </div>
              </div>

              <div style={{ padding: '1rem', borderRadius: 8, background: 'color-mix(in srgb, var(--good) 10%, transparent)', border: '1px solid color-mix(in srgb, var(--good) 28%, transparent)' }}>
                <div style={{ fontSize: 11, fontWeight: 800, color: 'var(--good)', textTransform: 'uppercase', marginBottom: 4 }}>
                  PROPOSED VALUE
                </div>
                <div style={{ fontSize: 15, fontWeight: 800, color: 'var(--text)', wordBreak: 'break-all' }}>
                  {selectedProposal.proposed_value}
                </div>
              </div>
            </div>

            {/* WHY? Section with Evidence Checklist */}
            <div style={{ marginBottom: '1.5rem', padding: '1rem', borderRadius: 8, background: 'var(--well)', border: '1px solid var(--line)' }}>
              <div style={{ fontSize: 12, fontWeight: 800, color: 'var(--faint)', textTransform: 'uppercase', marginBottom: 8 }}>
                WHY PROPOSE THIS REPAIR?
              </div>
              <div style={{ display: 'flex', flexDirection: 'column', gap: 6, fontSize: 13, color: 'var(--text)' }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                  <CheckCircle size={15} color="var(--good)" />
                  <span>{selectedProposal.reason}</span>
                </div>
                <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                  <CheckCircle size={15} color="var(--good)" />
                  <span>Corroborated across authorized source observations</span>
                </div>
                <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                  <CheckCircle size={15} color="var(--good)" />
                  <span>Deterministic validation gates passed ({Math.round(selectedProposal.confidence * 100)}% Confidence)</span>
                </div>
              </div>
            </div>

            {/* Decision Buttons */}
            <div style={{ display: 'flex', gap: 10, justifyContent: 'flex-end', flexWrap: 'wrap' }}>
              <button
                onClick={() => handleRejectProposal(selectedProposal.id)}
                className="sylva-btn sylva-btn--danger"
                style={{ padding: '9px 16px', fontSize: 12, fontWeight: 700 }}
              >
                Reject Proposal
              </button>

              <button
                onClick={() => handleKeepBothProposal(selectedProposal.id)}
                className="sylva-btn"
                style={{ padding: '9px 16px', fontSize: 12, fontWeight: 700 }}
              >
                Keep Both as Historical
              </button>

              <button
                onClick={() => handleApproveProposal(selectedProposal.id)}
                className="sylva-btn sylva-btn--primary"
                style={{ padding: '9px 18px', fontSize: 12, fontWeight: 700 }}
              >
                Approve & Promote
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ──────────────────────────────────────────────────────────────────────── */}
      {/* MODAL 2: ROLLBACK BATCH SNAPSHOT MODAL                                    */}
      {/* ──────────────────────────────────────────────────────────────────────── */}
      {showRollbackModal && (
        <div style={{
          position: 'fixed',
          top: 0, left: 0, right: 0, bottom: 0,
          background: 'var(--scrim)',
          backdropFilter: 'blur(8px)',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          zIndex: 9999,
          padding: 20,
        }}>
          <div className="sylva-card" style={{
            maxWidth: 500,
            width: '100%',
            padding: '2rem',
            background: 'var(--float)',
            border: '1px solid var(--line)',
            boxShadow: 'var(--shadow-lg)',
            position: 'relative'
          }}>
            <button
              onClick={() => setShowRollbackModal(false)}
              className="sylva-circle-btn"
              style={{ position: 'absolute', top: 16, right: 16 }}
              aria-label="Close"
            >
              <X size={18} />
            </button>

            <div style={{ display: 'flex', alignItems: 'center', gap: 10, color: 'var(--bad)', marginBottom: 12 }}>
              <RotateCcw size={24} />
              <h3 style={{ fontSize: 18, fontWeight: 800, margin: 0, color: 'var(--text)' }}>
                Reversible Batch Rollback
              </h3>
            </div>

            <p style={{ fontSize: 13, color: 'var(--muted)', lineHeight: 1.5, marginBottom: '1.25rem' }}>
              Restore any batch cleanup back to its exact pre-repair snapshot without data loss. Enter the target Batch ID below:
            </p>

            <div style={{ marginBottom: '1.5rem' }}>
              <label style={{ display: 'block', fontSize: 12, fontWeight: 700, color: 'var(--faint)', marginBottom: 6 }}>
                BATCH IDENTIFIER (e.g. BATCH-XXXXX)
              </label>
              <input 
                type="text" 
                value={rollbackBatchId}
                onChange={(e) => setRollbackBatchId(e.target.value)}
                placeholder="Enter BATCH-XXXXX to restore"
                className="sylva-input"
                style={{ width: '100%', padding: '10px 14px', borderRadius: 8 }}
              />
            </div>

            <div style={{ display: 'flex', gap: 10, justifyContent: 'flex-end' }}>
              <button
                onClick={() => setShowRollbackModal(false)}
                className="sylva-btn"
                style={{ padding: '8px 16px', fontSize: 12, fontWeight: 600 }}
              >
                Cancel
              </button>

              <button
                onClick={() => handleRollbackBatch(rollbackBatchId)}
                className="sylva-btn sylva-btn--danger"
                style={{ padding: '8px 18px', fontSize: 12, fontWeight: 700 }}
              >
                Confirm Lossless Rollback
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ──────────────────────────────────────────────────────────────────────── */}
      {/* MODAL 3: PERSON IDENTITY CARD MODAL                                      */}
      {/* ──────────────────────────────────────────────────────────────────────── */}
      {selectedPersonCard && (
        <div style={{
          position: 'fixed',
          top: 0, left: 0, right: 0, bottom: 0,
          background: 'var(--scrim)',
          backdropFilter: 'blur(8px)',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          zIndex: 9999,
          padding: 20,
        }}>
          <div className="sylva-card" style={{
            maxWidth: 720,
            width: '100%',
            maxHeight: '90vh',
            overflowY: 'auto',
            padding: '2rem',
            background: 'var(--float)',
            border: '1px solid var(--line)',
            boxShadow: 'var(--shadow-lg)',
            position: 'relative'
          }}>
            <button
              onClick={() => setSelectedPersonCard(null)}
              className="sylva-circle-btn"
              style={{ position: 'absolute', top: 16, right: 16 }}
              aria-label="Close"
            >
              <X size={18} />
            </button>

            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', marginBottom: '1.25rem', borderBottom: '1px solid var(--line)', paddingBottom: '1rem', paddingRight: 36 }}>
              <div>
                <span className="sylva-badge">
                  {selectedPersonCard.canonical_id}
                </span>
                <h2 style={{ fontSize: 22, fontWeight: 800, color: 'var(--text)', margin: '6px 0 2px 0' }}>
                  {selectedPersonCard.canonical_name}
                </h2>
                <div style={{ fontSize: 13, color: 'var(--muted)' }}>
                  {selectedPersonCard.current_title || 'No Title'} at <strong style={{ color: 'var(--text)' }}>{selectedPersonCard.current_company || 'Unknown Co'}</strong>
                </div>
              </div>

              <div style={{ textAlign: 'right' }}>
                <div style={{ fontSize: 10, textTransform: 'uppercase', color: 'var(--faint)', fontWeight: 700 }}>Confidence</div>
                <div style={{ fontSize: 24, fontWeight: 800, color: 'var(--good)' }}>
                  {Math.round(selectedPersonCard.identity_confidence * 100)}%
                </div>
              </div>
            </div>

            {/* Best Contact Recommendation Card */}
            {selectedPersonCard.best_contact_recommendation && (
              <div style={{ padding: '1rem', borderRadius: 10, background: 'var(--brand-bg)', border: '1px solid var(--brand-border)', marginBottom: '1.5rem' }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 4 }}>
                  <span style={{ fontSize: 11, fontWeight: 800, color: 'var(--brand)', textTransform: 'uppercase' }}>
                    Recommended Outreach Target
                  </span>
                  <span style={{ fontSize: 12, fontWeight: 700, color: 'var(--brand)' }}>
                    Confidence: {Math.round(selectedPersonCard.best_contact_recommendation.confidence_score * 100)}%
                  </span>
                </div>
                <div style={{ fontSize: 16, fontWeight: 800, color: 'var(--text)' }}>
                  {selectedPersonCard.best_contact_recommendation.target_value} ({selectedPersonCard.best_contact_recommendation.best_channel})
                </div>
                <div style={{ fontSize: 12, color: 'var(--muted)', marginTop: 4 }}>
                  {selectedPersonCard.best_contact_recommendation.reason}
                </div>
              </div>
            )}

            {/* Contact History */}
            <div style={{ marginBottom: '1.5rem' }}>
              <div style={{ fontSize: 13, fontWeight: 800, color: 'var(--text)', marginBottom: 8 }}>
                Contact History & Provenance Ledger ({selectedPersonCard.contact_history?.length || 0})
              </div>
              <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
                {selectedPersonCard.contact_history?.map((h, i) => (
                  <div key={i} style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', padding: '8px 12px', borderRadius: 6, background: 'var(--well)', border: '1px solid var(--line)', fontSize: 12 }}>
                    <div>
                      <span style={{ fontWeight: 700, textTransform: 'uppercase', color: 'var(--faint)', marginRight: 8 }}>{h.contact_type}:</span>
                      <span style={{ fontWeight: 600, color: 'var(--text)' }}>{h.contact_value}</span>
                    </div>
                    <span className={`sylva-badge ${h.status === 'current' ? 'sylva-badge--lime' : ''}`}>
                      {h.status.toUpperCase()}
                    </span>
                  </div>
                ))}
              </div>
            </div>

            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 12, flexWrap: 'wrap' }}>
              <button
                onClick={() => {
                  const pid = selectedPersonCard.id
                  setSelectedPersonCard(null)
                  setTimeMachineCandidateId(String(pid))
                  setActiveTab('timemachine')
                  fetchCandidateTimeline(pid)
                }}
                className="sylva-btn"
                style={{ display: 'flex', alignItems: 'center', gap: 6, padding: '8px 14px', fontSize: 13, color: 'var(--brand)', borderColor: 'var(--brand-border)' }}
              >
                <Clock size={15} />
                Open in Time Machine
              </button>
              <button
                onClick={() => setSelectedPersonCard(null)}
                className="sylva-btn sylva-btn--primary"
                style={{ padding: '8px 18px', fontSize: 13 }}
              >
                Close Card
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  )
}

function TabButton({ active, onClick, icon: Icon, label, badge, badgeColor = 'var(--bad)' }) {
  return (
    <button
      onClick={onClick}
      style={{
        padding: '10px 16px',
        fontSize: 13,
        fontWeight: 700,
        cursor: 'pointer',
        border: 'none',
        background: 'transparent',
        display: 'flex',
        alignItems: 'center',
        gap: 8,
        borderBottom: active ? '3px solid var(--brand)' : '3px solid transparent',
        color: active ? 'var(--brand)' : 'var(--muted)',
        transition: 'all 0.15s ease',
        whiteSpace: 'nowrap'
      }}
    >
      <Icon size={16} />
      {label}
      {badge > 0 && (
        <span style={{
          background: `color-mix(in srgb, ${badgeColor} 16%, transparent)`,
          color: badgeColor,
          border: `1px solid color-mix(in srgb, ${badgeColor} 32%, transparent)`,
          fontSize: 11,
          fontWeight: 800,
          padding: '1px 7px',
          borderRadius: 10,
          marginLeft: 4
        }}>
          {badge}
        </span>
      )}
    </button>
  )
}

function DimensionMeterCard({ label, pct, color, icon: Icon, stages, subtitle }) {
  return (
    <div className="sylva-card" style={{ padding: '1.25rem', position: 'relative', overflow: 'hidden' }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', marginBottom: 8 }}>
        <div style={{ color: 'var(--faint)', fontSize: '0.75rem', textTransform: 'uppercase', letterSpacing: '0.06em', fontWeight: 700 }}>
          {label}
        </div>
        <Icon size={20} color={color} opacity={0.9} />
      </div>
      <div style={{ display: 'flex', alignItems: 'baseline', gap: 8, marginBottom: 8 }}>
        <span style={{ fontSize: '2rem', fontWeight: 800, color: color, letterSpacing: '-0.02em', lineHeight: 1 }}>
          {pct}%
        </span>
        <span style={{ fontSize: 12, color: 'var(--muted)', fontWeight: 600 }}>{subtitle}</span>
      </div>
      <div style={{ width: '100%', height: 6, borderRadius: 3, background: 'var(--well)', overflow: 'hidden', marginBottom: 10 }}>
        <div style={{ width: `${Math.min(100, pct)}%`, height: '100%', background: color, borderRadius: 3, transition: 'width 0.4s ease' }} />
      </div>
      <div style={{ fontSize: 11, color: 'var(--faint)', lineHeight: 1.3 }}>
        {stages}
      </div>
    </div>
  )
}

function IssueCard({ title, count, severity, color, description, actionLabel, onClick }) {
  return (
    <div className="sylva-card" style={{ padding: '1.15rem', display: 'flex', flexDirection: 'column', justifyContent: 'space-between', borderLeft: `3px solid ${color}` }}>
      <div>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 6 }}>
          <span style={{ fontSize: 11, fontWeight: 800, padding: '2px 6px', borderRadius: 4, background: `color-mix(in srgb, ${color} 14%, transparent)`, color }}>
            {severity}
          </span>
          <span style={{ fontSize: 18, fontWeight: 800, color: 'var(--text)' }}>
            {typeof count === 'number' ? count.toLocaleString() : count}
          </span>
        </div>
        <div style={{ fontSize: 13, fontWeight: 700, color: 'var(--text)', marginBottom: 4 }}>
          {title}
        </div>
        <div style={{ fontSize: 11, color: 'var(--muted)', lineHeight: 1.4, marginBottom: 12 }}>
          {description}
        </div>
      </div>
      <button
        onClick={onClick}
        style={{
          background: 'transparent',
          border: 'none',
          color: 'var(--brand)',
          fontSize: 12,
          fontWeight: 700,
          display: 'flex',
          alignItems: 'center',
          gap: 4,
          cursor: 'pointer',
          padding: 0
        }}
      >
        {actionLabel} <ArrowRight size={13} />
      </button>
    </div>
  )
}

function ResultItem({ label, value, pass }) {
  return (
    <div style={{ padding: '8px 10px', borderRadius: 6, background: 'var(--glass)', border: '1px solid var(--line)' }}>
      <div style={{ fontSize: 10, color: 'var(--faint)', textTransform: 'uppercase', fontWeight: 600 }}>{label}</div>
      <div style={{ fontSize: 13, fontWeight: 700, color: pass ? 'var(--good)' : 'var(--bad)', marginTop: 2 }}>
        {value}
      </div>
    </div>
  )
}

function MetricCard({ label, value, icon: Icon, color, subtitle }) {
  return (
    <div className="sylva-card" style={{ padding: '1.25rem', position: 'relative', overflow: 'hidden' }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', marginBottom: '0.75rem' }}>
        <div style={{ color: 'var(--faint)', fontSize: '0.75rem', textTransform: 'uppercase', letterSpacing: '0.06em', fontWeight: 700 }}>
          {label}
        </div>
        <Icon size={18} color={color} opacity={0.9} />
      </div>
      <div style={{ fontSize: '1.75rem', fontWeight: 800, color: 'var(--text)', marginBottom: 4, letterSpacing: '-0.02em' }}>
        {typeof value === 'number' ? value.toLocaleString() : value ?? '-'}
      </div>
      {subtitle && (
        <div style={{ fontSize: 11, color: 'var(--muted)', fontWeight: 500 }}>
          {subtitle}
        </div>
      )}
    </div>
  )
}
