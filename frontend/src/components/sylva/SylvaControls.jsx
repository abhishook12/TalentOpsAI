import React, { useEffect, useRef, useState } from 'react';
import { Calendar, Check, ChevronDown, X } from 'lucide-react';
import { useSlidingThumb } from '../../motion/sylvaMotion';

/**
 * Pill Tabs / Segmented Control with GSAP spring active thumb.
 */
export function SylvaSegmented({
  items = [],
  value,
  onChange,
  variant = 'tabs',
  ariaLabel = 'View selector',
  className = '',
  style = {},
}) {
  const containerRef = useRef(null);
  const thumbRef = useRef(null);

  useSlidingThumb(containerRef, thumbRef, '.is-active', [value, items.length]);

  const wrapperClass = variant === 'seg' ? 'sylva-seg' : 'sylva-tabs';
  const btnClass = variant === 'seg' ? 'sylva-seg__btn' : 'sylva-tabs__btn';

  return (
    <div
      ref={containerRef}
      role="tablist"
      aria-label={ariaLabel}
      className={`${wrapperClass} ${className}`}
      style={style}
    >
      <span
        ref={thumbRef}
        aria-hidden="true"
        style={{
          position: 'absolute',
          top: 0,
          left: 0,
          borderRadius: 'var(--r-pill)',
          background: variant === 'seg' ? 'var(--text)' : 'var(--glass-3)',
          boxShadow:
            variant === 'seg'
              ? '0 4px 12px -4px rgba(0,0,0,0.3)'
              : 'inset 0 1px 0 var(--rim), 0 4px 12px -4px rgba(0,0,0,0.2)',
          pointerEvents: 'none',
          opacity: 0,
        }}
      />
      {items.map((item, idx) => {
        const key = item.value ?? item.id;
        const active = String(key) === String(value);
        const Icon = item.icon;
        const handleTabKeyDown = (e) => {
          if (!items.length) return;
          let nextIdx = null;
          if (e.key === 'ArrowRight') nextIdx = (idx + 1) % items.length;
          else if (e.key === 'ArrowLeft') nextIdx = (idx - 1 + items.length) % items.length;
          else if (e.key === 'Home') nextIdx = 0;
          else if (e.key === 'End') nextIdx = items.length - 1;
          if (nextIdx === null) return;
          e.preventDefault();
          const nextItem = items[nextIdx];
          const nextKey = nextItem.value ?? nextItem.id;
          if (onChange) onChange(nextKey);
          const tabButtons = e.currentTarget.parentElement?.querySelectorAll('[role="tab"]');
          tabButtons?.[nextIdx]?.focus();
        };
        return (
          <button
            key={key}
            type="button"
            role="tab"
            aria-selected={active}
            tabIndex={active ? 0 : -1}
            onClick={() => onChange && onChange(key)}
            onKeyDown={handleTabKeyDown}
            className={`${btnClass} ${active ? 'is-active' : ''}`}
            style={{
              background: 'transparent',
              boxShadow: 'none',
              color: active
                ? variant === 'seg'
                  ? 'var(--bg)'
                  : 'var(--text)'
                : 'var(--muted)',
            }}
          >
            {Icon && <Icon size={14} strokeWidth={2} aria-hidden="true" />}
            <span>{item.label}</span>
            {item.count != null && (
              <span
                style={{
                  fontSize: 11,
                  padding: '1px 6px',
                  borderRadius: 999,
                  background: active ? 'var(--well-2)' : 'var(--well)',
                  color: active && variant === 'seg' ? 'var(--bg)' : 'var(--muted)',
                }}
              >
                {item.count}
              </span>
            )}
          </button>
        );
      })}
    </div>
  );
}

export function SylvaTabs(props) {
  return <SylvaSegmented variant="tabs" {...props} />;
}

/**
 * Floating Popover Dropdown Menu with Escape & outside-click dismissal.
 */
export function SylvaDropdown({
  trigger,
  items = [],
  align = 'right',
  width = 232,
  footer,
}) {
  const [open, setOpen] = useState(false);
  const rootRef = useRef(null);

  useEffect(() => {
    if (!open) return undefined;
    const onDocDown = (e) => {
      if (rootRef.current && !rootRef.current.contains(e.target)) {
        setOpen(false);
      }
    };
    const onKey = (e) => {
      if (e.key === 'Escape') setOpen(false);
    };
    document.addEventListener('mousedown', onDocDown);
    window.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('mousedown', onDocDown);
      window.removeEventListener('keydown', onKey);
    };
  }, [open]);

  return (
    <div ref={rootRef} style={{ position: 'relative', display: 'inline-flex' }}>
      <div onClick={() => setOpen((o) => !o)}>{trigger}</div>
      {open && (
        <div
          role="menu"
          style={{
            position: 'absolute',
            top: 'calc(100% + 8px)',
            [align]: 0,
            width,
            padding: 8,
            borderRadius: 'var(--r-popover)',
            background: 'var(--float)',
            border: '1px solid var(--line-2)',
            boxShadow: 'var(--shadow-pop)',
            zIndex: 85,
            display: 'flex',
            flexDirection: 'column',
            gap: 2,
          }}
        >
          {items.map((item, idx) => {
            if (item.divider) {
              return <div key={`div-${idx}`} style={{ height: 1, background: 'var(--line)', margin: '4px 6px' }} />;
            }
            if (item.header) {
              return (
                <div
                  key={`hdr-${idx}`}
                  style={{
                    padding: '6px 10px 4px',
                    fontSize: 11.5,
                    color: 'var(--faint)',
                    fontWeight: 600,
                  }}
                >
                  {item.header}
                </div>
              );
            }
            const Icon = item.icon;
            return (
              <button
                key={item.id || item.label || idx}
                type="button"
                role="menuitem"
                onClick={() => {
                  setOpen(false);
                  if (item.onClick) item.onClick();
                }}
                style={{
                  width: '100%',
                  display: 'flex',
                  alignItems: 'center',
                  gap: 10,
                  padding: '8px 10px',
                  borderRadius: 11,
                  background: 'transparent',
                  color: item.danger ? 'var(--bad)' : 'var(--text)',
                  fontSize: 13.5,
                  fontWeight: 500,
                  cursor: 'pointer',
                  textAlign: 'left',
                  transition: 'background 0.14s var(--ease)',
                }}
                onMouseEnter={(e) => {
                  e.currentTarget.style.background = 'var(--well)';
                }}
                onMouseLeave={(e) => {
                  e.currentTarget.style.background = 'transparent';
                }}
              >
                {Icon && <Icon size={15} style={{ color: item.danger ? 'var(--bad)' : 'var(--muted)' }} />}
                <span style={{ flex: 1 }}>{item.label}</span>
                {item.shortcut && <span className="sylva-kbd">{item.shortcut}</span>}
              </button>
            );
          })}
          {footer}
        </div>
      )}
    </div>
  );
}

/**
 * Reusable Accessible Multi-Select Filter Dropdown.
 */
export function SylvaMultiSelect({
  options = [],
  value = [],
  onChange,
  placeholder = 'Select options...',
  label,
  style = {},
}) {
  const [open, setOpen] = useState(false);
  const rootRef = useRef(null);
  const selectedSet = new Set((value || []).map(String));

  useEffect(() => {
    if (!open) return undefined;
    const onOutside = (e) => {
      if (rootRef.current && !rootRef.current.contains(e.target)) setOpen(false);
    };
    const onKey = (e) => {
      if (e.key === 'Escape') setOpen(false);
    };
    document.addEventListener('mousedown', onOutside);
    window.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('mousedown', onOutside);
      window.removeEventListener('keydown', onKey);
    };
  }, [open]);

  const toggleVal = (val) => {
    const strVal = String(val);
    const next = selectedSet.has(strVal)
      ? (value || []).filter((v) => String(v) !== strVal)
      : [...(value || []), val];
    onChange && onChange(next);
  };

  return (
    <div ref={rootRef} style={{ position: 'relative', display: 'inline-block', minWidth: 190, ...style }}>
      <button
        type="button"
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-label={label || placeholder}
        onClick={() => setOpen((o) => !o)}
        style={{
          width: '100%',
          minHeight: 40,
          padding: '6px 12px',
          borderRadius: 'var(--r-input)',
          background: 'var(--glass-2)',
          border: '1px solid var(--line)',
          color: 'var(--text)',
          fontSize: 13.5,
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          gap: 8,
          cursor: 'pointer',
        }}
      >
        <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', color: selectedSet.size ? 'var(--text)' : 'var(--faint)' }}>
          {selectedSet.size ? `${selectedSet.size} selected` : placeholder}
        </span>
        <div style={{ display: 'flex', alignItems: 'center', gap: 4 }}>
          {selectedSet.size > 0 && (
            <span
              role="button"
              tabIndex={0}
              aria-label="Clear selection"
              onClick={(e) => {
                e.stopPropagation();
                onChange && onChange([]);
              }}
              onKeyDown={(e) => {
                if (e.key === 'Enter' || e.key === ' ') {
                  e.stopPropagation();
                  onChange && onChange([]);
                }
              }}
              style={{ display: 'grid', placeItems: 'center', padding: 2, color: 'var(--faint)' }}
            >
              <X size={13} />
            </span>
          )}
          <ChevronDown size={15} style={{ color: 'var(--faint)', transform: open ? 'rotate(180deg)' : 'none', transition: 'transform 0.18s' }} />
        </div>
      </button>
      {open && (
        <div
          role="listbox"
          aria-multiselectable="true"
          style={{
            position: 'absolute',
            top: 'calc(100% + 6px)',
            left: 0,
            minWidth: '100%',
            maxHeight: 240,
            overflowY: 'auto',
            padding: 6,
            borderRadius: 'var(--r-popover)',
            background: 'var(--float)',
            border: '1px solid var(--line-2)',
            boxShadow: 'var(--shadow-pop)',
            zIndex: 85,
          }}
        >
          {options.map((opt) => {
            const val = opt.value ?? opt;
            const text = opt.label ?? opt;
            const checked = selectedSet.has(String(val));
            return (
              <button
                key={String(val)}
                type="button"
                role="option"
                aria-selected={checked}
                onClick={() => toggleVal(val)}
                style={{
                  width: '100%',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  gap: 8,
                  padding: '8px 10px',
                  borderRadius: 10,
                  background: checked ? 'var(--brand-bg)' : 'transparent',
                  color: checked ? 'var(--brand)' : 'var(--text)',
                  fontSize: 13,
                  fontWeight: checked ? 600 : 400,
                  cursor: 'pointer',
                  textAlign: 'left',
                }}
              >
                <span>{text}</span>
                {checked && <Check size={14} />}
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
}

/**
 * Reusable Styled Date Input with clear icon.
 */
export function SylvaDatePicker({ value, onChange, label, min, max, style = {} }) {
  return (
    <div style={{ position: 'relative', display: 'inline-flex', alignItems: 'center', ...style }}>
      <Calendar
        size={14}
        aria-hidden="true"
        style={{ position: 'absolute', left: 12, color: 'var(--faint)', pointerEvents: 'none' }}
      />
      <input
        type="date"
        aria-label={label || 'Select date'}
        value={value || ''}
        min={min}
        max={max}
        onChange={(e) => onChange && onChange(e.target.value)}
        style={{ paddingLeft: 34, minHeight: 40, borderRadius: 'var(--r-input)' }}
      />
    </div>
  );
}
