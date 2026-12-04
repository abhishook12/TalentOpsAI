import React, { useEffect } from 'react';
import { SylvaDialog } from '../sylva';

const SHORTCUTS = [
  { keys: ['⌘', 'K'], description: 'Open Global Command Palette & Search' },
  { keys: ['/'], description: 'Quick-open Search Palette' },
  { keys: ['⌘', 'B'], description: 'Toggle Expanded Sidebar & Compact Dock' },
  { keys: ['?'], description: 'Show / Hide Keyboard Shortcuts' },
  { keys: ['↑', '↓'], description: 'Move through Palette Results' },
  { keys: ['Enter'], description: 'Execute Selected Action or Record' },
  { keys: ['Esc'], description: 'Close Active Modal, Drawer, or Menu' },
];

export default function ShortcutsModal({ isOpen, onClose }) {
  useEffect(() => {
    const onKeyDown = (e) => {
      if (e.key === '?') {
        const tag = document.activeElement?.tagName;
        if (tag === 'INPUT' || tag === 'TEXTAREA' || document.activeElement?.isContentEditable) return;
        e.preventDefault();
        window.dispatchEvent(new CustomEvent('talentops:toggle-shortcuts'));
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);

  return (
    <SylvaDialog
      isOpen={isOpen}
      onClose={onClose}
      title="Keyboard Shortcuts"
      subtitle="Navigate TalentOps at keyboard speed."
      maxWidth={460}
    >
      <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
        {SHORTCUTS.map((item, i) => (
          <div
            key={i}
            style={{
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              gap: 12,
              padding: '10px 12px',
              borderRadius: 14,
              background: 'var(--well)',
              border: '1px solid var(--line)',
            }}
          >
            <span style={{ fontSize: 13.5, color: 'var(--text)', fontWeight: 500 }}>
              {item.description}
            </span>
            <span style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}>
              {item.keys.map((k, ki) => (
                <kbd key={ki} className="sylva-kbd">
                  {k}
                </kbd>
              ))}
            </span>
          </div>
        ))}
      </div>
    </SylvaDialog>
  );
}
