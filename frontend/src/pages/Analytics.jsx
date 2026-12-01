import { useQuery } from '@tanstack/react-query';
import DataQualityStatus from '../components/DataQualityStatus';
import { cloneElement, useEffect, useRef, useState, useMemo, useCallback, memo } from 'react';
import { useSessionState } from '../hooks/useSessionState';
import {
  BarChart,
  Bar,
  XAxis,
  YAxis,
  Tooltip,
  CartesianGrid,
  AreaChart,
  Area,
  Cell,
  LabelList,
  PieChart,
  Pie,
} from 'recharts';
import {
  BarChart3,
  Calendar,
  Check,
  AlertTriangle,
  Sparkles,
  Filter,
  MapPin,
  Target,
  Wand2,
  Eye,
  HeartPulse,
  Info,
  Loader2,
  Layers,
  Search,
  ArrowUp,
} from 'lucide-react';
import api, { API } from '../services/api';
import {
  SylvaBadge,
  SylvaButton,
  SylvaCard,
  SylvaMetricCard,
  SylvaPageHeader,
  useSylvaChartPalette,
} from '../components/sylva';

const STATE_FULL_NAMES = {
  AL: 'Alabama', AK: 'Alaska', AZ: 'Arizona', AR: 'Arkansas', CA: 'California', CO: 'Colorado', CT: 'Connecticut',
  DE: 'Delaware', FL: 'Florida', GA: 'Georgia', HI: 'Hawaii', ID: 'Idaho', IL: 'Illinois', IN: 'Indiana', IA: 'Iowa',
  KS: 'Kansas', KY: 'Kentucky', LA: 'Louisiana', ME: 'Maine', MD: 'Maryland', MA: 'Massachusetts', MI: 'Michigan',
  MN: 'Minnesota', MS: 'Mississippi', MO: 'Missouri', MT: 'Montana', NE: 'Nebraska', NV: 'Nevada', NH: 'New Hampshire',
  NJ: 'New Jersey', NM: 'New Mexico', NY: 'New York', NC: 'North Carolina', ND: 'North Dakota', OH: 'Ohio', OK: 'Oklahoma',
  OR: 'Oregon', PA: 'Pennsylvania', RI: 'Rhode Island', SC: 'South Carolina', SD: 'South Dakota', TN: 'Tennessee',
  TX: 'Texas', UT: 'Utah', VT: 'Vermont', VA: 'Virginia', WA: 'Washington', WV: 'West Virginia', WI: 'Wisconsin', WY: 'Wyoming',
};

const ChartBox = memo(function ChartBox({ children, height = 240 }) {
  const containerRef = useRef(null);
  const [size, setSize] = useState({ width: 0, height });

  useEffect(() => {
    const element = containerRef.current;
    if (!element || typeof ResizeObserver === 'undefined') {
      setSize({ width: element?.clientWidth || 0, height });
      return undefined;
    }

    const observer = new ResizeObserver((entries) => {
      const entry = entries[0];
      const width = Math.max(0, Math.floor(entry?.contentRect?.width || 0));
      const nextHeight = Math.max(height, Math.floor(entry?.contentRect?.height || height));
      setSize({ width, height: nextHeight });
    });

    observer.observe(element);
    return () => observer.disconnect();
  }, [height]);

  return (
    <div ref={containerRef} style={{ position: 'relative', width: '100%', height, minHeight: height }}>
      {size.width > 0 ? cloneElement(children, { width: size.width, height: size.height }) : null}
    </div>
  );
});

function formatDay(dateStr) {
  if (!dateStr) return '';
  return new Date(dateStr).toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
}

function formatWeek(dateStr) {
  if (!dateStr) return '';
  return `W of ${new Date(dateStr).toLocaleDateString('en-US', { month: 'short', day: 'numeric' })}`;
}

function StateTooltip({ active, payload }) {
  if (!active || !payload?.length) return null;
  const d = payload[0]?.payload;
  return (
    <div
      style={{
        background: 'var(--float)',
        border: '1px solid var(--line-2)',
        borderRadius: 14,
        padding: '10px 14px',
        boxShadow: 'var(--shadow-pop)',
        minWidth: 160,
      }}
    >
      <p style={{ fontSize: 13, fontWeight: 700, color: 'var(--text)', margin: '0 0 4px' }}>
        {STATE_FULL_NAMES[d?.state] || d?.state}
      </p>
      <div style={{ fontSize: 11, color: 'var(--faint)', textTransform: 'uppercase', letterSpacing: '0.05em' }}>
        Recruiters
      </div>
      <div style={{ fontSize: 16, fontWeight: 700, color: 'var(--brand)' }}>
        {d?.recruiters?.toLocaleString()}
      </div>
    </div>
  );
}

export default function Analytics() {
  const palette = useSylvaChartPalette();
  const seriesColors = useMemo(
    () => [palette.lime, palette.sky, palette.sand, palette.coral, palette.violet],
    [palette]
  );

  const customTooltipStyle = useMemo(
    () => ({
      contentStyle: {
        background: palette.tooltipBg,
        border: `1px solid ${palette.tooltipBorder}`,
        borderRadius: 14,
        boxShadow: 'var(--shadow-pop)',
        fontSize: 12.5,
      },
      labelStyle: { color: palette.text, fontWeight: 600 },
      itemStyle: { color: 'var(--muted)' },
    }),
    [palette]
  );

  const tickStyle = { fill: palette.axis, fontSize: 11.5, fontWeight: 600 };
  const barLabelStyle = { fill: palette.text, fontSize: 11.5, fontWeight: 700 };

  const [selectedStates, setSelectedStates] = useSessionState('an_selectedStates', []);
  const [syncing, setSyncing] = useState(false);
  const [syncResult, setSyncResult] = useState(null);
  const [funnelData, setFunnelData] = useState(null);
  const [funnelLoading, setFunnelLoading] = useState(false);

  const {
    data: taxonomyData,
    refetch: refetchTaxonomy,
    isError: isTaxError,
  } = useQuery({
    queryKey: ['taxonomy-distribution'],
    queryFn: async () => (await api.get('/analytics/taxonomy-distribution')).data,
    staleTime: 60_000,
  });

  const handleTaxonomySync = async () => {
    setSyncing(true);
    setSyncResult(null);
    try {
      const res = await api.post('/ai/taxonomy-sync');
      setSyncResult(res.data);
      refetchTaxonomy();
    } catch (e) {
      setSyncResult({ error: e.response?.data?.detail || 'Sync failed' });
    } finally {
      setSyncing(false);
    }
  };

  useEffect(() => {
    const fetchFunnel = async () => {
      setFunnelLoading(true);
      try {
        const res = await api.get('/analytics/sourcing-funnel?days=30');
        setFunnelData(res.data);
      } catch (e) {
        console.error('Funnel fetch failed:', e);
      } finally {
        setFunnelLoading(false);
      }
    };
    fetchFunnel();
  }, []);

  const {
    data: analyticsData,
    isLoading: loading,
    isError: isAnalyticsError,
    refetch: refetchAnalytics,
  } = useQuery({
    queryKey: ['analytics-dashboard'],
    queryFn: async () => {
      const [v, s, dq] = await Promise.all([
        api.get('/analytics/visit-stats'),
        api.get('/analytics/recruiters-by-state'),
        api.get('/analytics/data-quality'),
      ]);

      const raw = Array.isArray(s.data) ? s.data : [];
      const stateData = raw
        .map((r) => ({ state: r.state, recruiters: Number(r.count) || 0 }))
        .filter((r) => r.state && r.recruiters > 0)
        .sort((a, b) => b.recruiters - a.recruiters)
        .slice(0, 10);

      return { visits: v.data, stateData, dq: dq.data };
    },
  });

  const visits = analyticsData?.visits;
  const stateData = useMemo(() => analyticsData?.stateData || [], [analyticsData?.stateData]);
  const dataQuality = analyticsData?.dq;
  const dq = dataQuality?.metrics || {};

  const dailyData = useMemo(
    () => (visits?.daily || []).map((r) => ({ day: formatDay(r.day), visits: r.visits })),
    [visits?.daily]
  );

  const weeklyData = useMemo(
    () => (visits?.weekly || []).map((r) => ({ week: formatWeek(r.week), visits: r.visits })),
    [visits?.weekly]
  );

  const topPages = visits?.top_pages || [];
  const todayChange = useMemo(
    () =>
      visits?.yesterday > 0
        ? (((visits.today - visits.yesterday) / visits.yesterday) * 100).toFixed(0)
        : null,
    [visits?.today, visits?.yesterday]
  );

  const isEmptyAnalytics =
    (visits?.total_visits || 0) === 0 &&
    stateData.length === 0 &&
    dailyData.length === 0 &&
    weeklyData.length === 0 &&
    topPages.length === 0 &&
    (dq?.known_state_count || 0) === 0 &&
    (dq?.explicit_state_count || 0) === 0 &&
    (dq?.inferred_state_count || 0) === 0;

  const hasStateSelection = selectedStates.length > 0;
  const visibleStateData = useMemo(
    () => (hasStateSelection ? stateData.filter((entry) => selectedStates.includes(entry.state)) : stateData),
    [hasStateSelection, stateData, selectedStates]
  );
  const stateChartMax = useMemo(
    () => visibleStateData.reduce((max, entry) => Math.max(max, entry.recruiters), 0),
    [visibleStateData]
  );

  const toggleStateSelection = useCallback(
    (stateCode) => {
      if (!stateCode) return;
      setSelectedStates((current) =>
        current.includes(stateCode) ? current.filter((item) => item !== stateCode) : [...current, stateCode]
      );
    },
    [setSelectedStates]
  );

  const clearStateSelection = useCallback(() => setSelectedStates([]), [setSelectedStates]);

  if (loading) {
    return (
      <div style={{ padding: 64, textAlign: 'center', color: 'var(--faint)', fontSize: 13.5 }}>
        <BarChart3 size={28} style={{ display: 'block', margin: '0 auto 10px', color: 'var(--brand)' }} />
        Loading analytics telemetry...
      </div>
    );
  }

  if (isAnalyticsError) {
    return (
      <SylvaCard style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 12 }}>
        <span style={{ color: 'var(--bad)', fontWeight: 600 }}>Failed to load analytics data. Please try again.</span>
        <SylvaButton size="sm" variant="danger" onClick={() => refetchAnalytics()}>
          Retry
        </SylvaButton>
      </SylvaCard>
    );
  }

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 18 }}>
      <SylvaPageHeader
        title="Analytics & Reports"
        highlight="Reports"
        highlightTone="sky"
        subtitle="Real-time platform traffic, US state resolution intelligence, taxonomy coverage, and sourcing funnel conversions."
      />

      {/* Traffic Metrics Row */}
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))', gap: 12 }}>
        <SylvaMetricCard label="Total Visits" numericValue={visits?.total_visits || 0} tone="sky" icon={Eye} />
        <SylvaMetricCard
          label="Visits Today"
          numericValue={visits?.today || 0}
          delta={todayChange !== null ? `${Number(todayChange) >= 0 ? '+' : ''}${todayChange}% vs yesterday` : undefined}
          deltaTone={Number(todayChange) >= 0 ? 'lime' : 'coral'}
          tone="lime"
          icon={Calendar}
        />
        <SylvaMetricCard label="Yesterday" numericValue={visits?.yesterday || 0} tone="neutral" icon={Calendar} />
      </div>

      {/* State Extraction Intelligence */}
      <SylvaCard
        title="State Extraction Intelligence"
        subtitle={`Geographic grounding across one ${dataQuality?.data_source || 'unavailable'} population.`}
        stagger
      >
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(180px, 1fr))', gap: 10, marginBottom: 14 }}>
          <DataQualityStatus data={dataQuality} />
          {dataQuality?.data_source !== 'unavailable' && <>
          <SylvaMetricCard label="Known State" numericValue={dq?.known_state_count || 0} tone="lime" icon={MapPin} />
          <SylvaMetricCard label="Explicit State" numericValue={dq?.explicit_state_count || 0} tone="sky" icon={Target} />
          <SylvaMetricCard label="Inferred State" numericValue={dq?.inferred_state_count || 0} tone="sand" icon={Wand2} />
          <SylvaMetricCard label="Unprovenanced State" numericValue={dq?.unprovenanced_state_count || 0} tone="neutral" icon={Info} />
          <SylvaMetricCard label="Unknown State" numericValue={dq?.unknown_state_count || 0} tone="coral" icon={AlertTriangle} />
          </>}
        </div>
        {(!dataQuality?.source_healthy || dataQuality?.is_stale) && (
          <div
            role="status"
            style={{ marginBottom: 14, padding: '10px 14px', borderRadius: 14, background: 'rgba(239, 120, 91, 0.12)', border: '1px solid rgba(239, 120, 91, 0.4)', color: 'var(--text)', fontSize: 12.5 }}
          >
            <strong>Data quality is degraded{dataQuality?.is_stale ? ' or stale' : ''}.</strong>{' '}
            {dataQuality?.degraded_reason || 'Metrics are temporarily unavailable.'}
          </div>
        )}
        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            gap: 8,
            fontSize: 12.5,
            color: 'var(--muted)',
            padding: '10px 14px',
            background: 'var(--well)',
            borderRadius: 14,
            border: '1px solid var(--line)',
          }}
        >
          <Info size={15} style={{ color: 'var(--brand)', flexShrink: 0 }} />
          <span>
            <strong style={{ color: 'var(--text)' }}>State definitions:</strong> Explicit states come from direct fields. Inferred states are derived. Unprovenanced states are legacy values without a recorded source. Unknown states have no parsable value.
          </span>
        </div>
      </SylvaCard>

      {isEmptyAnalytics ? (
        <SylvaCard title="Analytics Setup" subtitle={`Connected API: ${API}`} stagger>
          <div style={{ padding: 20, textAlign: 'center', color: 'var(--muted)', fontSize: 13.5 }}>
            No analytics history recorded yet. Populate visits and state attributes to activate charts.
          </div>
        </SylvaCard>
      ) : (
        <>
          {/* Interactive State Bar Chart */}
          <SylvaCard
            title="State-wise Recruiters Distribution"
            subtitle={hasStateSelection ? `${visibleStateData.length} states compared` : 'Click state chips or bars to filter comparisons'}
            actions={
              hasStateSelection && (
                <SylvaButton size="sm" variant="ghost" onClick={clearStateSelection}>
                  Clear Selection
                </SylvaButton>
              )
            }
            stagger
          >
            {stateData.length === 0 ? (
              <div style={{ padding: 32, textAlign: 'center', color: 'var(--faint)', fontSize: 13 }}>
                No state distribution data available yet.
              </div>
            ) : (
              <div>
                <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6, marginBottom: 14 }}>
                  {stateData.map((entry, i) => {
                    const selected = selectedStates.includes(entry.state);
                    const color = seriesColors[i % seriesColors.length];
                    return (
                      <button
                        key={entry.state}
                        type="button"
                        onClick={() => toggleStateSelection(entry.state)}
                        aria-pressed={selected}
                        title={`${STATE_FULL_NAMES[entry.state] || entry.state}: ${entry.recruiters.toLocaleString()} recruiters`}
                        style={{
                          border: `1px solid ${selected ? color : 'var(--line)'}`,
                          background: selected ? 'var(--glass-3)' : 'var(--well)',
                          color: 'var(--text)',
                          borderRadius: 999,
                          padding: '5px 11px',
                          fontSize: 11.5,
                          fontWeight: 700,
                          display: 'inline-flex',
                          alignItems: 'center',
                          gap: 6,
                          cursor: 'pointer',
                        }}
                      >
                        <span style={{ width: 8, height: 8, borderRadius: 999, background: color }} />
                        {entry.state}
                      </button>
                    );
                  })}
                </div>
                <ChartBox height={280}>
                  <BarChart data={visibleStateData} margin={{ top: 24, right: 16, left: 6, bottom: 4 }} barCategoryGap="18%">
                    <CartesianGrid strokeDasharray="3 3" stroke={palette.grid} vertical={false} />
                    <XAxis dataKey="state" tick={tickStyle} axisLine={false} tickLine={false} interval={0} />
                    <YAxis
                      tick={tickStyle}
                      axisLine={false}
                      tickLine={false}
                      width={44}
                      allowDecimals={false}
                      domain={[0, Math.max(5, Math.ceil(stateChartMax * 1.12))]}
                    />
                    <Tooltip content={<StateTooltip />} cursor={{ fill: 'var(--well)' }} />
                    <Bar dataKey="recruiters" radius={[8, 8, 4, 4]} maxBarSize={28} onClick={(d) => toggleStateSelection(d?.state)}>
                      <LabelList dataKey="recruiters" position="top" {...barLabelStyle} />
                      {visibleStateData.map((entry) => {
                        const idx = stateData.findIndex((item) => item.state === entry.state);
                        const color = seriesColors[(idx === -1 ? 0 : idx) % seriesColors.length];
                        return (
                          <Cell
                            key={entry.state}
                            fill={color}
                            stroke={selectedStates.includes(entry.state) ? palette.text : 'transparent'}
                            strokeWidth={selectedStates.includes(entry.state) ? 1.5 : 0}
                            style={{ cursor: 'pointer' }}
                          />
                        );
                      })}
                    </Bar>
                  </BarChart>
                </ChartBox>
              </div>
            )}
          </SylvaCard>

          {/* 3-Column Trend Charts */}
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(280px, 1fr))', gap: 14 }}>
            <SylvaCard title="Daily — 7 Days" stagger>
              {dailyData.length === 0 ? (
                <div style={{ color: 'var(--faint)', fontSize: 13 }}>No data</div>
              ) : (
                <ChartBox height={220}>
                  <AreaChart data={dailyData} margin={{ top: 8, right: 8, left: 0, bottom: 4 }}>
                    <defs>
                      <linearGradient id="visitGrad" x1="0" y1="0" x2="0" y2="1">
                        <stop offset="5%" stopColor={palette.sky} stopOpacity={0.35} />
                        <stop offset="95%" stopColor={palette.sky} stopOpacity={0} />
                      </linearGradient>
                    </defs>
                    <CartesianGrid strokeDasharray="3 3" stroke={palette.grid} vertical={false} />
                    <XAxis dataKey="day" tick={tickStyle} axisLine={false} tickLine={false} />
                    <YAxis tick={tickStyle} axisLine={false} tickLine={false} width={36} allowDecimals={false} />
                    <Tooltip {...customTooltipStyle} />
                    <Area type="monotone" dataKey="visits" stroke={palette.sky} strokeWidth={2.2} fill="url(#visitGrad)" dot={false} />
                  </AreaChart>
                </ChartBox>
              )}
            </SylvaCard>

            <SylvaCard title="Weekly — 4 Weeks" stagger>
              {weeklyData.length === 0 ? (
                <div style={{ color: 'var(--faint)', fontSize: 13 }}>No data</div>
              ) : (
                <ChartBox height={220}>
                  <BarChart data={weeklyData} margin={{ top: 18, right: 8, left: 0, bottom: 4 }} maxBarSize={28}>
                    <CartesianGrid strokeDasharray="3 3" stroke={palette.grid} vertical={false} />
                    <XAxis dataKey="week" tick={tickStyle} axisLine={false} tickLine={false} />
                    <YAxis tick={tickStyle} axisLine={false} tickLine={false} width={36} allowDecimals={false} />
                    <Tooltip {...customTooltipStyle} />
                    <Bar dataKey="visits" fill={palette.lime} radius={[8, 8, 4, 4]}>
                      <LabelList dataKey="visits" position="top" {...barLabelStyle} />
                    </Bar>
                  </BarChart>
                </ChartBox>
              )}
            </SylvaCard>

            <SylvaCard title="Top Pages" stagger>
              {topPages.length === 0 ? (
                <div style={{ color: 'var(--faint)', fontSize: 13 }}>No data</div>
              ) : (
                <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
                  {topPages.slice(0, 5).map((p, i) => {
                    const max = topPages[0].visits || 1;
                    const pct = Math.round((p.visits / max) * 100);
                    const c = seriesColors[i % seriesColors.length];
                    return (
                      <div key={p.page}>
                        <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: 4 }}>
                          <span style={{ fontSize: 12.5, color: 'var(--text)', fontWeight: 600, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', maxWidth: '70%' }}>
                            {p.page}
                          </span>
                          <span style={{ fontSize: 12.5, color: 'var(--muted)', fontWeight: 700, fontFamily: 'var(--mono)' }}>
                            {p.visits.toLocaleString()}
                          </span>
                        </div>
                        <div className="sylva-meter">
                          <div className="sylva-meter__fill" style={{ width: `${pct}%`, background: c }} />
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </SylvaCard>
          </div>

          {/* Taxonomy Intelligence */}
          <SylvaCard title="Industry Taxonomy Intelligence" subtitle="Automated sector classification across active profiles." stagger>
            {isTaxError && (
              <div style={{ marginBottom: 14, display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                <span style={{ color: 'var(--bad)', fontSize: 13 }}>Failed to load taxonomy breakdown.</span>
                <SylvaButton size="sm" variant="danger" onClick={() => refetchTaxonomy()}>Retry</SylvaButton>
              </div>
            )}

            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 300px), 1fr))', gap: 20, alignItems: 'start' }}>
              <div style={{ display: 'flex', justifyContent: 'center', alignItems: 'center' }}>
                {taxonomyData?.distribution?.length > 0 ? (
                  <ChartBox height={260}>
                    <PieChart>
                      <Pie
                        data={taxonomyData.distribution.filter((d) => d.category !== 'Uncategorized')}
                        dataKey="count"
                        nameKey="category"
                        cx="50%"
                        cy="50%"
                        outerRadius={100}
                        innerRadius={52}
                        paddingAngle={2}
                      >
                        {taxonomyData.distribution
                          .filter((d) => d.category !== 'Uncategorized')
                          .map((entry, i) => (
                            <Cell key={entry.category} fill={seriesColors[i % seriesColors.length]} />
                          ))}
                      </Pie>
                      <Tooltip {...customTooltipStyle} />
                    </PieChart>
                  </ChartBox>
                ) : (
                  <div style={{ padding: 36, textAlign: 'center', color: 'var(--faint)', fontSize: 13 }}>
                    <Layers size={24} style={{ margin: '0 auto 8px', display: 'block', color: 'var(--brand)' }} />
                    No taxonomy breakdown yet. Run Taxonomy Sync to categorize titles.
                  </div>
                )}
              </div>

              <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
                <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 8 }}>
                  <SylvaMetricCard label="Categorized" numericValue={taxonomyData?.categorized || 0} tone="lime" icon={Check} />
                  <SylvaMetricCard label="Uncategorized" numericValue={taxonomyData?.uncategorized || 0} tone="coral" icon={AlertTriangle} />
                  <SylvaMetricCard label="Coverage" value={`${taxonomyData?.coverage_pct || 0}%`} tone="sky" />
                  <SylvaMetricCard label="Total Active" numericValue={taxonomyData?.total || 0} tone="neutral" />
                </div>

                <div style={{ padding: 14, borderRadius: 16, background: 'var(--well)', border: '1px solid var(--line)' }}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: 12, fontWeight: 700, textTransform: 'uppercase', letterSpacing: '0.06em', color: 'var(--text)', marginBottom: 4 }}>
                    <Sparkles size={14} style={{ color: 'var(--brand)' }} />
                    <span>Taxonomy Sync</span>
                  </div>
                  <p style={{ margin: '0 0 10px', fontSize: 12.5, color: 'var(--muted)' }}>
                    Categorizes remaining job titles into standard industry sectors.
                  </p>
                  <SylvaButton
                    variant="primary"
                    size="sm"
                    loading={syncing}
                    disabled={syncing || taxonomyData?.uncategorized === 0}
                    icon={syncing ? Loader2 : Wand2}
                    onClick={handleTaxonomySync}
                  >
                    {syncing
                      ? 'Syncing...'
                      : taxonomyData?.uncategorized === 0
                      ? 'All Titles Categorized'
                      : `Categorize ${taxonomyData?.uncategorized?.toLocaleString()} Titles`}
                  </SylvaButton>
                  {syncResult && (
                    <div style={{ marginTop: 10 }}>
                      <SylvaBadge tone={syncResult.error ? 'coral' : 'lime'}>
                        {syncResult.error || `${syncResult.message} — ${syncResult.updated_recruiters} recruiters updated`}
                      </SylvaBadge>
                    </div>
                  )}
                </div>

                {taxonomyData?.distribution?.length > 0 && (
                  <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
                    {taxonomyData.distribution.map((d, i) => {
                      const pct = taxonomyData.total > 0 ? Math.round((d.count / taxonomyData.total) * 100) : 0;
                      const dotColor = d.category === 'Uncategorized' ? 'var(--faint)' : seriesColors[i % seriesColors.length];
                      return (
                        <div key={d.category} style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: 12.5 }}>
                          <span style={{ width: 8, height: 8, borderRadius: 999, background: dotColor, flexShrink: 0 }} />
                          <span style={{ flex: 1, color: 'var(--text)', fontWeight: 500 }}>{d.category}</span>
                          <span style={{ color: 'var(--muted)', fontFamily: 'var(--mono)', fontSize: 12 }}>{d.count.toLocaleString()}</span>
                          <span style={{ color: 'var(--faint)', fontSize: 11.5, width: 34, textAlign: 'right' }}>{pct}%</span>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            </div>
          </SylvaCard>

          {/* Data Health Scorecard */}
          <SylvaCard title="Data Health & Completeness" icon={HeartPulse} stagger>
            <DataHealthScorecard />
          </SylvaCard>
        </>
      )}

      {/* Sourcing Funnel */}
      <SylvaCard
        title="Sourcing Funnel (30 Days)"
        subtitle="Pipeline progression from raw capture through email verification and outreach."
        actions={<SylvaBadge tone="sky" icon={Filter}>Live Funnel</SylvaBadge>}
        stagger
      >
        {funnelLoading ? (
          <div style={{ padding: 28, textAlign: 'center', color: 'var(--faint)', fontSize: 13 }}>Loading funnel telemetry...</div>
        ) : funnelData ? (
          <div style={{ display: 'grid', gap: 16 }}>
            <div style={{ display: 'grid', gap: 12 }}>
              {[
                { label: 'Discovered', value: funnelData.funnel?.discovered || 0, color: palette.sky, icon: Search },
                { label: 'Promoted', value: funnelData.funnel?.promoted || 0, color: palette.lime, icon: ArrowUp },
                { label: 'Committed', value: funnelData.funnel?.committed || 0, color: palette.sand, icon: Check },
                { label: 'Enriched', value: funnelData.funnel?.enriched || 0, color: palette.violet, icon: Sparkles },
              ].map((stage) => {
                const maxVal = funnelData.funnel?.discovered || 1;
                const pct = Math.round((stage.value / maxVal) * 100);
                const StageIcon = stage.icon;
                return (
                  <div key={stage.label}>
                    <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: 5 }}>
                      <span style={{ fontSize: 13, fontWeight: 600, color: 'var(--text)', display: 'inline-flex', alignItems: 'center', gap: 7 }}>
                        <StageIcon size={14} style={{ color: stage.color }} />
                        {stage.label}
                      </span>
                      <span style={{ fontSize: 13, fontWeight: 700, color: 'var(--text)', fontFamily: 'var(--mono)' }}>
                        {stage.value.toLocaleString()} ({pct}%)
                      </span>
                    </div>
                    <div className="sylva-meter">
                      <div className="sylva-meter__fill" style={{ width: `${pct}%`, background: stage.color }} />
                    </div>
                  </div>
                );
              })}
            </div>

            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(120px, 1fr))', gap: 10 }}>
              {[
                { label: 'Contacted', value: funnelData.funnel?.contacted || 0, tone: 'neutral' },
                { label: 'Delivered', value: funnelData.funnel?.delivered || 0, tone: 'lime' },
                { label: 'Opened', value: funnelData.funnel?.opened || 0, tone: 'sky' },
                { label: 'Replied', value: funnelData.funnel?.replied || 0, tone: 'lime' },
                { label: 'Bounced', value: funnelData.funnel?.bounced || 0, tone: 'coral' },
              ].map((m) => (
                <div
                  key={m.label}
                  style={{
                    padding: 14,
                    borderRadius: 14,
                    background: 'var(--well)',
                    border: '1px solid var(--line)',
                    textAlign: 'center',
                  }}
                >
                  <div style={{ fontSize: 22, fontWeight: 700, color: m.tone === 'coral' ? 'var(--bad)' : 'var(--text)' }}>
                    {m.value.toLocaleString()}
                  </div>
                  <div style={{ fontSize: 12, color: 'var(--faint)', marginTop: 2 }}>{m.label}</div>
                </div>
              ))}
            </div>

            {funnelData.conversion_rates && Object.keys(funnelData.conversion_rates).length > 0 && (
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(160px, 1fr))', gap: 10 }}>
                {Object.entries(funnelData.conversion_rates).map(([key, val]) => (
                  <div
                    key={key}
                    style={{
                      padding: 12,
                      borderRadius: 14,
                      background: 'var(--well)',
                      border: '1px solid var(--line)',
                    }}
                  >
                    <div style={{ fontSize: 20, fontWeight: 700, color: val > 50 ? 'var(--good)' : val > 20 ? 'var(--text)' : 'var(--bad)' }}>
                      {val}%
                    </div>
                    <div style={{ fontSize: 12, color: 'var(--faint)', marginTop: 2, textTransform: 'capitalize' }}>
                      {key.replace(/_/g, ' ')}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        ) : (
          <div style={{ color: 'var(--faint)', fontSize: 13 }}>No funnel metrics available.</div>
        )}
      </SylvaCard>
    </div>
  );
}

function DataHealthScorecard() {
  const palette = useSylvaChartPalette();
  const { data, isLoading, isError, refetch } = useQuery({
    queryKey: ['data-health'],
    queryFn: async () => (await api.get('/analytics/data-health')).data,
    staleTime: 60_000,
  });

  if (isLoading) return <div style={{ padding: 20, textAlign: 'center', color: 'var(--faint)' }}>Loading health data...</div>;
  if (isError) {
    return (
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', padding: 12 }}>
        <span style={{ color: 'var(--bad)', fontSize: 13 }}>Failed to load health scorecard.</span>
        <SylvaButton size="sm" variant="danger" onClick={() => refetch()}>Retry</SylvaButton>
      </div>
    );
  }
  if (!data || !data.metrics) return <div style={{ padding: 20, textAlign: 'center', color: 'var(--faint)' }}>No data available</div>;

  const getScoreColor = (score) => {
    if (score >= 90) return palette.lime;
    if (score >= 70) return palette.sky;
    return palette.coral;
  };

  return (
    <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(260px, 1fr))', gap: 24, alignItems: 'center' }}>
      <div style={{ textAlign: 'center', padding: '14px 0' }}>
        <div
          style={{
            position: 'relative',
            display: 'inline-flex',
            alignItems: 'center',
            justifyContent: 'center',
            width: 146,
            height: 146,
            borderRadius: '50%',
            background: `conic-gradient(${getScoreColor(data.overall_health_score)} ${data.overall_health_score}%, var(--well-2) 0)`,
          }}
        >
          <div
            style={{
              position: 'absolute',
              inset: 10,
              background: 'var(--solid)',
              borderRadius: '50%',
              display: 'flex',
              flexDirection: 'column',
              alignItems: 'center',
              justifyContent: 'center',
            }}
          >
            <div style={{ fontSize: 32, fontWeight: 700, color: 'var(--text)', lineHeight: 1 }}>
              {data.overall_health_score}%
            </div>
            <div style={{ fontSize: 11, fontWeight: 700, color: 'var(--faint)', marginTop: 4, textTransform: 'uppercase', letterSpacing: '0.06em' }}>
              Health Score
            </div>
          </div>
        </div>
        <div style={{ marginTop: 14, fontSize: 13, color: 'var(--muted)' }}>
          Tracking completeness across <strong style={{ color: 'var(--text)' }}>{data.total_active?.toLocaleString()}</strong> active recruiters.
        </div>
      </div>

      <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
        {data.metrics.map((m) => (
          <div key={m.field} style={{ background: 'var(--well)', padding: '12px 14px', borderRadius: 14, border: '1px solid var(--line)' }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: 7, alignItems: 'baseline' }}>
              <span style={{ fontSize: 13, fontWeight: 600, color: 'var(--text)' }}>{m.field} Coverage</span>
              <div style={{ display: 'flex', gap: 12, alignItems: 'baseline' }}>
                <span style={{ fontSize: 11.5, color: 'var(--faint)' }}>
                  <span style={{ color: 'var(--bad)', fontWeight: 600 }}>{m.missing.toLocaleString()}</span> missing
                </span>
                <span style={{ fontSize: 14, fontWeight: 700, color: 'var(--text)' }}>{m.health_pct}%</span>
              </div>
            </div>
            <div className="sylva-meter">
              <div
                className="sylva-meter__fill"
                style={{ width: `${m.health_pct}%`, background: getScoreColor(m.health_pct) }}
              />
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}
