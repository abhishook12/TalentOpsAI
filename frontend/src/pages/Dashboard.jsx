import DataQualityStatus from '../components/DataQualityStatus';
import { dashboardQualityAlert } from './dashboardQualityAlert';
import {
  Globe,
  Users,
  Sparkles,
  AlertTriangle,
  CheckCircle2,
  RefreshCw,
  Search,
  Database,
  Upload,
  Building2,
  BarChart3,
  ArrowRight,
} from 'lucide-react';
import { useMemo, useState, useCallback, useRef } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useNavigate } from '@tanstack/react-router';
import { useAuth } from '../context/AuthContext';
import api, { getErrorMessage } from '../services/api';
import { ProgressBar, TimelineItem } from '../components/CommandCenter';
import USHeatmap from '../components/USHeatmap';
import { CompanyIdentity } from '../components/CompanyIdentity';
import { Skeleton, SkeletonRow } from '../components/ui/Skeleton';
import { EmptyState } from '../components/ui/EmptyState';
import {
  SylvaBadge,
  SylvaButton,
  SylvaCard,
  SylvaMetricCard,
  SylvaPageHeader,
} from '../components/sylva';

const REFRESH_INTERVAL = 60_000;

function formatCount(value) {
  return typeof value === 'number' ? value.toLocaleString() : '—';
}

function percentText(value) {
  return typeof value === 'number' ? `${value}%` : '—';
}

function formatTime(date) {
  if (!date) return '—';
  return date.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' });
}

function getGreeting() {
  const hr = new Date().getHours();
  if (hr < 12) return 'Good morning';
  if (hr < 17) return 'Good afternoon';
  return 'Good evening';
}

function useCachedQuery(key, fetcher, options) {
  return useQuery({
    queryKey: [key],
    queryFn: async () => {
      const data = await fetcher();
      try {
        localStorage.setItem(`dashboard_${key}`, JSON.stringify(data));
      } catch {
        // Ignore quota errors
      }
      return data;
    },
    initialData: () => {
      try {
        const cached = localStorage.getItem(`dashboard_${key}`);
        return cached ? JSON.parse(cached) : undefined;
      } catch {
        return undefined;
      }
    },
    initialDataUpdatedAt: 0,
    ...options,
  });
}

export default function Dashboard() {
  const navigate = useNavigate();
  const { isAdmin, user } = useAuth();
  const queryClient = useQueryClient();
  const [lastUpdated, setLastUpdated] = useState(() => new Date());
  const [refreshError, setRefreshError] = useState(null);
  const isManualRefreshing = useRef(false);

  const sharedQueryOpts = {
    staleTime: 30_000,
    refetchOnMount: true,
    refetchOnWindowFocus: false,
    refetchInterval: REFRESH_INTERVAL,
    keepPreviousData: true,
    retry: 1,
  };

  const {
    data: dashboardData,
    error: kpisError,
    isFetching: dashFetching,
  } = useCachedQuery(
    'dashboard-kpis',
    async () => {
      const res = (await api.get('/analytics/dashboard')).data;
      setLastUpdated(new Date());
      setRefreshError(null);
      return res;
    },
    { ...sharedQueryOpts, refetchInterval: 180_000 }
  );

  const {
    data: dataQuality,
    isLoading: dqLoading,
    error: dqError,
    isFetching: dqFetching,
  } = useCachedQuery(
    'dashboard-data-quality',
    async () => (await api.get('/analytics/data-quality')).data,
    sharedQueryOpts
  );

  const { data: ingestionData, isFetching: ingestionFetching } = useCachedQuery(
    'dashboard-ingestion-summary',
    async () => (await api.get('/analytics/scraper-ingestion-summary')).data,
    sharedQueryOpts
  );

  const {
    data: visits,
    isLoading: visitsLoading,
    isFetching: visitsFetching,
  } = useCachedQuery(
    'dashboard-visits',
    async () => (await api.get('/analytics/visit-stats')).data,
    sharedQueryOpts
  );

  const {
    data: topCompanies,
    isLoading: companiesLoading,
    isFetching: companiesFetching,
  } = useCachedQuery(
    'dashboard-top-companies',
    async () =>
      (await api.get('/analytics/companies-search', { params: { state: 'ALL', limit: 6, skip: 0, min_recruiters: 1 } })).data,
    sharedQueryOpts
  );

  const isFetchingAny =
    dashFetching || dqFetching || visitsFetching || companiesFetching || ingestionFetching;

  const handleRefresh = useCallback(async () => {
    if (isManualRefreshing.current || isFetchingAny) return;
    isManualRefreshing.current = true;
    setRefreshError(null);
    try {
      try {
        localStorage.removeItem('dashboard_dashboard-kpis');
        localStorage.removeItem('dashboard_dashboard-data-quality');
        localStorage.removeItem('dashboard_dashboard-ingestion-summary');
        localStorage.removeItem('dashboard_dashboard-visits');
        localStorage.removeItem('dashboard_dashboard-top-companies');
      } catch {
        // Ignore storage issues
      }
      try {
        await api.post('/analytics/invalidate-company-cache');
      } catch {
        // Ignore cache invalidation warning
      }
      await Promise.all([
        queryClient.refetchQueries({ queryKey: ['dashboard-kpis'] }),
        queryClient.refetchQueries({ queryKey: ['dashboard-data-quality'] }),
        queryClient.refetchQueries({ queryKey: ['dashboard-ingestion-summary'] }),
        queryClient.refetchQueries({ queryKey: ['dashboard-visits'] }),
        queryClient.refetchQueries({ queryKey: ['dashboard-top-companies'] }),
        queryClient.refetchQueries({ queryKey: ['recruiters-by-state'] }),
      ]);
      setLastUpdated(new Date());
    } catch (err) {
      setRefreshError(getErrorMessage(err, 'Refresh failed. Previous data preserved.'));
    } finally {
      isManualRefreshing.current = false;
    }
  }, [queryClient, isFetchingAny]);

  const topPages = Array.isArray(visits?.top_pages) ? visits.top_pages.slice(0, 5) : [];
  const totalPages = Number(visits?.total_visits || 0);

  const metrics = useMemo(() => {
    const newPeopleToday = ingestionData?.metrics_today?.new_people_created || 0;
    const enrichedToday = ingestionData?.metrics_today?.existing_people_enriched || 0;
    const fieldsAdded = ingestionData?.metrics_today?.fields_added || 0;
    const needsReview = dataQuality?.needs_review_count || 0;
    const totalPeople = dashboardData?.recruiters?.total || dataQuality?.total_recruiters || 0;
    const qualityScore = typeof dataQuality?.quality_score === 'number' ? dataQuality.quality_score : null;

    return [
      {
        label: 'Total Talent Profiles',
        numericValue: totalPeople,
        delta: newPeopleToday > 0 ? `+${newPeopleToday} today` : 'Live catalog',
        deltaTone: 'sky',
        tone: 'sky',
        icon: Users,
        progress: qualityScore === null ? undefined : Math.min(100, Math.round(qualityScore)),
        subtitle: 'Verified recruiter & talent records indexed in real time',
        onClick: () => navigate({ to: '/recruiters' }),
      },
      {
        label: 'Added & Enriched Today',
        numericValue: newPeopleToday + enrichedToday,
        formatValue: (v) => `+${v.toLocaleString()}`,
        delta: `${fieldsAdded.toLocaleString()} fields`,
        deltaTone: 'lime',
        tone: 'lime',
        icon: Sparkles,
        progress: Math.min(100, Math.max(18, newPeopleToday + enrichedToday)),
        subtitle: 'Autonomous ingestion & deliverability verification output',
        onClick: () => navigate({ to: isAdmin ? '/admin/web-harvest' : '/directory' }),
      },
      {
        label: 'Records Needing Review',
        numericValue: needsReview,
        delta: needsReview === 0 ? 'Queue clear' : 'Needs triage',
        deltaTone: needsReview > 0 ? 'coral' : 'lime',
        tone: needsReview > 0 ? 'coral' : 'neutral',
        icon: needsReview > 0 ? AlertTriangle : CheckCircle2,
        progress: totalPeople ? Math.min(100, Math.round((needsReview / Math.max(1, totalPeople)) * 100)) : 0,
        subtitle: needsReview === 0 ? 'All captured records pass quality gates' : `${needsReview.toLocaleString()} flagged for review`,
        onClick: () => navigate({ to: '/review-queue' }),
      },
    ];
  }, [dataQuality, ingestionData, dashboardData, navigate, isAdmin]);

  const dataHealth = [
    {
      label: 'Overall Quality Score',
      value: dataQuality?.quality_score,
      tone: dataQuality?.quality_score > 70 ? 'success' : dataQuality?.quality_score > 40 ? 'warning' : 'danger',
    },
    {
      label: 'Missing Emails',
      value: dataQuality?.total_recruiters && dataQuality?.missing_email_count != null
        ? Math.round((dataQuality.missing_email_count / dataQuality.total_recruiters) * 100)
        : null,
      tone: dataQuality?.missing_email_count > 5000 ? 'warning' : 'success',
    },
    {
      label: 'Missing Phones',
      value: dataQuality?.total_recruiters && dataQuality?.missing_phone_count != null
        ? Math.round((dataQuality.missing_phone_count / dataQuality.total_recruiters) * 100)
        : null,
      tone: dataQuality?.missing_phone_count > 10000 ? 'warning' : 'success',
    },
    {
      label: 'Duplicate Risk',
      value: dataQuality?.total_recruiters && dataQuality?.duplicate_risk_count != null
        ? Math.round((dataQuality.duplicate_risk_count / dataQuality.total_recruiters) * 100)
        : null,
      tone: dataQuality?.duplicate_risk_count > 1000 ? 'warning' : 'success',
    },
    {
      label: 'Needs Review',
      value: dataQuality?.needs_review_percent,
      tone: dataQuality?.needs_review_percent > 10 ? 'warning' : 'success',
    },
  ];

  const sourceAlert = dashboardQualityAlert(dataQuality);
  const alertItems = [
    sourceAlert ? {
      title: sourceAlert,
      meta: 'Data quality',
      description: dataQuality?.degraded_reason || '',
      tone: 'warning',
      icon: AlertTriangle,
    } : dataQuality?.needs_review_count > 0
      ? {
          title: `${formatCount(dataQuality.needs_review_count)} recruiters need review`,
          meta: 'Data quality',
          description: 'Manual review queue is populated from flagged records requiring verification.',
          tone: 'warning',
          icon: AlertTriangle,
        }
      : {
          title: 'All quality pipelines healthy',
          meta: 'Data quality',
          description: 'Zero unreviewed ingestion anomalies detected across live datasets.',
          tone: 'success',
          icon: CheckCircle2,
        },
  ];

  const hasCoreData = Boolean(dashboardData || dataQuality || ingestionData);
  const isFatalError = !hasCoreData && (kpisError || dqError);
  const displayFirst = user?.first_name?.trim() || (isAdmin ? 'Admin' : 'there');

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 18 }}>
      <SylvaPageHeader
        title={`${getGreeting()}, ${displayFirst}`}
        highlight={displayFirst}
        highlightTone="lime"
        subtitle="Live recruiter database telemetry, ingestion velocity, and data integrity status."
        actions={
          <>
            <SylvaBadge tone="neutral">Updated {formatTime(lastUpdated)}</SylvaBadge>
            <SylvaButton
              variant="glass"
              icon={RefreshCw}
              loading={isFetchingAny}
              onClick={handleRefresh}
              title="Refresh all dashboard metrics from the database"
            >
              Refresh Data
            </SylvaButton>
            <SylvaButton variant="primary" icon={Search} onClick={() => navigate({ to: '/search' })}>
              Open Search
            </SylvaButton>
          </>
        }
      />

      {isAdmin && (
        <SylvaCard
          stagger
          onClick={() => navigate({ to: '/admin/web-harvest' })}
          style={{
            padding: '14px 20px',
            display: 'flex',
            flexWrap: 'wrap',
            alignItems: 'center',
            justifyContent: 'space-between',
            gap: 14,
            cursor: 'pointer',
            background: 'color-mix(in oklab, var(--lime) 14%, var(--glass))',
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: 14, minWidth: 0 }}>
            <div
              style={{
                width: 40,
                height: 40,
                borderRadius: 14,
                background: 'var(--glass-2)',
                border: '1px solid var(--rim)',
                display: 'grid',
                placeItems: 'center',
                color: 'var(--brand)',
                flexShrink: 0,
              }}
            >
              <Globe size={20} />
            </div>
            <div style={{ minWidth: 0 }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                <span style={{ fontSize: 14.5, fontWeight: 700, color: 'var(--text)' }}>
                  WebHarvest Autonomous Discovery Engine
                </span>
                <SylvaBadge tone="lime" dot>
                  24/7 Background Active
                </SylvaBadge>
              </div>
              <div style={{ fontSize: 13, color: 'var(--muted)', marginTop: 2 }}>
                Server-side crawler discovering & enriching verified corporate contacts into the master catalog.
              </div>
            </div>
          </div>
          <SylvaButton
            size="sm"
            variant="glass"
            icon={ArrowRight}
            onClick={(e) => {
              e.stopPropagation();
              navigate({ to: '/admin/web-harvest' });
            }}
          >
            Harvesting Center
          </SylvaButton>
        </SylvaCard>
      )}

      {refreshError && !hasCoreData && (
        <SylvaCard style={{ padding: 14, borderColor: 'color-mix(in oklab, var(--bad) 40%, transparent)' }}>
          <div style={{ color: 'var(--bad)', fontSize: 13.5, fontWeight: 600 }}>{refreshError}</div>
        </SylvaCard>
      )}

      {isFatalError && (
        <SylvaCard style={{ padding: 14, borderColor: 'color-mix(in oklab, var(--bad) 40%, transparent)' }}>
          <div style={{ color: 'var(--bad)', fontSize: 13.5, fontWeight: 600 }}>
            {getErrorMessage(kpisError || dqError, 'Failed to load dashboard data')}
          </div>
        </SylvaCard>
      )}

      {dataQuality?.total_recruiters === 0 ? (
        <SylvaCard style={{ padding: 52, textAlign: 'center' }}>
          <div
            style={{
              width: 60,
              height: 60,
              borderRadius: 20,
              background: 'var(--accent)',
              color: 'var(--on-accent)',
              display: 'inline-grid',
              placeItems: 'center',
              marginBottom: 18,
            }}
          >
            <Database size={28} />
          </div>
          <h2 style={{ fontSize: 22, fontWeight: 700, color: 'var(--text)', marginBottom: 10 }}>
            Welcome to TalentOps
          </h2>
          <p style={{ fontSize: 14.5, color: 'var(--muted)', maxWidth: 480, margin: '0 auto 24px' }}>
            {isAdmin
              ? 'Your operational workspace is ready. Import your initial recruiter or company dataset to unlock analytics and intelligence.'
              : 'Your operational workspace is ready and awaiting initial administrator dataset ingestion.'}
          </p>
          {isAdmin && (
            <SylvaButton variant="primary" icon={Upload} onClick={() => navigate({ to: '/admin' })}>
              Import Data
            </SylvaButton>
          )}
        </SylvaCard>
      ) : (
        <>
          <div
            style={{
              display: 'grid',
              gridTemplateColumns: 'repeat(auto-fit, minmax(240px, 1fr))',
              gap: 14,
            }}
          >
            {metrics.map((metric) =>
              dqLoading && !dataQuality ? (
                <SylvaCard key={metric.label}>
                  <Skeleton width="45%" height="14px" />
                  <div style={{ marginTop: 12 }}>
                    <Skeleton width="65%" height="30px" />
                  </div>
                </SylvaCard>
              ) : (
                <SylvaMetricCard key={metric.label} {...metric} />
              )
            )}
          </div>

          <USHeatmap />

          <div
            style={{
              display: 'grid',
              gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 320px), 1fr))',
              gap: 14,
            }}
          >
            <SylvaCard
              title="Data Integrity Health"
              subtitle="Live quality metrics, completeness ratios, and risk signals."
              actions={
                <SylvaBadge tone={dataQuality?.needs_review_count > 0 ? 'sand' : 'lime'} dot>
                  {dataQuality?.data_source === 'unavailable' ? 'Unavailable' : dataQuality?.is_stale ? 'Stale' : !dataQuality?.source_healthy ? 'Degraded' : dataQuality?.needs_review_count > 0 ? 'Attention' : 'Current'}
                </SylvaBadge>
              }
              stagger
            >
              <DataQualityStatus data={dataQuality} />
              <div style={{ display: 'grid', gap: 14 }}>
                {dataHealth.map((item) => (
                  <div key={item.label} style={{ display: 'grid', gap: 6 }}>
                    <div style={{ display: 'flex', justifyContent: 'space-between', gap: 10, alignItems: 'center' }}>
                      <span className="sylva-eyebrow" style={{ padding: 0 }}>
                        {item.label}
                      </span>
                      <span style={{ fontSize: 13.5, fontWeight: 700, color: 'var(--text)' }}>
                        {percentText(item.value)}
                      </span>
                    </div>
                    <ProgressBar
                      value={typeof item.value === 'number' ? Math.max(0, 100 - item.value) : 0}
                      tone={item.tone}
                    />
                  </div>
                ))}
              </div>
            </SylvaCard>

            <SylvaCard
              title="System Alerts"
              subtitle="Active validation signals and operational notifications."
              stagger
            >
              <div style={{ display: 'grid', gap: 12 }}>
                {alertItems.map((item) => {
                  const IconComp = item.icon;
                  return (
                    <div
                      key={item.title}
                      style={{
                        padding: 16,
                        borderRadius: 16,
                        background: 'var(--well)',
                        border: '1px solid var(--line)',
                      }}
                    >
                      <TimelineItem
                        title={item.title}
                        meta={item.meta}
                        description={item.description}
                        tone={item.tone}
                        icon={IconComp}
                      />
                    </div>
                  );
                })}
              </div>
            </SylvaCard>
          </div>

          <div
            style={{
              display: 'grid',
              gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 320px), 1fr))',
              gap: 14,
            }}
          >
            <SylvaCard
              title="Top Companies"
              subtitle="Organizations ranked by recruiter coverage."
              actions={
                <SylvaButton size="sm" variant="ghost" onClick={() => navigate({ to: '/companies' })}>
                  View all
                </SylvaButton>
              }
              stagger
            >
              {companiesLoading && !topCompanies ? (
                <SkeletonRow rows={4} gap={10} height={48} />
              ) : Array.isArray(topCompanies) && topCompanies.length > 0 ? (
                <div style={{ display: 'grid', gap: 8 }}>
                  {topCompanies.map((company, index) => (
                    <button
                      key={company.company_id || company.company_key || index}
                      type="button"
                      onClick={() => navigate({ to: '/companies' })}
                      style={{
                        display: 'flex',
                        justifyContent: 'space-between',
                        gap: 12,
                        alignItems: 'center',
                        padding: '10px 12px',
                        borderRadius: 14,
                        border: '1px solid var(--line)',
                        background: 'var(--well)',
                        color: 'var(--text)',
                        cursor: 'pointer',
                        textAlign: 'left',
                        transition: 'background 0.16s var(--ease)',
                      }}
                    >
                      <div style={{ display: 'flex', alignItems: 'center', gap: 12, flex: 1, minWidth: 0 }}>
                        <span
                          style={{
                            width: 26,
                            height: 26,
                            borderRadius: 9,
                            background: index < 2 ? 'var(--accent)' : 'var(--glass-2)',
                            color: index < 2 ? 'var(--on-accent)' : 'var(--muted)',
                            display: 'grid',
                            placeItems: 'center',
                            fontSize: 12,
                            fontWeight: 700,
                            flexShrink: 0,
                          }}
                        >
                          {index + 1}
                        </span>
                        <div style={{ flex: 1, minWidth: 0 }}>
                          <CompanyIdentity
                            domain={company.logo_domain || company.website || company.email_pattern}
                            name={company.company_name}
                            subtitle={company.website || company.email_pattern || 'Domain unlisted'}
                            interactive={false}
                            style={{ padding: 0 }}
                          />
                        </div>
                      </div>
                      <SylvaBadge tone="neutral">{formatCount(company.recruiter_count)} recruiters</SylvaBadge>
                    </button>
                  ))}
                </div>
              ) : (
                <EmptyState
                  icon={Building2}
                  title="No company intelligence available"
                  description="The backend has not returned ranked company data yet."
                  action={
                    <SylvaButton size="sm" onClick={() => navigate({ to: '/companies' })}>
                      Open directory
                    </SylvaButton>
                  }
                />
              )}
            </SylvaCard>

            <SylvaCard
              title="Top Pages"
              subtitle="Workspace visitation distribution."
              actions={
                <SylvaBadge tone="neutral">
                  {visitsLoading && !visits ? <Skeleton width="44px" height="12px" /> : `${formatCount(totalPages)} views`}
                </SylvaBadge>
              }
              stagger
            >
              {visitsLoading && !visits ? (
                <SkeletonRow rows={4} gap={10} height={38} />
              ) : topPages.length ? (
                <div style={{ display: 'grid', gap: 12 }}>
                  {topPages.map((page, index) => {
                    const highest = topPages[0]?.visits || 1;
                    const percent = Math.round((Number(page.visits || 0) / highest) * 100);
                    return (
                      <div key={`${page.page}-${index}`} style={{ display: 'grid', gap: 6 }}>
                        <div style={{ display: 'flex', justifyContent: 'space-between', gap: 10, alignItems: 'center' }}>
                          <span
                            style={{
                              fontSize: 13,
                              fontWeight: 600,
                              color: 'var(--text)',
                              overflow: 'hidden',
                              textOverflow: 'ellipsis',
                              whiteSpace: 'nowrap',
                            }}
                          >
                            {page.page}
                          </span>
                          <span style={{ fontSize: 12.5, fontWeight: 700, color: 'var(--muted)', fontFamily: 'var(--mono)' }}>
                            {formatCount(page.visits)}
                          </span>
                        </div>
                        <ProgressBar value={percent} tone={index === 0 ? 'accent' : 'neutral'} />
                      </div>
                    );
                  })}
                </div>
              ) : (
                <EmptyState
                  icon={BarChart3}
                  title="No traffic data yet"
                  description="Browse the workspace to populate visit telemetry."
                />
              )}
            </SylvaCard>
          </div>
        </>
      )}
    </div>
  );
}
