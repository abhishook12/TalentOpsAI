import React, { useId, useState } from 'react';
import { Loader2, Search, X } from 'lucide-react';

/**
 * Sylva Page Header with animated marker underline & contextual actions.
 */
export function SylvaPageHeader({
  eyebrow,
  title,
  highlight,
  highlightTone = 'lime',
  subtitle,
  actions,
  className = '',
}) {
  const renderTitle = () => {
    if (!highlight || typeof title !== 'string' || !title.includes(highlight)) {
      return title;
    }
    const idx = title.indexOf(highlight);
    const before = title.slice(0, idx);
    const after = title.slice(idx + highlight.length);
    const markClass =
      highlightTone && highlightTone !== 'lime'
        ? `sylva-phead__mark sylva-phead__mark--${highlightTone}`
        : 'sylva-phead__mark';

    return (
      <>
        {before}
        <span className="sylva-phead__mark-wrap">
          {highlight}
          <span className={markClass} aria-hidden="true" />
        </span>
        {after}
      </>
    );
  };

  return (
    <div className={`sylva-phead ${className}`}>
      <div style={{ minWidth: 0 }}>
        {eyebrow && (
          <div className="sylva-eyebrow" style={{ padding: '0 0 4px' }}>
            {eyebrow}
          </div>
        )}
        <h1 className="sylva-phead__title">{renderTitle()}</h1>
        {subtitle && <p className="sylva-phead__sub">{subtitle}</p>}
      </div>
      {actions && <div className="sylva-phead__actions">{actions}</div>}
    </div>
  );
}

/**
 * Sylva Frosted-Glass Container Card.
 */
export function SylvaCard({
  children,
  title,
  subtitle,
  actions,
  solid = false,
  className = '',
  style = {},
  stagger = false,
  ...rest
}) {
  return (
    <section
      className={`sylva-card ${solid ? 'sylva-card--solid' : ''} ${className}`}
      style={style}
      {...(stagger ? { 'data-sylva-stagger': '' } : {})}
      {...rest}
    >
      {(title || actions || subtitle) && (
        <div className="sylva-card__head">
          <div style={{ minWidth: 0 }}>
            {title && <h2 className="sylva-card__title">{title}</h2>}
            {subtitle && (
              <p style={{ margin: '3px 0 0', fontSize: 12.5, color: 'var(--faint)' }}>
                {subtitle}
              </p>
            )}
          </div>
          {actions && <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>{actions}</div>}
        </div>
      )}
      {children}
    </section>
  );
}

/**
 * Unified Pill Button with loading state and semantic variants.
 */
export function SylvaButton({
  children,
  variant = 'glass',
  size = 'md',
  loading = false,
  disabled = false,
  icon: Icon,
  type = 'button',
  className = '',
  style = {},
  ...rest
}) {
  const variantClass = `sylva-btn--${variant}`;
  const sizeClass = size === 'sm' ? 'sylva-btn--sm' : '';
  return (
    <button
      type={type}
      disabled={disabled || loading}
      className={`sylva-btn ${variantClass} ${sizeClass} ${className}`}
      style={style}
      {...rest}
    >
      {loading ? (
        <Loader2 size={15} className="animate-spin" aria-hidden="true" />
      ) : Icon ? (
        <Icon size={size === 'sm' ? 14 : 15} strokeWidth={2} aria-hidden="true" />
      ) : null}
      {children && <span>{children}</span>}
    </button>
  );
}

/**
 * Accessible Circular Icon Button.
 */
export function SylvaIconButton({
  label,
  icon: Icon,
  children,
  active = false,
  badgeDot = false,
  className = '',
  style = {},
  ...rest
}) {
  return (
    <button
      type="button"
      aria-label={label}
      title={label}
      className={`sylva-circle-btn ${active ? 'is-active' : ''} ${className}`}
      style={style}
      {...rest}
    >
      {Icon ? <Icon size={18} strokeWidth={1.9} aria-hidden="true" /> : children}
      {badgeDot && (
        <span
          aria-hidden="true"
          style={{
            position: 'absolute',
            top: 8,
            right: 8,
            width: 7,
            height: 7,
            borderRadius: '50%',
            background: 'var(--coral)',
            boxShadow: '0 0 0 2px var(--solid)',
          }}
        />
      )}
    </button>
  );
}

/**
 * Status / Semantic Pill Badge (never color-only: optionally pairs icon or status dot).
 */
export function SylvaBadge({
  children,
  tone = 'neutral',
  dot = false,
  icon: Icon,
  className = '',
  style = {},
}) {
  const toneClass = tone && tone !== 'neutral' ? `sylva-badge--${tone}` : '';
  const dotColors = {
    lime: 'var(--good)',
    sky: 'var(--sky)',
    coral: 'var(--bad)',
    sand: 'var(--warning)',
    neutral: 'var(--faint)',
  };

  return (
    <span className={`sylva-badge ${toneClass} ${className}`} style={style}>
      {dot && (
        <span
          aria-hidden="true"
          style={{
            width: 6,
            height: 6,
            borderRadius: '50%',
            background: dotColors[tone] || dotColors.neutral,
          }}
        />
      )}
      {Icon && <Icon size={12} strokeWidth={2.2} aria-hidden="true" />}
      <span>{children}</span>
    </span>
  );
}

/**
 * Accessible Pill Toggle Switch.
 */
export function SylvaSwitch({ checked, onChange, label, id: providedId, className = '' }) {
  const autoId = useId();
  const id = providedId || autoId;
  return (
    <button
      id={id}
      type="button"
      role="switch"
      aria-checked={Boolean(checked)}
      aria-label={label}
      onClick={() => onChange && onChange(!checked)}
      className={`sylva-switch ${className}`}
    >
      <span className="sylva-switch__thumb" />
    </button>
  );
}

/**
 * Lightweight Accessible Tooltip Wrapper.
 */
export function SylvaTooltip({ text, children }) {
  const [visible, setVisible] = useState(false);
  if (!text) return children;
  return (
    <span
      style={{ position: 'relative', display: 'inline-flex', alignItems: 'center' }}
      onMouseEnter={() => setVisible(true)}
      onMouseLeave={() => setVisible(false)}
      onFocus={() => setVisible(true)}
      onBlur={() => setVisible(false)}
    >
      {children}
      {visible && (
        <span
          role="tooltip"
          style={{
            position: 'absolute',
            bottom: 'calc(100% + 8px)',
            left: '50%',
            transform: 'translateX(-50%)',
            padding: '5px 10px',
            borderRadius: 10,
            background: 'var(--float)',
            border: '1px solid var(--line-2)',
            boxShadow: 'var(--shadow-pop)',
            color: 'var(--text)',
            fontSize: 12,
            fontWeight: 600,
            whiteSpace: 'nowrap',
            pointerEvents: 'none',
            zIndex: 95,
          }}
        >
          {text}
        </span>
      )}
    </span>
  );
}

/**
 * Form Field Wrapper with Label, Hint & Inline Error Messaging.
 */
export function SylvaFormField({ label, htmlFor, error, hint, required = false, children, style = {} }) {
  return (
    <div className={`sylva-field ${error ? 'is-bad' : ''}`} style={style}>
      {label && (
        <label htmlFor={htmlFor} className="sylva-field__label">
          {label}
          {required && (
            <span style={{ color: 'var(--bad)', marginLeft: 3 }} aria-hidden="true">
              *
            </span>
          )}
        </label>
      )}
      {children}
      {error ? (
        <span className="sylva-field__error" role="alert">
          {error}
        </span>
      ) : hint ? (
        <span style={{ fontSize: 12, color: 'var(--faint)' }}>{hint}</span>
      ) : null}
    </div>
  );
}

/**
 * Frosted Pill Search Input with clear action & optional shortcut hint.
 */
export function SylvaSearchInput({
  value,
  onChange,
  onClear,
  placeholder = 'Search...',
  shortcutHint,
  ariaLabel,
  className = '',
  style = {},
  inputProps = {},
}) {
  return (
    <div
      className={className}
      style={{
        position: 'relative',
        display: 'flex',
        alignItems: 'center',
        width: '100%',
        ...style,
      }}
    >
      <Search
        size={15}
        style={{
          position: 'absolute',
          left: 14,
          color: 'var(--faint)',
          pointerEvents: 'none',
        }}
        aria-hidden="true"
      />
      <input
        type="text"
        value={value}
        onChange={onChange}
        placeholder={placeholder}
        aria-label={ariaLabel || placeholder}
        style={{
          width: '100%',
          height: 40,
          minHeight: 40,
          borderRadius: 'var(--r-pill)',
          paddingLeft: 38,
          paddingRight: value || shortcutHint ? 62 : 16,
          background: 'var(--glass-2)',
          border: '1px solid var(--rim)',
          color: 'var(--text)',
          fontSize: 13.5,
        }}
        {...inputProps}
      />
      {value ? (
        <button
          type="button"
          aria-label="Clear search"
          onClick={() => (onClear ? onClear() : onChange && onChange({ target: { value: '' } }))}
          style={{
            position: 'absolute',
            right: 10,
            width: 24,
            height: 24,
            borderRadius: '50%',
            display: 'grid',
            placeItems: 'center',
            background: 'var(--well)',
            color: 'var(--muted)',
            cursor: 'pointer',
          }}
        >
          <X size={13} />
        </button>
      ) : shortcutHint ? (
        <span className="sylva-kbd" style={{ position: 'absolute', right: 10 }}>
          {shortcutHint}
        </span>
      ) : null}
    </div>
  );
}

/**
 * Reusable LinkedIn Glyph Icon (lucide-react v1+ omits brand icons).
 */
export function LinkedInIcon({ size = 14, style = {} }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="currentColor"
      aria-hidden="true"
      style={style}
    >
      <path d="M19 3a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h14m-.5 15.5v-5.3a3.26 3.26 0 0 0-3.26-3.26c-.85 0-1.84.52-2.28 1.3v-1.11h-2.79v8.37h2.79v-4.93c0-.77.62-1.4 1.39-1.4a1.4 1.4 0 0 1 1.4 1.4v4.93h2.75M6.88 8.56a1.68 1.68 0 0 0 1.68-1.68c0-.93-.75-1.69-1.68-1.69a1.69 1.69 0 0 0-1.69 1.69c0 .93.76 1.68 1.69 1.68m1.39 9.94v-8.37H5.5v8.37h2.77z" />
    </svg>
  );
}
