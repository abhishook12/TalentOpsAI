import React, { useState, useEffect, useRef } from 'react'
import { toast } from 'react-hot-toast'
import {
  Bot,
  X,
  Check,
  Loader2,
  MapPin,
  Mail,
  Phone,
  Copy,
  Send,
  Sparkles,
  Satellite,
  BarChart3,
  ShieldCheck,
} from 'lucide-react'
import api from '../../services/api'
import EvidenceBadge from './EvidenceBadge'

/**
 * Enterprise Context-Aware Persistent AI Side Panel
 * Grounded in PostgreSQL, DuckDB Parquet (437k talent pool), and Scout fleet telemetry.
 */
export default function AISidePanel({ isOpen, onToggle, currentContext }) {
  const [messages, setMessages] = useState([
    {
      role: 'assistant',
      text: 'Hi. What would you like me to help with?',
    },
  ])
  const [input, setInput] = useState('')
  const [loading, setLoading] = useState(false)
  const [activeCandidate, setActiveCandidate] = useState(null)
  const messagesEndRef = useRef(null)

  const scrollToBottom = () => {
    messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' })
  }

  useEffect(() => {
    scrollToBottom()
  }, [messages, loading])

  const handleSendMessageRef = useRef(null)

  const handleSendMessage = async (textToSend, triggerType = 'USER_MESSAGE') => {
    const query = textToSend || input
    if (!query.trim()) return

    const newMsgs = [...messages, { role: 'user', text: query }]
    setMessages(newMsgs)
    setInput('')
    setLoading(true)

    try {
      const res = await api.post('/ai/command', {
        query,
        trigger_type: triggerType,
        mode: 'chat',
        context: { ...currentContext, candidate: activeCandidate },
        history: messages,
      })

      const reply = res.data.summary || 'I analyzed your request against the talent intelligence database.'
      setMessages([
        ...newMsgs,
        {
          role: 'assistant',
          text: reply,
          intent: res.data.intent,
          results: res.data.results,
          scout_telemetry: res.data.scout_telemetry,
          campaign_metrics: res.data.campaign_metrics,
          data_quality: res.data.data_quality,
          outreach_draft: res.data.outreach_draft,
          suggested_actions: res.data.suggested_actions,
          source_transparency: res.data.source_transparency,
          active_filters: res.data.active_filters,
        },
      ])
    } catch (err) {
      console.error('AI chat error:', err)
      setMessages([
        ...newMsgs,
        {
          role: 'assistant',
          text: 'Encountered a momentary connection pause. Please verify backend availability or try again.',
        },
      ])
    } finally {
      setLoading(false)
    }
  }
  handleSendMessageRef.current = handleSendMessage

  useEffect(() => {
    const handleSetContext = (e) => {
      if (e.detail) {
        setActiveCandidate(e.detail)
        const name = e.detail.recruiter_name || e.detail.name || 'Candidate'
        const title = e.detail.title || 'Specialist'
        const company = e.detail.company || e.detail.company_name || 'Organization'
        setMessages((prev) => [
          ...prev,
          {
            role: 'assistant',
            text: `Focused context on ${name} (${title} @ ${company}). You can ask me to draft personalized outreach, explain match score, or search similar talent.`,
          },
        ])
      }
    }

    const handleOpenCopilot = (e) => {
      if (!isOpen && onToggle) onToggle()
      if (e.detail?.prompt) {
        setTimeout(() => handleSendMessageRef.current?.(e.detail.prompt, 'QUICK_ACTION'), 300)
      }
    }

    window.addEventListener('talentops:set-copilot-context', handleSetContext)
    window.addEventListener('talentops:open-copilot', handleOpenCopilot)
    return () => {
      window.removeEventListener('talentops:set-copilot-context', handleSetContext)
      window.removeEventListener('talentops:open-copilot', handleOpenCopilot)
    }
  }, [isOpen, onToggle])

  const getSuggestedPrompts = () => {
    if (activeCandidate) {
      const name = (activeCandidate.recruiter_name || activeCandidate.name || 'Candidate').split(' ')[0]
      return [
        `Draft outreach for ${name}`,
        'Explain match evidence',
        'Find similar talent',
      ]
    }
    const route = currentContext?.route || ''
    if (route.includes('recruiters')) {
      return ['Evaluate top match score', 'Identify unverified contacts', 'Draft outreach sequence']
    }
    if (route.includes('campaigns')) {
      return ['Diagnose reply rate trend', 'Identify priority prospects', 'Summarize outreach health']
    }
    if (route.includes('analytics')) {
      return ['What changed in hiring momentum?', 'Explain top growth markets']
    }
    return ['Find Java leads in Texas', 'Show live Scout devices', 'Diagnose database quality']
  }

  return (
    <>
      {!isOpen && (
        <button
          onClick={onToggle}
          title="Open TalentOps Copilot"
          className="sylva-btn sylva-btn--primary"
          style={{
            position: 'fixed',
            right: 20,
            bottom: 24,
            zIndex: 9998,
            boxShadow: 'var(--shadow-float)',
          }}
        >
          <Bot size={15} />
          <span>Copilot</span>
        </button>
      )}

      {isOpen && (
        <>
          <div className="sylva-scrim" onClick={onToggle} aria-hidden="true" style={{ zIndex: 9998 }} />
          <aside
            aria-label="TalentOps Copilot"
            className="sylva-drawer"
            style={{
              zIndex: 9999,
              width: 'min(430px, calc(100vw - 24px))',
            }}
          >
            {/* Header */}
            <div
              style={{
                display: 'flex',
                justifyContent: 'space-between',
                alignItems: 'center',
                padding: '16px 18px',
                borderBottom: '1px solid var(--card-border)',
              }}
            >
              <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                <div
                  style={{
                    width: 30,
                    height: 30,
                    borderRadius: 10,
                    background: 'var(--accent)',
                    color: 'var(--accent-ink)',
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                  }}
                >
                  <Bot size={16} />
                </div>
                <div>
                  <div style={{ fontSize: 14, fontWeight: 700, color: 'var(--text-primary)' }}>
                    TalentOps Copilot
                  </div>
                  <div style={{ fontSize: 11, color: 'var(--text-muted)', display: 'flex', alignItems: 'center', gap: 5 }}>
                    <span style={{ display: 'inline-block', width: 6, height: 6, borderRadius: '50%', background: 'var(--accent)' }} />
                    <span>Operational Intelligence Engine</span>
                  </div>
                </div>
              </div>

              <button
                type="button"
                onClick={onToggle}
                className="sylva-icon-btn"
                title="Close Copilot"
                aria-label="Close Copilot"
              >
                <X size={16} />
              </button>
            </div>

            {/* Quick Context Strip */}
            <div
              style={{
                padding: '8px 18px',
                background: 'var(--pill-bg)',
                borderBottom: '1px solid var(--card-border)',
                fontSize: 11.5,
                color: 'var(--text-secondary)',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                gap: 8,
              }}
            >
              <div style={{ display: 'flex', alignItems: 'center', gap: 6, minWidth: 0, overflow: 'hidden' }}>
                <Sparkles size={12} style={{ color: 'var(--tone-lime-ink)', flexShrink: 0 }} />
                <span style={{ whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                  {activeCandidate
                    ? `Focus: ${activeCandidate.recruiter_name || activeCandidate.name} (${activeCandidate.company || activeCandidate.company_name || 'Enterprise'})`
                    : `Workspace: ${currentContext?.name || 'Talent Intelligence Console'}`}
                </span>
              </div>
              {activeCandidate && (
                <button
                  type="button"
                  onClick={() => setActiveCandidate(null)}
                  className="sylva-btn sylva-btn--glass sylva-btn--sm"
                  title="Clear candidate focus"
                >
                  Clear
                </button>
              )}
            </div>

            {/* Chat Message Stream */}
            <div
              style={{
                flex: 1,
                overflowY: 'auto',
                padding: 16,
                display: 'flex',
                flexDirection: 'column',
                gap: 12,
              }}
            >
              {messages.map((m, idx) => (
                <div
                  key={idx}
                  style={{
                    alignSelf: m.role === 'user' ? 'flex-end' : 'flex-start',
                    maxWidth: '92%',
                    background: m.role === 'user' ? 'var(--tone-lime-bg)' : 'var(--bg-elevated)',
                    color: 'var(--text-primary)',
                    border: m.role === 'user'
                      ? '1px solid color-mix(in srgb, var(--accent) 42%, transparent)'
                      : '1px solid var(--card-border)',
                    borderRadius: 14,
                    padding: '11px 14px',
                    fontSize: 12.5,
                    lineHeight: 1.5,
                  }}
                >
                  <div style={{ whiteSpace: 'pre-wrap' }}>{m.text}</div>

                  {m.results && m.results.length > 0 && (
                    <div style={{ marginTop: 12, display: 'flex', flexDirection: 'column', gap: 8 }}>
                      <div style={{ fontSize: 10.5, fontWeight: 700, color: 'var(--text-muted)', textTransform: 'uppercase', letterSpacing: '0.05em' }}>
                        Identified Talent Matches ({m.results.length})
                      </div>
                      {m.results.map((c, cIdx) => (
                        <div
                          key={c.id || cIdx}
                          style={{
                            background: 'var(--card-bg)',
                            border: '1px solid var(--card-border)',
                            borderRadius: 12,
                            padding: 10,
                            display: 'flex',
                            flexDirection: 'column',
                            gap: 6,
                          }}
                        >
                          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: 8 }}>
                            <div style={{ display: 'flex', alignItems: 'center', gap: 8, minWidth: 0 }}>
                              <div
                                style={{
                                  width: 28,
                                  height: 28,
                                  borderRadius: '50%',
                                  background: 'var(--tone-lime-bg)',
                                  color: 'var(--tone-lime-ink)',
                                  display: 'flex',
                                  alignItems: 'center',
                                  justifyContent: 'center',
                                  fontSize: 11,
                                  fontWeight: 700,
                                  flexShrink: 0,
                                }}
                              >
                                {c.name ? c.name.charAt(0).toUpperCase() : 'T'}
                              </div>
                              <div style={{ minWidth: 0 }}>
                                <div style={{ fontWeight: 700, fontSize: 12.5, color: 'var(--text-primary)' }}>
                                  {c.name}
                                </div>
                                <div style={{ fontSize: 11, color: 'var(--text-secondary)' }}>
                                  {c.title} • {c.company}
                                </div>
                              </div>
                            </div>

                            <div style={{ display: 'flex', alignItems: 'center', gap: 4, flexShrink: 0 }}>
                              <span
                                style={{
                                  fontSize: 10,
                                  fontWeight: 700,
                                  padding: '2px 7px',
                                  borderRadius: 999,
                                  background: 'var(--tone-lime-bg)',
                                  color: 'var(--tone-lime-ink)',
                                }}
                              >
                                {c.match_score || 92}%
                              </span>
                              <EvidenceBadge status={c.data_confidence || 'OBSERVED'} size="sm" />
                            </div>
                          </div>

                          <div style={{ fontSize: 11, color: 'var(--text-secondary)', display: 'flex', flexWrap: 'wrap', gap: 10 }}>
                            <span style={{ display: 'inline-flex', alignItems: 'center', gap: 3 }}>
                              <MapPin size={11} /> {c.location || 'US'}
                            </span>
                            {c.email && (
                              <span style={{ display: 'inline-flex', alignItems: 'center', gap: 3 }}>
                                <Mail size={11} /> {c.email}
                              </span>
                            )}
                            {c.phone && (
                              <span style={{ display: 'inline-flex', alignItems: 'center', gap: 3 }}>
                                <Phone size={11} /> {c.phone}
                              </span>
                            )}
                          </div>

                          {c.evidence && c.evidence.length > 0 && (
                            <div style={{ display: 'flex', gap: 4, flexWrap: 'wrap' }}>
                              {c.evidence.map((ev, evI) => (
                                <span
                                  key={evI}
                                  style={{
                                    fontSize: 10,
                                    background: 'var(--pill-bg)',
                                    color: 'var(--text-secondary)',
                                    padding: '2px 7px',
                                    borderRadius: 6,
                                    border: '1px solid var(--card-border)',
                                  }}
                                >
                                  {ev}
                                </span>
                              ))}
                            </div>
                          )}

                          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginTop: 4, paddingTop: 6, borderTop: '1px solid var(--card-border)' }}>
                            <span style={{ fontSize: 10, color: 'var(--text-muted)' }}>
                              {c.source || 'TalentOps Parquet'}
                            </span>
                            <div style={{ display: 'flex', gap: 6 }}>
                              <button
                                type="button"
                                onClick={() => handleSendMessage(`Draft outreach for ${c.name}`)}
                                className="sylva-btn sylva-btn--glass sylva-btn--sm"
                                style={{ height: 24, fontSize: 10.5, padding: '0 8px' }}
                              >
                                <Mail size={11} /> Draft Email
                              </button>
                              {c.email && (
                                <button
                                  type="button"
                                  onClick={() => {
                                    navigator.clipboard.writeText(c.email)
                                    toast.success(`Copied ${c.email}`)
                                  }}
                                  className="sylva-btn sylva-btn--glass sylva-btn--sm"
                                  style={{ height: 24, padding: '0 7px' }}
                                  title="Copy Email"
                                >
                                  <Copy size={11} />
                                </button>
                              )}
                            </div>
                          </div>
                        </div>
                      ))}
                    </div>
                  )}

                  {m.scout_telemetry && (
                    <div
                      style={{
                        marginTop: 12,
                        background: 'var(--card-bg)',
                        border: '1px solid var(--card-border)',
                        borderRadius: 12,
                        padding: 12,
                      }}
                    >
                      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 8 }}>
                        <span style={{ fontSize: 10.5, fontWeight: 700, color: 'var(--text-secondary)', display: 'inline-flex', alignItems: 'center', gap: 5 }}>
                          <Satellite size={12} /> SCOUT FLEET TELEMETRY
                        </span>
                        <span style={{ fontSize: 10.5, color: 'var(--tone-lime-ink)', fontWeight: 700 }}>
                          ● {m.scout_telemetry.fleet_health || 'Operational'}
                        </span>
                      </div>
                      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(2, 1fr)', gap: 8, marginBottom: 8 }}>
                        <div style={{ background: 'var(--pill-bg)', padding: 8, borderRadius: 8, border: '1px solid var(--card-border)' }}>
                          <div style={{ fontSize: 10, color: 'var(--text-muted)' }}>Active Devices</div>
                          <div style={{ fontSize: 15, fontWeight: 700, color: 'var(--text-primary)' }}>
                            {m.scout_telemetry.active_devices || m.scout_telemetry.total_devices}
                          </div>
                        </div>
                        <div style={{ background: 'var(--pill-bg)', padding: 8, borderRadius: 8, border: '1px solid var(--card-border)' }}>
                          <div style={{ fontSize: 10, color: 'var(--text-muted)' }}>Discoveries Today</div>
                          <div style={{ fontSize: 15, fontWeight: 700, color: 'var(--text-primary)' }}>
                            {m.scout_telemetry.today_discoveries}
                          </div>
                        </div>
                      </div>
                      <div style={{ fontSize: 10.5, color: 'var(--text-muted)' }}>
                        Desktop Scout release: <strong style={{ color: 'var(--text-primary)' }}>v{m.scout_telemetry.desktop_version}</strong> • Total captures: {m.scout_telemetry.total_discoveries}
                      </div>
                    </div>
                  )}

                  {m.campaign_metrics && (
                    <div
                      style={{
                        marginTop: 12,
                        background: 'var(--card-bg)',
                        border: '1px solid var(--card-border)',
                        borderRadius: 12,
                        padding: 12,
                      }}
                    >
                      <div style={{ fontSize: 10.5, fontWeight: 700, color: 'var(--text-secondary)', marginBottom: 8, display: 'inline-flex', alignItems: 'center', gap: 5 }}>
                        <BarChart3 size={12} /> CAMPAIGNS ENGINE VITALS
                      </div>
                      <div style={{ display: 'flex', gap: 14, fontSize: 12, marginBottom: 8, color: 'var(--text-secondary)' }}>
                        <div>Total: <strong style={{ color: 'var(--text-primary)' }}>{m.campaign_metrics.total_campaigns}</strong></div>
                        <div>Active: <strong style={{ color: 'var(--text-primary)' }}>{m.campaign_metrics.active_campaigns}</strong></div>
                      </div>
                      {m.campaign_metrics.top_campaigns && m.campaign_metrics.top_campaigns.length > 0 && (
                        <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
                          {m.campaign_metrics.top_campaigns.slice(0, 2).map((cp) => (
                            <div key={cp.campaign_id} style={{ background: 'var(--pill-bg)', padding: '6px 8px', borderRadius: 8, fontSize: 11 }}>
                              <div style={{ fontWeight: 700, color: 'var(--text-primary)' }}>{cp.name}</div>
                              <div style={{ color: 'var(--text-muted)' }}>
                                Recruiters: {cp.total_recruiters} • Sent: {cp.sent_count} • Reply Rate: {cp.reply_rate}
                              </div>
                            </div>
                          ))}
                        </div>
                      )}
                    </div>
                  )}

                  {m.data_quality && (
                    <div
                      style={{
                        marginTop: 12,
                        background: 'var(--card-bg)',
                        border: '1px solid var(--card-border)',
                        borderRadius: 12,
                        padding: 12,
                      }}
                    >
                      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 6 }}>
                        <span style={{ fontSize: 10.5, fontWeight: 700, color: 'var(--text-secondary)', display: 'inline-flex', alignItems: 'center', gap: 5 }}>
                          <ShieldCheck size={12} /> SENTINEL DATA QUALITY
                        </span>
                        <span style={{ fontSize: 12, fontWeight: 700, color: 'var(--tone-lime-ink)' }}>
                          {m.data_quality.health_score}/100
                        </span>
                      </div>
                      <div style={{ fontSize: 11.5, color: 'var(--text-secondary)' }}>
                        Open flags: <strong style={{ color: 'var(--text-primary)' }}>{m.data_quality.open_issues_count}</strong> across {m.data_quality.total_records_indexed?.toLocaleString()} indexed records.
                      </div>
                    </div>
                  )}

                  {m.outreach_draft && (
                    <div
                      style={{
                        marginTop: 12,
                        background: 'var(--card-bg)',
                        border: '1px solid var(--card-border)',
                        borderRadius: 12,
                        padding: 12,
                      }}
                    >
                      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 8 }}>
                        <span style={{ fontSize: 10.5, fontWeight: 700, color: 'var(--text-primary)', display: 'inline-flex', alignItems: 'center', gap: 5 }}>
                          <Mail size={12} /> EXECUTIVE OUTREACH DRAFT
                        </span>
                        <button
                          type="button"
                          onClick={() => {
                            navigator.clipboard.writeText(m.outreach_draft)
                            toast.success('Outreach draft copied to clipboard!')
                          }}
                          className="sylva-btn sylva-btn--glass sylva-btn--sm"
                          style={{ height: 24, fontSize: 10.5, padding: '0 8px' }}
                        >
                          <Copy size={11} /> Copy
                        </button>
                      </div>
                      <pre
                        style={{
                          margin: 0,
                          whiteSpace: 'pre-wrap',
                          fontFamily: 'inherit',
                          fontSize: 11.5,
                          color: 'var(--text-primary)',
                          lineHeight: 1.5,
                          background: 'var(--pill-bg)',
                          padding: 10,
                          borderRadius: 8,
                        }}
                      >
                        {m.outreach_draft}
                      </pre>
                    </div>
                  )}

                  {m.suggested_actions && m.suggested_actions.length > 0 && (
                    <div style={{ marginTop: 10, display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                      {m.suggested_actions.map((act, aIdx) => (
                        <button
                          key={aIdx}
                          type="button"
                          onClick={() => handleSendMessage(act, 'QUICK_ACTION')}
                          className="sylva-btn sylva-btn--glass sylva-btn--sm"
                          style={{ height: 24, fontSize: 10.5, padding: '0 10px' }}
                        >
                          {act}
                        </button>
                      ))}
                    </div>
                  )}

                  {m.source_transparency && (
                    <div style={{ marginTop: 8, fontSize: 10.5, color: 'var(--text-muted)', display: 'flex', alignItems: 'center', gap: 4 }}>
                      <Check size={11} style={{ color: 'var(--tone-lime-ink)' }} />
                      <span>Grounded via: {m.source_transparency}</span>
                    </div>
                  )}
                </div>
              ))}

              {loading && (
                <div
                  style={{
                    alignSelf: 'flex-start',
                    background: 'var(--bg-elevated)',
                    border: '1px solid var(--card-border)',
                    borderRadius: 12,
                    padding: '8px 12px',
                    fontSize: 12,
                    color: 'var(--text-secondary)',
                    display: 'flex',
                    alignItems: 'center',
                    gap: 8,
                  }}
                >
                  <Loader2 size={14} className="animate-spin" />
                  <span>Executing grounded intelligence query...</span>
                </div>
              )}
              <div ref={messagesEndRef} />
            </div>

            {/* Quick Prompt Suggestions */}
            <div style={{ padding: '8px 16px', display: 'flex', gap: 6, flexWrap: 'wrap', borderTop: '1px solid var(--card-border)' }}>
              {getSuggestedPrompts().map((q, i) => (
                <button
                  key={i}
                  type="button"
                  onClick={() => handleSendMessage(q, 'QUICK_ACTION')}
                  className="sylva-btn sylva-btn--glass sylva-btn--sm"
                  style={{ height: 26, fontSize: 11, padding: '0 10px' }}
                >
                  {q}
                </button>
              ))}
            </div>

            {/* Input Box */}
            <div
              style={{
                padding: '12px 16px',
                borderTop: '1px solid var(--card-border)',
                display: 'flex',
                gap: 8,
              }}
            >
              <input
                type="text"
                value={input}
                onChange={(e) => setInput(e.target.value)}
                onKeyDown={(e) => e.key === 'Enter' && handleSendMessage()}
                placeholder="Ask Copilot (e.g. 'Find Java developers in Texas')..."
                style={{ flex: 1 }}
              />
              <button
                type="button"
                onClick={() => handleSendMessage()}
                disabled={loading || !input.trim()}
                className="sylva-btn sylva-btn--primary"
                style={{
                  opacity: loading || !input.trim() ? 0.5 : 1,
                  cursor: loading || !input.trim() ? 'not-allowed' : 'pointer',
                }}
              >
                <Send size={13} />
                <span>Send</span>
              </button>
            </div>
          </aside>
        </>
      )}
    </>
  )
}
