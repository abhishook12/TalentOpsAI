import { toast } from 'react-hot-toast'
import React, { useEffect, useState } from 'react';
import { Loader2 } from 'lucide-react';
import api from '../../services/api';
const SessionManagement = () => {
  const [sessions, setSessions] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);

  const fetchSessions = async () => {
    try {
      setLoading(true);
      const { data } = await api.get('/auth/sessions');
      setSessions(data.sessions || []);
      setError(null);
    } catch (err) {
      setError(err?.response?.data?.detail || 'Failed to load sessions');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchSessions();
  }, []);

  const handleLogout = async (sessionId) => {
    try {
      await api.delete(`/auth/sessions/${sessionId}`);
      fetchSessions();
    } catch (err) {
      toast.error(err?.response?.data?.detail || 'Failed to logout session');
    }
  };

  if (loading) {
    return (
      <div className="page-enter" style={{ display: 'grid', placeItems: 'center', minHeight: '60vh', color: 'var(--muted)', gap: 10 }}>
        <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 10 }}>
          <Loader2 size={24} className="animate-spin" style={{ color: 'var(--brand)' }} />
          <span>Loading sessions...</span>
        </div>
      </div>
    );
  }

  return (
    <div className="page-enter" style={{ maxWidth: 640, margin: '32px auto', padding: '0 20px' }}>
      <h2 style={{ fontSize: 22, fontWeight: 700, color: 'var(--text)', marginBottom: 20, letterSpacing: '-0.02em' }}>Active Sessions</h2>
      {error && (
        <div style={{ background: 'color-mix(in srgb, var(--bad) 12%, transparent)', border: '1px solid color-mix(in srgb, var(--bad) 28%, transparent)', color: 'var(--bad)', padding: '12px 16px', borderRadius: 12, marginBottom: 18, fontSize: 13.5 }}>
          {error}
        </div>
      )}

      <div className="sylva-card" style={{ padding: 0, overflow: 'hidden' }}>
        <ul style={{ listStyle: 'none', margin: 0, padding: 0 }}>
          {sessions.map((session, index) => (
            <li key={session.id} style={{
              display: 'flex',
              justifyContent: 'space-between',
              alignItems: 'center',
              gap: 12,
              flexWrap: 'wrap',
              padding: '18px 20px',
              borderBottom: index < sessions.length - 1 ? '1px solid var(--line)' : 'none',
            }}>
              <div>
                <p style={{ margin: '0 0 4px 0', color: 'var(--text)', fontSize: 15, fontWeight: 600 }}>
                  {session.browser || 'Unknown Device'} · <span style={{ fontFamily: 'var(--mono)', fontSize: 13 }}>{session.ip_address}</span>
                </p>
                <p style={{ margin: '0 0 8px 0', color: 'var(--muted)', fontSize: 13 }}>
                  Started: {new Date(session.created_at).toLocaleString()}
                </p>
                {session.is_current && (
                  <span className="sylva-badge sylva-badge--lime">
                    Current Session
                  </span>
                )}
              </div>
              {!session.is_current && (
                <button
                  type="button"
                  onClick={() => handleLogout(session.id)}
                  className="sylva-btn sylva-btn--sm sylva-btn--danger"
                >
                  Revoke
                </button>
              )}
            </li>
          ))}
          {sessions.length === 0 && (
            <li style={{ padding: 32, textAlign: 'center', color: 'var(--muted)', fontSize: 14 }}>No active sessions found.</li>
          )}
        </ul>
      </div>
    </div>
  );
};

export default SessionManagement;
