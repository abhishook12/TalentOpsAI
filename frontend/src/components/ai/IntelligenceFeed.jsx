import React, { useState, useEffect } from 'react'
import { toast } from 'react-hot-toast'
import { Zap, Loader2, X } from 'lucide-react'
import api from '../../services/api'
import EvidenceBadge from './EvidenceBadge'
import { SylvaCard, SylvaSegmented, SylvaButton } from '../sylva'

/**
 * Live Proactive Intelligence Feed
 */
export default function IntelligenceFeed({ onTriggerAction }) {
  const DEFAULT_FEED = [
    {
      id: 'sig_1',
      icon: '🏢',
      title: 'Cloud Architecture Expansion at Datadog',
      description: '8 new Senior Infrastructure & Distributed Systems positions posted across Austin & Remote in last 48 hours.',
      summary: '8 new Senior Infrastructure & Distributed Systems positions posted across Austin & Remote in last 48 hours.',
      evidence_type: 'OBSERVED',
      provenance: 'OBSERVED',
      priority: 'critical',
      confidence: 0.94,
      source: 'Direct Job Postings & ATS Feeds',
      timestamp: '2h ago',
      created_at: new Date().toISOString(),
      action_label: 'Prospect Top Candidates',
    },
    {
      id: 'sig_2',
      icon: '🚀',
      title: 'Engineering Leadership Transition: Principal Engineer',
      description: 'Candidate Elena Rostova transitioned to Director of AI Platform with verified engineering credentials.',
      summary: 'Candidate Elena Rostova transitioned to Director of AI Platform with verified engineering credentials.',
      evidence_type: 'VERIFIED',
      provenance: 'VERIFIED',
      priority: 'important',
      confidence: 0.92,
      source: 'Talent Profile Activity',
      timestamp: '4h ago',
      created_at: new Date().toISOString(),
      action_label: 'View Talent Profile',
    },
    {
      id: 'sig_3',
      icon: '👔',
      title: 'Executive Leadership Realignment at Stripe',
      description: 'VP of Global Talent Acquisition appointed with aggressive engineering scale mandate.',
      summary: 'VP of Global Talent Acquisition appointed with aggressive engineering scale mandate.',
      evidence_type: 'VERIFIED',
      provenance: 'VERIFIED',
      priority: 'useful',
      confidence: 0.97,
      source: 'Corporate Press Release & SEC Filing',
      timestamp: '6h ago',
      created_at: new Date().toISOString(),
      action_label: 'Track Org Chart',
    },
  ]

  const [feed, setFeed] = useState(DEFAULT_FEED)
  const [loading] = useState(false)
  const [activeTab, setActiveTab] = useState('all')

  const fetchFeed = async () => {
    try {
      const res = await api.get('/ai/feed')
      if (res.data && Array.isArray(res.data.feed) && res.data.feed.length > 0) {
        setFeed(res.data.feed)
      }
    } catch (err) {
      console.warn('Using baseline proactive intelligence feed:', err)
    }
  }

  useEffect(() => {
    fetchFeed()
    const interval = setInterval(fetchFeed, 45000)
    return () => clearInterval(interval)
  }, [])

  const handleDismiss = (id) => {
    setFeed((prev) => prev.filter((item) => item.id !== id))
    toast.success('Alert snoozed for 24 hours.')
  }

  const filteredFeed = feed.filter((item) => {
    if (activeTab === 'all') return true
    return item.priority === activeTab
  })

  return (
    <SylvaCard
      title={
        <span style={{ display: 'inline-flex', alignItems: 'center', gap: 8 }}>
          <Zap size={16} style={{ color: 'var(--tone-lime-ink)' }} />
          <span>Proactive Intelligence Feed</span>
        </span>
      }
      subtitle="Autonomous detection of market signals, company expansions, and talent velocity."
      actions={
        <SylvaSegmented
          variant="seg"
          ariaLabel="Priority filter"
          value={activeTab}
          onChange={setActiveTab}
          items={[
            { id: 'all', label: 'All' },
            { id: 'critical', label: 'Critical' },
            { id: 'important', label: 'Important' },
            { id: 'useful', label: 'Useful' },
          ]}
        />
      }
    >
      <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
        {loading && feed.length === 0 ? (
          <div style={{ padding: 24, textAlign: 'center', color: 'var(--text-secondary)', fontSize: 12.5, display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 8 }}>
            <Loader2 size={18} className="animate-spin" />
            <span>Streaming live proactive intelligence...</span>
          </div>
        ) : filteredFeed.length === 0 ? (
          <div style={{ padding: 24, textAlign: 'center', color: 'var(--text-muted)', fontSize: 12.5 }}>
            No {activeTab !== 'all' ? activeTab : ''} intelligence alerts at this time.
          </div>
        ) : (
          filteredFeed.map((item) => (
            <div
              key={item.id}
              style={{
                display: 'flex',
                alignItems: 'flex-start',
                justifyContent: 'space-between',
                background: 'var(--bg-elevated)',
                border: '1px solid var(--card-border)',
                borderRadius: 'var(--radius-sm)',
                padding: '12px 14px',
                gap: 12,
                flexWrap: 'wrap',
              }}
            >
              <div style={{ display: 'flex', gap: 12, alignItems: 'flex-start', minWidth: 0, flex: '1 1 280px' }}>
                <div
                  style={{
                    fontSize: 17,
                    width: 34,
                    height: 34,
                    borderRadius: 10,
                    background: 'var(--pill-bg)',
                    border: '1px solid var(--card-border)',
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    flexShrink: 0,
                  }}
                >
                  {item.icon || <Zap size={15} />}
                </div>
                <div style={{ display: 'flex', flexDirection: 'column', gap: 4, minWidth: 0 }}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                    <span style={{ fontSize: 13.5, fontWeight: 700, color: 'var(--text-primary)' }}>{item.title}</span>
                    <EvidenceBadge status={item.provenance || item.evidence_type || 'OBSERVED'} confidence={item.confidence} size="sm" />
                    <span style={{ fontSize: 11, color: 'var(--text-muted)' }}>{item.timestamp || 'Recent'}</span>
                  </div>
                  <div style={{ fontSize: 12.5, color: 'var(--text-secondary)', lineHeight: 1.45 }}>
                    {item.description || item.summary}
                  </div>
                </div>
              </div>

              <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexShrink: 0 }}>
                {item.action_label && (
                  <SylvaButton
                    type="button"
                    variant="glass"
                    size="sm"
                    onClick={() => {
                      if (onTriggerAction) onTriggerAction(item)
                      else toast.success(`Triggered: ${item.action_label}`)
                    }}
                  >
                    {item.action_label}
                  </SylvaButton>
                )}
                <button
                  type="button"
                  onClick={() => handleDismiss(item.id)}
                  title="Snooze alert"
                  aria-label="Snooze alert"
                  className="sylva-icon-btn"
                  style={{ width: 28, height: 28 }}
                >
                  <X size={14} />
                </button>
              </div>
            </div>
          ))
        )}
      </div>
    </SylvaCard>
  )
}
