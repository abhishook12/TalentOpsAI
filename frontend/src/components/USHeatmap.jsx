import React, { useMemo, useRef } from 'react';
import { useQuery } from '@tanstack/react-query';
import { ComposableMap, Geographies, Geography, Marker, Annotation } from 'react-simple-maps';
import { scaleLinear } from 'd3-scale';
import { geoCentroid } from 'd3-geo';
import api from '../services/api';
import { useTheme } from '../context/ThemeContext';
import { SylvaCard } from './sylva';

const geoUrl = 'https://cdn.jsdelivr.net/npm/us-atlas@3/states-10m.json';

const fipsToState = {
  '01': 'AL', '02': 'AK', '04': 'AZ', '05': 'AR', '06': 'CA', '08': 'CO', '09': 'CT',
  '10': 'DE', '11': 'DC', '12': 'FL', '13': 'GA', '15': 'HI', '16': 'ID', '17': 'IL',
  '18': 'IN', '19': 'IA', '20': 'KS', '21': 'KY', '22': 'LA', '23': 'ME', '24': 'MD',
  '25': 'MA', '26': 'MI', '27': 'MN', '28': 'MS', '29': 'MO', '30': 'MT', '31': 'NE',
  '32': 'NV', '33': 'NH', '34': 'NJ', '35': 'NM', '36': 'NY', '37': 'NC', '38': 'ND',
  '39': 'OH', '40': 'OK', '41': 'OR', '42': 'PA', '44': 'RI', '45': 'SC', '46': 'SD',
  '47': 'TN', '48': 'TX', '49': 'UT', '50': 'VT', '51': 'VA', '53': 'WA', '54': 'WV',
  '55': 'WI', '56': 'WY',
};

const offsets = {
  VT: [50, -8],
  NH: [34, 2],
  MA: [30, -1],
  RI: [28, 2],
  CT: [35, 10],
  NJ: [34, 1],
  DE: [33, 0],
  MD: [47, 10],
  DC: [49, 21],
};

export default function USHeatmap() {
  const { theme } = useTheme();
  const isLight = theme === 'light';
  const tooltipRef = useRef(null);
  const tooltipTitleRef = useRef(null);
  const tooltipValueRef = useRef(null);

  const { data: stateData, isLoading } = useQuery({
    queryKey: ['recruiters-by-state'],
    queryFn: async () => {
      const res = await api.get('/analytics/recruiters-by-state');
      try {
        localStorage.setItem('dashboard_recruiters_by_state', JSON.stringify(res.data));
      } catch {
        // Ignore storage quota
      }
      return res.data;
    },
    initialData: () => {
      try {
        const cached = localStorage.getItem('dashboard_recruiters_by_state');
        return cached ? JSON.parse(cached) : undefined;
      } catch {
        return undefined;
      }
    },
    initialDataUpdatedAt: 0,
    staleTime: 60000,
  });

  const stateNameToAbbr = useMemo(
    () => ({
      ALABAMA: 'AL', ALASKA: 'AK', ARIZONA: 'AZ', ARKANSAS: 'AR', CALIFORNIA: 'CA',
      COLORADO: 'CO', CONNECTICUT: 'CT', DELAWARE: 'DE', FLORIDA: 'FL', GEORGIA: 'GA',
      HAWAII: 'HI', IDAHO: 'ID', ILLINOIS: 'IL', INDIANA: 'IN', IOWA: 'IA',
      KANSAS: 'KS', KENTUCKY: 'KY', LOUISIANA: 'LA', MAINE: 'ME', MARYLAND: 'MD',
      MASSACHUSETTS: 'MA', MICHIGAN: 'MI', MINNESOTA: 'MN', MISSISSIPPI: 'MS', MISSOURI: 'MO',
      MONTANA: 'MT', NEBRASKA: 'NE', NEVADA: 'NV', 'NEW HAMPSHIRE': 'NH', 'NEW JERSEY': 'NJ',
      'NEW MEXICO': 'NM', 'NEW YORK': 'NY', 'NORTH CAROLINA': 'NC', 'NORTH DAKOTA': 'ND', OHIO: 'OH',
      OKLAHOMA: 'OK', OREGON: 'OR', PENNSYLVANIA: 'PA', 'RHODE ISLAND': 'RI', 'SOUTH CAROLINA': 'SC',
      'SOUTH DAKOTA': 'SD', TENNESSEE: 'TN', TEXAS: 'TX', UTAH: 'UT', VERMONT: 'VT',
      VIRGINIA: 'VA', WASHINGTON: 'WA', 'WEST VIRGINIA': 'WV', WISCONSIN: 'WI', WYOMING: 'WY',
      'DISTRICT OF COLUMBIA': 'DC',
    }),
    []
  );

  const { dataMap, maxCount } = useMemo(() => {
    const list = Array.isArray(stateData)
      ? stateData
      : Array.isArray(stateData?.data)
      ? stateData.data
      : Array.isArray(stateData?.states)
      ? stateData.states
      : [];

    const map = {};
    let max = 0;

    list.forEach((item) => {
      const stateStr = (item.state || '').trim().toUpperCase();
      let abbr = stateStr;
      if (stateStr.length > 2) abbr = stateNameToAbbr[stateStr] || stateStr;
      const countVal = Number(item.count || item.recruiter_count || item.recruiters || 0);
      if (abbr && countVal > 0) {
        map[abbr] = (map[abbr] || 0) + countVal;
        if (map[abbr] > max) max = map[abbr];
      }
    });
    return { dataMap: map, maxCount: max };
  }, [stateData, stateNameToAbbr]);

  const rangeColors = isLight
    ? ['#d6dfd2', '#86bd32', '#3f6410']
    : ['#1f2723', '#6f9c22', '#c4ef4f'];

  const colorScale = scaleLinear()
    .domain([0, maxCount > 0 ? Math.max(1, maxCount * 0.08) : 1, maxCount || 1])
    .range(rangeColors);

  const handleMouseMove = (e) => {
    const rect = e.currentTarget.getBoundingClientRect();
    let x = e.clientX - rect.left + 14;
    let y = e.clientY - rect.top + 14;

    if (tooltipRef.current) {
      const tooltipWidth = 165;
      const tooltipHeight = 60;
      if (x + tooltipWidth > rect.width) x = e.clientX - rect.left - tooltipWidth - 10;
      if (y + tooltipHeight > rect.height) y = e.clientY - rect.top - tooltipHeight - 10;
      if (x < 0) x = 10;
      if (y < 0) y = 10;
      tooltipRef.current.style.left = `${x}px`;
      tooltipRef.current.style.top = `${y}px`;
    }
  };

  return (
    <SylvaCard
      title="Recruiter Coverage by State"
      subtitle="Geographic distribution of verified talent contacts across the United States."
      stagger
      style={{ position: 'relative', minHeight: 430 }}
      onMouseMove={handleMouseMove}
    >
      <div style={{ position: 'relative', flex: 1, display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
        {isLoading && (
          <div style={{ position: 'absolute', color: 'var(--faint)', fontSize: 13 }}>
            Scanning regions...
          </div>
        )}

        <ComposableMap projection="geoAlbersUsa" style={{ width: '100%', height: '100%', maxHeight: 440 }}>
          <Geographies geography={geoUrl}>
            {({ geographies }) => (
              <>
                {geographies.map((geo) => {
                  const fipsKey = String(geo.id || '').padStart(2, '0');
                  const stateAbbr =
                    fipsToState[fipsKey] ||
                    fipsToState[geo.id] ||
                    (geo.properties?.name ? stateNameToAbbr[geo.properties.name.toUpperCase()] : null);
                  const count = Number(dataMap[stateAbbr] || 0);
                  const fill =
                    count > 0
                      ? colorScale(count)
                      : isLight
                      ? 'rgba(18, 22, 20, 0.06)'
                      : 'rgba(255, 255, 255, 0.04)';

                  return (
                    <Geography
                      key={geo.rsmKey}
                      geography={geo}
                      fill={fill}
                      stroke={isLight ? 'rgba(255,255,255,0.85)' : 'rgba(255,255,255,0.16)'}
                      strokeWidth={1.1}
                      onMouseEnter={() => {
                        if (tooltipRef.current && tooltipTitleRef.current && tooltipValueRef.current) {
                          tooltipTitleRef.current.innerText = geo.properties.name || stateAbbr || 'State';
                          tooltipValueRef.current.innerText = `${count.toLocaleString()} recruiter${count === 1 ? '' : 's'}`;
                          tooltipRef.current.style.opacity = '1';
                        }
                      }}
                      onMouseLeave={() => {
                        if (tooltipRef.current) tooltipRef.current.style.opacity = '0';
                      }}
                      style={{
                        default: { outline: 'none', transition: 'fill 220ms' },
                        hover: { fill: isLight ? '#5aa6ec' : '#8cc4ff', outline: 'none', cursor: 'pointer', transition: 'fill 140ms' },
                        pressed: { outline: 'none' },
                      }}
                    />
                  );
                })}

                {geographies.map((geo) => {
                  const centroid = geoCentroid(geo);
                  const fipsKey = String(geo.id || '').padStart(2, '0');
                  const stateAbbr =
                    fipsToState[fipsKey] ||
                    fipsToState[geo.id] ||
                    (geo.properties?.name ? stateNameToAbbr[geo.properties.name.toUpperCase()] : null);
                  if (!stateAbbr) return null;

                  return (
                    <g key={`${geo.rsmKey}-name`} style={{ pointerEvents: 'none' }}>
                      {offsets[stateAbbr] ? (
                        <Annotation
                          subject={centroid}
                          dx={offsets[stateAbbr][0]}
                          dy={offsets[stateAbbr][1]}
                          connectorProps={{
                            stroke: isLight ? 'rgba(18,22,20,0.28)' : 'rgba(255,255,255,0.35)',
                            strokeWidth: 1,
                            strokeLinecap: 'round',
                          }}
                        >
                          <text x={4} fontSize={8.5} fontWeight={700} alignmentBaseline="middle" fill="var(--text)">
                            {stateAbbr}
                          </text>
                        </Annotation>
                      ) : (
                        <Marker coordinates={centroid}>
                          <text y="2" fontSize={9.5} fontWeight={700} textAnchor="middle" fill={isLight ? '#13171a' : '#f2f4f0'} style={{ textShadow: isLight ? '0 1px 2px rgba(255,255,255,0.75)' : '0 1px 3px rgba(0,0,0,0.85)' }}>
                            {stateAbbr}
                          </text>
                        </Marker>
                      )}
                    </g>
                  );
                })}
              </>
            )}
          </Geographies>
        </ComposableMap>

        <div
          ref={tooltipRef}
          style={{
            position: 'absolute',
            background: 'var(--float)',
            color: 'var(--text)',
            padding: '10px 14px',
            borderRadius: 14,
            fontSize: 12.5,
            pointerEvents: 'none',
            fontWeight: 600,
            border: '1px solid var(--line-2)',
            boxShadow: 'var(--shadow-pop)',
            whiteSpace: 'pre-line',
            textAlign: 'center',
            zIndex: 10,
            opacity: 0,
            transition: 'opacity 140ms ease-in-out',
          }}
        >
          <span
            ref={tooltipTitleRef}
            style={{ color: 'var(--faint)', fontSize: 10.5, display: 'block', marginBottom: 2, textTransform: 'uppercase', letterSpacing: '0.06em' }}
          />
          <span ref={tooltipValueRef} style={{ color: 'var(--brand)', fontSize: 14, fontWeight: 700 }} />
        </div>
      </div>

      <div
        style={{
          position: 'absolute',
          top: 76,
          right: 20,
          display: 'flex',
          flexDirection: 'column',
          alignItems: 'center',
          gap: 6,
          fontSize: 11.5,
          color: 'var(--faint)',
          fontWeight: 600,
        }}
      >
        <span>{maxCount.toLocaleString()}</span>
        <div
          style={{
            width: 8,
            height: 132,
            background: `linear-gradient(to bottom, ${rangeColors[2]}, ${rangeColors[1]}, ${rangeColors[0]})`,
            borderRadius: 999,
            border: '1px solid var(--line)',
          }}
        />
        <span>Low</span>
      </div>
    </SylvaCard>
  );
}
