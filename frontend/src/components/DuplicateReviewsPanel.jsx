import React from 'react'
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query'
import { GitMerge, X, AlertTriangle, CheckCircle2, Mail, Phone, Building2, MapPin } from 'lucide-react'
import api from '../services/api'
import { SylvaCard, SylvaButton, SylvaBadge } from './sylva'

function PersonCompareColumn({ label, record, tone = 'lime' }) {
  if (!record) {
    return (
      <div style={{ padding: 14, borderRadius: 12, background: 'var(--well)', border: '1px solid var(--line)', fontSize: 12.5, color: 'var(--faint)' }}>
        Record snapshot unavailable
      </div>
    )
  }
  const companyName = (record.company && (record.company.canonical_name || record.company.company_name)) || record.company_name || 'Not available'
  const titleText = record.title || record.specialization || 'Not available'
  const emailStatus = String(record.email_status || 'unverified').toLowerCase()
  const isBadEmail = ['invalid', 'suspicious', 'domain_mismatch', 'bounced', 'undeliverable'].includes(emailStatus)
  return (
    <div style={{ padding: 14, borderRadius: 12, background: 'var(--well)', border: '1px solid var(--line)', display: 'grid', gap: 8 }}>
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}>
        <SylvaBadge tone={tone}>{label}</SylvaBadge>
        <span style={{ fontSize: 11, fontFamily: 'var(--mono)', color: 'var(--faint)' }}>
          ID #{record.recruiter_id || '—'} · Completeness {record.completeness_score ?? 0}%
        </span>
      </div>
      <div style={{ fontSize: 15, fontWeight: 700, color: 'var(--text)' }}>
        {record.recruiter_name || 'Unknown'}
      </div>
      <div style={{ fontSize: 12.5, color: 'var(--muted)' }}>{titleText}</div>
      <div style={{ display: 'grid', gap: 6, fontSize: 12, color: 'var(--text-secondary)' }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
          <Mail size={13} />
          <span style={{ fontFamily: 'var(--mono)' }}>{record.email || 'Not available'}</span>
          <SylvaBadge tone={isBadEmail ? 'coral' : (record.is_deliverable ? 'lime' : 'neutral')}>
            {emailStatus.replaceAll('_', ' ')}
          </SylvaBadge>
        </div>
        <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
          <Phone size={13} />
          <span>{record.phone || 'Not available'}</span>
        </div>
        <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
          <Building2 size={13} />
          <span>{companyName}</span>
        </div>
        <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
          <MapPin size={13} />
          <span>{record.location || record.state || 'Not available'}</span>
        </div>
      </div>
    </div>
  )
}

export default function DuplicateReviewsPanel({ onToast }) {
  const queryClient = useQueryClient()

  const { data, isLoading } = useQuery({
    queryKey: ['duplicate-reviews'],
    queryFn: async () => {
      const res = await api.get('/recruiters/duplicates/review', { params: { limit: 100 }, skipCache: true })
      return res.data
    },
  })

  const items = Array.isArray(data?.items) ? data.items : []

  const mergeMutation = useMutation({
    mutationFn: async (reviewId) => api.post(`/recruiters/duplicates/review/${reviewId}/merge`),
    onSuccess: (_res, reviewId) => {
      queryClient.setQueryData(['duplicate-reviews'], (old) => {
        if (!old || !Array.isArray(old.items)) return old
        const nextItems = old.items.filter((item) => item.review_id !== reviewId)
        return { ...old, items: nextItems, total: Math.max(0, (old.total ?? old.items.length) - 1) }
      })
      queryClient.invalidateQueries({ queryKey: ['duplicate-reviews'] })
      if (onToast) onToast('Duplicate records merged into canonical profile')
    },
    onError: (err) => {
      if (onToast) onToast(err?.response?.data?.detail || 'Merge failed', 'error')
    },
  })

  const dismissMutation = useMutation({
    mutationFn: async (reviewId) => api.post(`/recruiters/duplicates/review/${reviewId}/dismiss`),
    onSuccess: (_res, reviewId) => {
      queryClient.setQueryData(['duplicate-reviews'], (old) => {
        if (!old || !Array.isArray(old.items)) return old
        const nextItems = old.items.filter((item) => item.review_id !== reviewId)
        return { ...old, items: nextItems, total: Math.max(0, (old.total ?? old.items.length) - 1) }
      })
      queryClient.invalidateQueries({ queryKey: ['duplicate-reviews'] })
      if (onToast) onToast('Duplicate candidate pair dismissed')
    },
    onError: (err) => {
      if (onToast) onToast(err?.response?.data?.detail || 'Dismiss failed', 'error')
    },
  })

  if (isLoading) {
    return (
      <SylvaCard>
        <div style={{ padding: 24, textAlign: 'center', color: 'var(--faint)', fontSize: 13 }}>
          Loading duplicate review candidates…
        </div>
      </SylvaCard>
    )
  }

  if (items.length === 0) {
    return (
      <SylvaCard style={{ padding: 28, textAlign: 'center' }}>
        <CheckCircle2 size={28} style={{ color: 'var(--tone-lime-ink)', margin: '0 auto 10px' }} />
        <div style={{ fontSize: 15, fontWeight: 700, color: 'var(--text)' }}>No duplicate review pairs pending</div>
        <div style={{ fontSize: 12.5, color: 'var(--faint)', marginTop: 4 }}>
          All medium-confidence duplicate person pairs have been resolved.
        </div>
      </SylvaCard>
    )
  }

  return (
    <div style={{ display: 'grid', gap: 16 }}>
      {items.map((item) => (
        <SylvaCard key={item.review_id} style={{ padding: 18 }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 12, flexWrap: 'wrap', marginBottom: 14 }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
              <SylvaBadge tone="sand" icon={AlertTriangle}>
                {Math.round((item.match_score || 0) * 100)}% Match
              </SylvaBadge>
              {Array.isArray(item.match_reasons) && item.match_reasons.map((reason, idx) => (
                <SylvaBadge key={idx} tone="neutral">
                  {String(reason).replaceAll('_', ' ')}
                </SylvaBadge>
              ))}
            </div>
            <div style={{ display: 'flex', gap: 8 }}>
              <SylvaButton
                size="sm"
                variant="glass"
                icon={X}
                disabled={dismissMutation.isPending}
                onClick={() => dismissMutation.mutate(item.review_id)}
              >
                Dismiss
              </SylvaButton>
              <SylvaButton
                size="sm"
                variant="primary"
                icon={GitMerge}
                disabled={mergeMutation.isPending}
                onClick={() => mergeMutation.mutate(item.review_id)}
              >
                Merge into Primary
              </SylvaButton>
            </div>
          </div>

          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(260px, 1fr))', gap: 14 }}>
            <PersonCompareColumn label="Primary Record" record={item.primary} tone="lime" />
            <PersonCompareColumn label="Candidate Duplicate" record={item.duplicate} tone="sky" />
          </div>
        </SylvaCard>
      ))}
    </div>
  )
}
