import React from 'react';
import { ArrowDown, ArrowUp, ArrowUpDown, ChevronLeft, ChevronRight } from 'lucide-react';
import { useTheme } from '../../context/ThemeContext';
import AnimatedNumber from '../ui/AnimatedNumber';
import { EmptyState } from '../ui/EmptyState';
import { SkeletonRow } from '../ui/Skeleton';
import { SylvaBadge, SylvaCard } from './SylvaPrimitives';

/**
 * Dynamic chart palette harmonizing Sylva Milk-Glass & Smoked-Glass themes.
 */
export function useSylvaChartPalette() {
  const { theme } = useTheme();
  const isLight = theme === 'light';
  return {
    sky: isLight ? '#3f8ee0' : '#8cc4ff',
    lime: isLight ? '#7eb318' : '#c4ef4f',
    coral: isLight ? '#d95b3c' : '#ff9a7c',
    sand: isLight ? '#b88324' : '#e9d3a0',
    violet: isLight ? '#6f5ca0' : '#c4b5d9',
    grid: isLight ? 'rgba(18, 22, 20, 0.08)' : 'rgba(255, 255, 255, 0.08)',
    axis: isLight ? '#58615b' : '#9aa29c',
    tooltipBg: isLight ? '#fbfcfa' : '#1f2423',
    tooltipBorder: isLight ? 'rgba(18, 22, 20, 0.16)' : 'rgba(255, 255, 255, 0.16)',
    text: isLight ? '#13171a' : '#f2f4f0',
  };
}

/**
 * Sylva Tinted KPI Metric Display Card with optional AnimatedNumber & Meter Bar.
 */
export function SylvaMetricCard({
  label,
  value,
  numericValue,
  formatValue,
  delta,
  deltaTone = 'lime',
  subtitle,
  tone = 'neutral',
  progress,
  icon: Icon,
  onClick,
  style = {},
}) {
  const toneClass = tone && tone !== 'neutral' ? `sylva-metric--${tone}` : '';
  const meterColor =
    tone === 'coral'
      ? 'var(--coral)'
      : tone === 'sky'
      ? 'var(--sky)'
      : tone === 'sand'
      ? 'var(--sand)'
      : 'var(--lime)';

  return (
    <div
      data-sylva-stagger=""
      onClick={onClick}
      role={onClick ? 'button' : undefined}
      tabIndex={onClick ? 0 : undefined}
      onKeyDown={
        onClick
          ? (e) => {
              if (e.key === 'Enter' || e.key === ' ') {
                e.preventDefault();
                onClick();
              }
            }
          : undefined
      }
      className={`sylva-metric ${toneClass}`}
      style={{ cursor: onClick ? 'pointer' : 'default', ...style }}
    >
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 10 }}>
        <span className="sylva-metric__label">{label}</span>
        {Icon && (
          <span
            style={{
              width: 30,
              height: 30,
              borderRadius: 10,
              display: 'grid',
              placeItems: 'center',
              background: 'var(--glass-2)',
              color: 'var(--text)',
              border: '1px solid var(--rim)',
            }}
            aria-hidden="true"
          >
            <Icon size={15} strokeWidth={2} />
          </span>
        )}
      </div>

      <div style={{ display: 'flex', alignItems: 'baseline', justifyContent: 'space-between', gap: 10, flexWrap: 'wrap' }}>
        <div className="sylva-metric__val">
          {typeof numericValue === 'number' ? (
            <AnimatedNumber value={numericValue} formatter={formatValue} />
          ) : (
            value
          )}
        </div>
        {delta && <SylvaBadge tone={deltaTone}>{delta}</SylvaBadge>}
      </div>

      {typeof progress === 'number' && (
        <div className="sylva-meter">
          <div
            data-sylva-bar=""
            className="sylva-meter__fill"
            style={{
              width: `${Math.max(0, Math.min(100, progress))}%`,
              background: meterColor,
            }}
          />
        </div>
      )}

      {subtitle && (
        <div style={{ fontSize: 12, color: 'var(--faint)', lineHeight: 1.35 }}>{subtitle}</div>
      )}
    </div>
  );
}

/**
 * Unified Chart Container Card.
 */
export function SylvaChartCard({ title, subtitle, actions, loading = false, height = 260, children, style = {} }) {
  return (
    <SylvaCard title={title} subtitle={subtitle} actions={actions} stagger style={style}>
      {loading ? (
        <div style={{ height, display: 'flex', flexDirection: 'column', justifyContent: 'center' }}>
          <SkeletonRow rows={4} gap={14} height={22} />
        </div>
      ) : (
        <div style={{ width: '100%', height }}>{children}</div>
      )}
    </SylvaCard>
  );
}

/**
 * Reusable Table Filter Strip.
 */
export function SylvaFilterBar({ left, right, style = {} }) {
  return (
    <div
      style={{
        display: 'flex',
        flexWrap: 'wrap',
        alignItems: 'center',
        justifyContent: 'space-between',
        gap: 10,
        padding: '12px 16px',
        borderRadius: 'var(--r-card)',
        background: 'var(--glass)',
        border: '1px solid var(--rim)',
        boxShadow: 'var(--shadow)',
        ...style,
      }}
    >
      <div style={{ display: 'flex', alignItems: 'center', flexWrap: 'wrap', gap: 8, flex: 1, minWidth: 220 }}>
        {left}
      </div>
      {right && (
        <div style={{ display: 'flex', alignItems: 'center', flexWrap: 'wrap', gap: 8 }}>{right}</div>
      )}
    </div>
  );
}

/**
 * Pagination Bar with accessible prev/next controls and page summary.
 */
export function SylvaPagination({
  page,
  totalPages,
  totalItems,
  pageSize,
  onPageChange,
}) {
  if (!totalPages || totalPages <= 1) return null;
  const start = (page - 1) * pageSize + 1;
  const end = Math.min(page * pageSize, totalItems || page * pageSize);

  return (
    <div
      style={{
        display: 'flex',
        flexWrap: 'wrap',
        alignItems: 'center',
        justifyContent: 'space-between',
        gap: 12,
        padding: '12px 16px',
        borderTop: '1px solid var(--line)',
        fontSize: 13,
        color: 'var(--muted)',
      }}
    >
      <span>
        {totalItems != null ? `Showing ${start.toLocaleString()}–${end.toLocaleString()} of ${totalItems.toLocaleString()}` : `Page ${page} of ${totalPages}`}
      </span>
      <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
        <button
          type="button"
          className="sylva-btn sylva-btn--glass sylva-btn--sm"
          disabled={page <= 1}
          onClick={() => onPageChange(page - 1)}
          aria-label="Previous page"
        >
          <ChevronLeft size={14} />
          <span>Prev</span>
        </button>
        <span style={{ padding: '0 8px', fontWeight: 600, color: 'var(--text)' }}>
          {page} / {totalPages}
        </span>
        <button
          type="button"
          className="sylva-btn sylva-btn--glass sylva-btn--sm"
          disabled={page >= totalPages}
          onClick={() => onPageChange(page + 1)}
          aria-label="Next page"
        >
          <span>Next</span>
          <ChevronRight size={14} />
        </button>
      </div>
    </div>
  );
}

/**
 * Reusable Sylva Data Table supporting sorting, bulk selection, sticky headers,
 * loading skeletons, empty state, and responsive mobile card stacking.
 */
export function SylvaDataTable({
  columns = [],
  rows = [],
  rowKey = (r, i) => r.id ?? i,
  loading = false,
  emptyTitle = 'No matching records',
  emptyDescription,
  emptyAction,
  sortKey,
  sortDir = 'desc',
  onSort,
  selectedKeys,
  onToggleSelect,
  onToggleAll,
  onRowClick,
  stackOnMobile = true,
  stickyHeader = false,
  footer,
}) {
  const hasSelection = Boolean(onToggleSelect);
  const allSelected =
    hasSelection &&
    rows.length > 0 &&
    rows.every((r, idx) => selectedKeys?.has(rowKey(r, idx)));

  if (loading) {
    return (
      <div className="sylva-table-wrap" style={{ padding: 20 }}>
        <SkeletonRow rows={6} gap={14} height={24} />
      </div>
    );
  }

  if (!rows || rows.length === 0) {
    return (
      <div className="sylva-table-wrap" style={{ padding: 12 }}>
        <EmptyState title={emptyTitle} description={emptyDescription} action={emptyAction} />
      </div>
    );
  }

  return (
    <div className="sylva-table-wrap">
      <table className={`sylva-table ${stackOnMobile ? 'sylva-table--stack' : ''}`}>
        <thead
          style={
            stickyHeader
              ? { position: 'sticky', top: 0, zIndex: 5, backdropFilter: 'blur(12px)' }
              : undefined
          }
        >
          <tr>
            {hasSelection && (
              <th style={{ width: 42 }}>
                <input
                  type="checkbox"
                  checked={allSelected}
                  onChange={() => onToggleAll && onToggleAll()}
                  aria-label="Select all visible rows"
                />
              </th>
            )}
            {columns.map((col) => {
              const sortable = Boolean(col.sortable && onSort);
              const isSorted = sortKey === (col.sortKey || col.key);
              return (
                <th
                  key={col.key}
                  style={{ textAlign: col.align || 'left', width: col.width }}
                >
                  {sortable ? (
                    <button
                      type="button"
                      onClick={() => onSort(col.sortKey || col.key)}
                      style={{
                        display: 'inline-flex',
                        alignItems: 'center',
                        gap: 5,
                        background: 'transparent',
                        color: isSorted ? 'var(--text)' : 'inherit',
                        fontWeight: 700,
                        textTransform: 'inherit',
                        letterSpacing: 'inherit',
                        fontSize: 'inherit',
                        cursor: 'pointer',
                        padding: 0,
                      }}
                    >
                      <span>{col.label}</span>
                      {isSorted ? (
                        sortDir === 'asc' ? <ArrowUp size={13} /> : <ArrowDown size={13} />
                      ) : (
                        <ArrowUpDown size={12} style={{ opacity: 0.45 }} />
                      )}
                    </button>
                  ) : (
                    col.label
                  )}
                </th>
              );
            })}
          </tr>
        </thead>
        <tbody>
          {rows.map((row, idx) => {
            const key = rowKey(row, idx);
            const isSelected = selectedKeys?.has(key);
            return (
              <tr
                key={key}
                onClick={onRowClick ? () => onRowClick(row, idx) : undefined}
                style={{
                  cursor: onRowClick ? 'pointer' : 'default',
                  background: isSelected ? 'var(--brand-bg)' : undefined,
                }}
              >
                {hasSelection && (
                  <td data-label="Select" onClick={(e) => e.stopPropagation()}>
                    <input
                      type="checkbox"
                      checked={Boolean(isSelected)}
                      onChange={() => onToggleSelect(key, row)}
                      aria-label={`Select row ${idx + 1}`}
                    />
                  </td>
                )}
                {columns.map((col) => (
                  <td
                    key={col.key}
                    data-label={col.label}
                    style={{ textAlign: col.align || 'left' }}
                  >
                    {col.render ? col.render(row, idx) : row[col.key]}
                  </td>
                ))}
              </tr>
            );
          })}
        </tbody>
      </table>
      {footer}
    </div>
  );
}
