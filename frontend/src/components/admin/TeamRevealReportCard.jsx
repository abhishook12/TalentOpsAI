import React, { useEffect, useState } from 'react';
import { Eye, RefreshCw } from 'lucide-react';
import api from '../../services/api';

export default function TeamRevealReportCard() {
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  const loadReport = async () => {
    setLoading(true);
    setError('');
    try {
      const res = await api.get('/actions/team-report');
      setData(res.data || null);
    } catch (e) {
      setError(e?.response?.data?.detail || 'Could not load reveal report.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadReport();
  }, []);

  const users = data?.users || [];
  const totals = data?.totals || { reveals_today: 0, reveals_total: 0, campaigns_count: 0 };

  return (
    <div className="sylva-card" style={{ padding: 20, marginTop: 18 }}>
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 12, marginBottom: 14, flexWrap: 'wrap' }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
          <Eye size={18} style={{ color: 'var(--brand)' }} />
          <div>
            <div style={{ fontSize: 15, fontWeight: 700, color: 'var(--text)' }}>Team Reveal &amp; Work Report</div>
            <div style={{ fontSize: 12, color: 'var(--muted)' }}>
              Today: {totals.reveals_today} reveals · All time: {totals.reveals_total} reveals · {totals.campaigns_count} campaigns
            </div>
          </div>
        </div>
        <button
          type="button"
          onClick={loadReport}
          disabled={loading}
          className="sylva-btn sylva-btn--glass sylva-btn--sm"
        >
          <RefreshCw size={13} className={loading ? 'animate-spin' : ''} />
          <span>Refresh</span>
        </button>
      </div>

      {error ? (
        <div style={{ fontSize: 12.5, color: 'var(--bad)' }}>{error}</div>
      ) : loading && !data ? (
        <div style={{ fontSize: 12.5, color: 'var(--muted)' }}>Loading report...</div>
      ) : users.length === 0 ? (
        <div style={{ fontSize: 12.5, color: 'var(--muted)' }}>No reveals logged yet. Click Reveal on Recruiter Search to start tracking.</div>
      ) : (
        <div style={{ overflowX: 'auto' }}>
          <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 13 }}>
            <thead>
              <tr style={{ textAlign: 'left', color: 'var(--muted)', borderBottom: '1px solid var(--card-border)' }}>
                <th style={{ padding: '8px 10px' }}>User</th>
                <th style={{ padding: '8px 10px' }}>Reveals Today</th>
                <th style={{ padding: '8px 10px' }}>Total Reveals</th>
                <th style={{ padding: '8px 10px' }}>Campaigns</th>
                <th style={{ padding: '8px 10px' }}>Last Reveal</th>
              </tr>
            </thead>
            <tbody>
              {users.map((u) => (
                <tr key={u.user_email} style={{ borderBottom: '1px solid var(--line)' }}>
                  <td style={{ padding: '9px 10px', color: 'var(--text)', fontWeight: 600 }}>{u.user_email}</td>
                  <td style={{ padding: '9px 10px', color: 'var(--tone-lime-ink, var(--text))', fontWeight: 700 }}>{u.reveals_today}</td>
                  <td style={{ padding: '9px 10px', color: 'var(--text)' }}>{u.reveals_total}</td>
                  <td style={{ padding: '9px 10px', color: 'var(--text)' }}>{u.campaigns_count}</td>
                  <td style={{ padding: '9px 10px', color: 'var(--muted)', fontSize: 12 }}>
                    {u.last_reveal_at ? new Date(u.last_reveal_at).toLocaleString() : '—'}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
