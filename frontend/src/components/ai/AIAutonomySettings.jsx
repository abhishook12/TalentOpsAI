import React, { useState, useEffect } from 'react'
import { toast } from 'react-hot-toast'
import { Shield, Check } from 'lucide-react'
import api from '../../services/api'
import EvidenceBadge from './EvidenceBadge'
import { SylvaCard, SylvaButton } from '../sylva'

/**
 * AI Autonomy Controls & Governance Console
 */
export default function AIAutonomySettings() {
  const [autonomyLevel, setAutonomyLevel] = useState(3)
  const [permissions, setPermissions] = useState({
    read: true,
    analyze: true,
    propose: true,
    write: false,
    enrich: false,
    export: true,
    message: false,
  })
  const [auditLogs, setAuditLogs] = useState([])
  const [loading, setLoading] = useState(true)
  const [saving, setSaving] = useState(false)

  const AUTONOMY_LEVELS = [
    {
      level: 1,
      title: 'Level 1: Advisory / Assist',
      desc: 'AI provides suggestions and insights only. All candidate modifications, searches, and workflows require 100% manual execution.',
    },
    {
      level: 2,
      title: 'Level 2: Co-Pilot / Prepare',
      desc: 'AI prepares candidate shortlists, drafts outreach templates, and flags duplicates. Requires manual button click to stage or execute.',
    },
    {
      level: 3,
      title: 'Level 3: Supervised / Execute with Approval (Default)',
      desc: 'AI autonomously stages batch actions, enriches records, and identifies data repairs, presenting a Safety Gate diff preview before human sign-off.',
    },
    {
      level: 4,
      title: 'Level 4: High Autonomy / Bounded',
      desc: 'AI autonomously executes non-destructive operations (e.g. data hygiene, auto-merging high-confidence duplicates) within policy bounds.',
    },
  ]

  useEffect(() => {
    const fetchData = async () => {
      try {
        setLoading(true)
        const [prefRes, logRes] = await Promise.all([
          api.get('/ai/preferences'),
          api.get('/ai/audit-logs?limit=15'),
        ])
        if (prefRes.data) {
          setAutonomyLevel(prefRes.data.autonomy_level || 3)
          if (prefRes.data.permissions) setPermissions(prefRes.data.permissions)
        }
        if (logRes.data?.logs) {
          setAuditLogs(logRes.data.logs)
        }
      } catch (err) {
        console.error('Failed to load AI autonomy settings:', err)
      } finally {
        setLoading(false)
      }
    }
    fetchData()
  }, [])

  const handleSave = async () => {
    try {
      setSaving(true)
      await api.post('/ai/preferences', {
        autonomy_level: autonomyLevel,
        permissions,
      })
      toast.success('AI Governance policy saved successfully!')
    } catch (err) {
      console.error('Save preferences error:', err)
      toast.error('Failed to save governance settings.')
    } finally {
      setSaving(false)
    }
  }

  const togglePermission = (key) => {
    setPermissions((prev) => ({ ...prev, [key]: !prev[key] }))
  }

  return (
    <SylvaCard
      title={
        <span style={{ display: 'inline-flex', alignItems: 'center', gap: 8 }}>
          <Shield size={16} style={{ color: 'var(--tone-lime-ink)' }} />
          <span>Autonomy Policy & Agent Permission Matrix</span>
          <EvidenceBadge status="VERIFIED" confidence={1.0} size="sm" />
        </span>
      }
      subtitle="Configure machine agency boundaries in accordance with NIST Trustworthy AI and EU AI Act standards."
      actions={
        <SylvaButton type="button" variant="primary" size="sm" onClick={handleSave} loading={saving}>
          {saving ? 'Saving...' : 'Save Policy'}
        </SylvaButton>
      }
    >
      <div style={{ display: 'flex', flexDirection: 'column', gap: 22 }}>
        <div>
          <div style={{ fontSize: 11.5, fontWeight: 700, textTransform: 'uppercase', color: 'var(--text-muted)', marginBottom: 10, letterSpacing: '0.05em' }}>
            Platform Autonomy Level
          </div>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(210px, 1fr))', gap: 10 }}>
            {AUTONOMY_LEVELS.map((al) => {
              const isSelected = autonomyLevel === al.level
              return (
                <div
                  key={al.level}
                  onClick={() => setAutonomyLevel(al.level)}
                  style={{
                    background: isSelected ? 'var(--tone-lime-bg)' : 'var(--bg-elevated)',
                    border: `1px solid ${isSelected ? 'var(--accent)' : 'var(--card-border)'}`,
                    borderRadius: 'var(--radius-sm)',
                    padding: 14,
                    cursor: 'pointer',
                    display: 'flex',
                    flexDirection: 'column',
                    gap: 6,
                    transition: 'all 160ms ease',
                  }}
                >
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 6 }}>
                    <span style={{ fontSize: 12.5, fontWeight: 700, color: isSelected ? 'var(--tone-lime-ink)' : 'var(--text-primary)' }}>
                      {al.title}
                    </span>
                    {isSelected && <Check size={14} style={{ color: 'var(--tone-lime-ink)', flexShrink: 0 }} />}
                  </div>
                  <div style={{ fontSize: 11.5, color: 'var(--text-secondary)', lineHeight: 1.45 }}>
                    {al.desc}
                  </div>
                </div>
              )
            })}
          </div>
        </div>

        <div>
          <div style={{ fontSize: 11.5, fontWeight: 700, textTransform: 'uppercase', color: 'var(--text-muted)', marginBottom: 10, letterSpacing: '0.05em' }}>
            Granular Agent Action Permissions
          </div>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(210px, 1fr))', gap: 10 }}>
            {[
              { key: 'read', label: 'Read & Parse Data', desc: 'Allow AI to read talent & company records' },
              { key: 'analyze', label: 'Analyze & Score', desc: 'Allow score decomposition and ranking' },
              { key: 'propose', label: 'Propose Shortlists', desc: 'Allow generating recommendations' },
              { key: 'write', label: 'Direct Database Writes', desc: 'Allow writing changes without confirmation' },
              { key: 'enrich', label: 'Auto-Enrich Contacts', desc: 'Allow background data doctor lookups' },
              { key: 'export', label: 'Export Data', desc: 'Allow AI to export reports and CSVs' },
              { key: 'message', label: 'Autonomous Messaging', desc: 'Allow sending outreach without sign-off' },
            ].map((perm) => {
              const enabled = Boolean(permissions[perm.key])
              return (
                <div
                  key={perm.key}
                  onClick={() => togglePermission(perm.key)}
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                    gap: 10,
                    padding: '10px 14px',
                    background: 'var(--bg-elevated)',
                    border: `1px solid ${enabled ? 'color-mix(in srgb, var(--accent) 45%, transparent)' : 'var(--card-border)'}`,
                    borderRadius: 'var(--radius-sm)',
                    cursor: 'pointer',
                  }}
                >
                  <div>
                    <div style={{ fontSize: 12.5, fontWeight: 700, color: enabled ? 'var(--text-primary)' : 'var(--text-secondary)' }}>
                      {perm.label}
                    </div>
                    <div style={{ fontSize: 11, color: 'var(--text-muted)' }}>{perm.desc}</div>
                  </div>
                  <div
                    style={{
                      width: 18,
                      height: 18,
                      borderRadius: 5,
                      border: `1px solid ${enabled ? 'var(--accent)' : 'var(--card-border)'}`,
                      background: enabled ? 'var(--accent)' : 'transparent',
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'center',
                      color: 'var(--accent-ink)',
                      flexShrink: 0,
                    }}
                  >
                    {enabled && <Check size={12} />}
                  </div>
                </div>
              )
            })}
          </div>
        </div>

        <div>
          <div style={{ fontSize: 11.5, fontWeight: 700, textTransform: 'uppercase', color: 'var(--text-muted)', marginBottom: 10, letterSpacing: '0.05em' }}>
            Recent Enterprise AI Invocations & Telemetry
          </div>
          <div style={{ display: 'flex', flexDirection: 'column', gap: 6, maxHeight: 220, overflowY: 'auto' }}>
            {loading ? (
              <div style={{ fontSize: 12, color: 'var(--text-muted)', padding: 12, textAlign: 'center' }}>
                Loading governance audit logs...
              </div>
            ) : auditLogs.length === 0 ? (
              <div style={{ fontSize: 12, color: 'var(--text-muted)', padding: 12, textAlign: 'center' }}>
                No audit entries recorded yet.
              </div>
            ) : (
              auditLogs.map((log) => (
                <div
                  key={log.id}
                  style={{
                    display: 'grid',
                    gridTemplateColumns: 'repeat(auto-fit, minmax(110px, 1fr))',
                    gap: 10,
                    alignItems: 'center',
                    padding: '8px 12px',
                    background: 'var(--bg-elevated)',
                    border: '1px solid var(--card-border)',
                    borderRadius: 'var(--radius-sm)',
                    fontSize: 11.5,
                  }}
                >
                  <span style={{ color: 'var(--text-muted)' }}>{log.created_at?.slice(0, 19).replace('T', ' ')}</span>
                  <span style={{ fontWeight: 700, color: 'var(--text-primary)' }}>{log.action_type}</span>
                  <span style={{ color: 'var(--text-secondary)' }}>{log.model_name}</span>
                  <span style={{ color: 'var(--tone-sky-ink)' }}>{log.latency_ms}ms</span>
                  <span style={{ color: 'var(--text-muted)' }}>${(log.cost_usd || 0).toFixed(5)}</span>
                </div>
              ))
            )}
          </div>
        </div>
      </div>
    </SylvaCard>
  )
}
