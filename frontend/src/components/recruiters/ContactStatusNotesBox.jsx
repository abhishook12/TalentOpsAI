import React, { useEffect, useState } from 'react';
import { Save } from 'lucide-react';
import api from '../../services/api';

const STATUSES = ['New', 'Contacted', 'Replied', 'Do Not Contact'];

function extractStatus(tags) {
  if (!tags || typeof tags !== 'string') return '';
  const hit = tags
    .split(',')
    .map((t) => t.trim())
    .find((t) => t.startsWith('status:'));
  return hit ? hit.slice(7).trim() : '';
}

export default function ContactStatusNotesBox({ recruiter, onNotify }) {
  const [status, setStatus] = useState('');
  const [notes, setNotes] = useState('');
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    setStatus(extractStatus(recruiter?.tags));
    setNotes(recruiter?.notes || '');
  }, [recruiter?.recruiter_id, recruiter?.tags, recruiter?.notes]);

  if (!recruiter?.recruiter_id) return null;

  const handleSave = async () => {
    setSaving(true);
    try {
      const res = await api.patch(`/recruiters/${recruiter.recruiter_id}/status-notes`, {
        status,
        notes,
      });
      if (recruiter) {
        recruiter.tags = res.data?.tags ?? recruiter.tags;
        recruiter.notes = res.data?.notes ?? recruiter.notes;
      }
      if (onNotify) onNotify('Status & note saved');
    } catch {
      if (onNotify) onNotify('Could not save note');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div
      style={{
        marginTop: 8,
        padding: 10,
        borderRadius: 'var(--radius-sm, 10px)',
        border: status === 'Do Not Contact' ? '1px solid var(--bad)' : '1px solid var(--card-border)',
        background: 'var(--well)',
        display: 'grid',
        gap: 8,
      }}
    >
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}>
        <span style={{ fontSize: 11, fontWeight: 700, color: 'var(--text-muted)' }}>Status &amp; Notes</span>
        {status === 'Do Not Contact' && (
          <span style={{ fontSize: 10, fontWeight: 700, color: 'var(--bad)' }}>DO NOT CONTACT</span>
        )}
      </div>
      <div style={{ display: 'flex', flexWrap: 'wrap', gap: 5 }}>
        {STATUSES.map((s) => {
          const active = status === s;
          return (
            <button
              key={s}
              type="button"
              onClick={() => setStatus(active ? '' : s)}
              style={{
                padding: '3px 9px',
                borderRadius: 999,
                fontSize: 11,
                fontWeight: 600,
                cursor: 'pointer',
                border: active
                  ? `1px solid ${s === 'Do Not Contact' ? 'var(--bad)' : 'var(--brand)'}`
                  : '1px solid var(--card-border)',
                background: active
                  ? (s === 'Do Not Contact' ? 'color-mix(in oklab, var(--bad) 18%, transparent)' : 'var(--brand-bg)')
                  : 'var(--bg-surface)',
                color: active
                  ? (s === 'Do Not Contact' ? 'var(--bad)' : 'var(--text-primary)')
                  : 'var(--text-secondary)',
              }}
            >
              {s}
            </button>
          );
        })}
      </div>
      <textarea
        rows={2}
        maxLength={500}
        value={notes}
        onChange={(e) => setNotes(e.target.value)}
        placeholder="Quick team note (e.g. Already emailed on Monday)..."
        style={{
          width: '100%',
          fontSize: 12,
          padding: '6px 8px',
          borderRadius: 6,
          border: '1px solid var(--card-border)',
          background: 'var(--bg-surface)',
          color: 'var(--text-primary)',
          resize: 'vertical',
        }}
      />
      <div style={{ display: 'flex', justifyContent: 'flex-end' }}>
        <button
          type="button"
          onClick={handleSave}
          disabled={saving}
          className="sylva-btn sylva-btn--glass sylva-btn--sm"
        >
          <Save size={12} />
          <span>{saving ? 'Saving...' : 'Save'}</span>
        </button>
      </div>
    </div>
  );
}
