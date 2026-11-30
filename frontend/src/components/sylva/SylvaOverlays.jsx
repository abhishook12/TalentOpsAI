import React, { useEffect, useRef } from 'react';
import { X } from 'lucide-react';
import { SylvaButton, SylvaIconButton } from './SylvaPrimitives';

/**
 * Floating Rounded Glass Drawer (460px desktop inset, responsive bottom sheet on <=760px).
 * Supports Escape-to-close, scrim click dismissal, and focus restoration.
 */
export function SylvaDrawer({
  isOpen,
  onClose,
  title,
  subtitle,
  headerActions,
  footer,
  wide = false,
  children,
}) {
  const panelRef = useRef(null);
  const previousFocusRef = useRef(null);

  useEffect(() => {
    if (!isOpen) return undefined;
    previousFocusRef.current = document.activeElement;
    const onKey = (e) => {
      if (e.key === 'Escape') onClose && onClose();
    };
    window.addEventListener('keydown', onKey);
    const timer = setTimeout(() => {
      if (panelRef.current) panelRef.current.focus();
    }, 30);

    return () => {
      window.removeEventListener('keydown', onKey);
      clearTimeout(timer);
      if (previousFocusRef.current && typeof previousFocusRef.current.focus === 'function') {
        previousFocusRef.current.focus();
      }
    };
  }, [isOpen, onClose]);

  if (!isOpen) return null;

  return (
    <>
      <div className="sylva-scrim" onClick={onClose} aria-hidden="true" />
      <aside
        ref={panelRef}
        role="dialog"
        aria-modal="true"
        aria-label={typeof title === 'string' ? title : 'Details drawer'}
        tabIndex={-1}
        className={`sylva-drawer ${wide ? 'sylva-drawer--wide' : ''}`}
      >
        <div
          style={{
            padding: '18px 20px',
            borderBottom: '1px solid var(--line)',
            display: 'flex',
            alignItems: 'flex-start',
            justifyContent: 'space-between',
            gap: 12,
            flexShrink: 0,
          }}
        >
          <div style={{ minWidth: 0 }}>
            {title && (
              <h2 style={{ margin: 0, fontSize: 18, fontWeight: 700, color: 'var(--text)' }}>
                {title}
              </h2>
            )}
            {subtitle && (
              <p style={{ margin: '3px 0 0', fontSize: 13, color: 'var(--muted)' }}>{subtitle}</p>
            )}
          </div>
          <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexShrink: 0 }}>
            {headerActions}
            <SylvaIconButton label="Close drawer" icon={X} onClick={onClose} />
          </div>
        </div>
        <div style={{ flex: 1, minHeight: 0, overflowY: 'auto', padding: '18px 20px' }}>
          {children}
        </div>
        {footer && (
          <div
            style={{
              padding: '14px 20px',
              borderTop: '1px solid var(--line)',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'flex-end',
              gap: 8,
              flexShrink: 0,
            }}
          >
            {footer}
          </div>
        )}
      </aside>
    </>
  );
}

/**
 * Centered Floating Sylva Modal Dialog (switches to bottom sheet on mobile).
 */
export function SylvaDialog({
  isOpen,
  onClose,
  title,
  subtitle,
  maxWidth = 540,
  footer,
  children,
}) {
  const dialogRef = useRef(null);

  useEffect(() => {
    if (!isOpen) return undefined;
    const onKey = (e) => {
      if (e.key === 'Escape') onClose && onClose();
    };
    window.addEventListener('keydown', onKey);
    const t = setTimeout(() => {
      if (dialogRef.current) dialogRef.current.focus();
    }, 20);
    return () => {
      window.removeEventListener('keydown', onKey);
      clearTimeout(t);
    };
  }, [isOpen, onClose]);

  if (!isOpen) return null;

  return (
    <>
      <div className="sylva-scrim" onClick={onClose} aria-hidden="true" />
      <div
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        aria-label={typeof title === 'string' ? title : 'Dialog'}
        tabIndex={-1}
        className="sylva-modal"
        style={{ width: `min(${maxWidth}px, calc(100vw - 32px))` }}
        onClick={(e) => e.stopPropagation()}
      >
        <div
          style={{
            padding: '18px 22px',
            borderBottom: '1px solid var(--line)',
            display: 'flex',
            alignItems: 'flex-start',
            justifyContent: 'space-between',
            gap: 12,
          }}
        >
          <div style={{ minWidth: 0 }}>
            {title && (
              <h2 style={{ margin: 0, fontSize: 18, fontWeight: 700, color: 'var(--text)' }}>
                {title}
              </h2>
            )}
            {subtitle && (
              <p style={{ margin: '4px 0 0', fontSize: 13, color: 'var(--muted)' }}>{subtitle}</p>
            )}
          </div>
          <SylvaIconButton label="Close dialog" icon={X} onClick={onClose} />
        </div>
        <div style={{ flex: 1, minHeight: 0, overflowY: 'auto', padding: '18px 22px' }}>
          {children}
        </div>
        {footer && (
          <div
            style={{
              padding: '14px 22px',
              borderTop: '1px solid var(--line)',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'flex-end',
              gap: 8,
            }}
          >
            {footer}
          </div>
        )}
      </div>
    </>
  );
}

/**
 * Reusable Confirmation Dialog for destructive/important actions.
 */
export function SylvaConfirmDialog({
  isOpen,
  onClose,
  onConfirm,
  title = 'Confirm action',
  message,
  confirmLabel = 'Confirm',
  cancelLabel = 'Cancel',
  destructive = false,
  loading = false,
}) {
  return (
    <SylvaDialog
      isOpen={isOpen}
      onClose={onClose}
      title={title}
      maxWidth={440}
      footer={
        <>
          <SylvaButton variant="ghost" onClick={onClose} disabled={loading}>
            {cancelLabel}
          </SylvaButton>
          <SylvaButton
            variant={destructive ? 'danger' : 'primary'}
            onClick={onConfirm}
            loading={loading}
          >
            {confirmLabel}
          </SylvaButton>
        </>
      }
    >
      <p style={{ margin: 0, fontSize: 14, color: 'var(--muted)', lineHeight: 1.55 }}>{message}</p>
    </SylvaDialog>
  );
}

/**
 * Floating Context Menu rendered at pointer coordinates.
 */
export function SylvaContextMenu({ position, onClose, items = [] }) {
  useEffect(() => {
    if (!position) return undefined;
    const dismiss = () => onClose && onClose();
    const onKey = (e) => {
      if (e.key === 'Escape') dismiss();
    };
    window.addEventListener('click', dismiss);
    window.addEventListener('keydown', onKey);
    return () => {
      window.removeEventListener('click', dismiss);
      window.removeEventListener('keydown', onKey);
    };
  }, [position, onClose]);

  if (!position) return null;

  return (
    <div
      role="menu"
      style={{
        position: 'fixed',
        top: Math.min(position.y, window.innerHeight - 240),
        left: Math.min(position.x, window.innerWidth - 220),
        width: 210,
        padding: 6,
        borderRadius: 'var(--r-popover)',
        background: 'var(--float)',
        border: '1px solid var(--line-2)',
        boxShadow: 'var(--shadow-pop)',
        zIndex: 96,
      }}
      onClick={(e) => e.stopPropagation()}
    >
      {items.map((item, idx) => {
        const Icon = item.icon;
        return (
          <button
            key={item.id || idx}
            type="button"
            role="menuitem"
            onClick={() => {
              onClose && onClose();
              item.onClick && item.onClick();
            }}
            style={{
              width: '100%',
              display: 'flex',
              alignItems: 'center',
              gap: 9,
              padding: '8px 10px',
              borderRadius: 10,
              background: 'transparent',
              color: item.danger ? 'var(--bad)' : 'var(--text)',
              fontSize: 13,
              fontWeight: 500,
              cursor: 'pointer',
              textAlign: 'left',
            }}
            onMouseEnter={(e) => {
              e.currentTarget.style.background = 'var(--well)';
            }}
            onMouseLeave={(e) => {
              e.currentTarget.style.background = 'transparent';
            }}
          >
            {Icon && <Icon size={14} />}
            <span>{item.label}</span>
          </button>
        );
      })}
    </div>
  );
}
