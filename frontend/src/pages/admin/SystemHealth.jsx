import { useState, useEffect } from 'react';
import api from '../../services/api';
import { HeartPulse, Database, Server, Cpu, HardDrive, RefreshCw } from 'lucide-react';

export default function SystemHealth() {
  const [health, setHealth] = useState(null);
  const [loading, setLoading] = useState(true);

  const fetchHealth = async () => {
    setLoading(true);
    try {
      const { data } = await api.get('/health');
      setHealth(data);
    } catch (err) {
      console.error('Failed to load health metrics', err);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchHealth();
    const interval = setInterval(() => {
      if (typeof document !== 'undefined' && document.hidden) return;
      fetchHealth();
    }, 30000);
    return () => clearInterval(interval);
  }, []);

  if (loading && !health) {
    return <div style={{ padding: 40, color: 'var(--text-muted)', textAlign: 'center' }}>Loading system vitals...</div>;
  }

  return (
    <div className="page-enter" style={{ padding: '24px 16px', maxWidth: 1200, margin: '0 auto', color: 'var(--text)' }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 14, marginBottom: 24 }}>
        <div>
          <h1 style={{ margin: 0, fontSize: 26, fontWeight: 750, color: 'var(--text)', letterSpacing: '-0.02em' }}>System Health</h1>
          <p style={{ margin: '6px 0 0', color: 'var(--muted)', fontSize: 13.5 }}>Real-time infrastructure and database performance metrics.</p>
        </div>
        <button type="button" onClick={fetchHealth} className="sylva-btn sylva-btn--glass">
          <RefreshCw size={15} />
          Refresh
        </button>
      </div>

      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(240px, 1fr))', gap: 16, marginBottom: 24 }}>
        
        {/* API Status */}
        <div className="sylva-card" style={{ padding: 22 }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 10, marginBottom: 14 }}>
            <Server size={18} style={{ color: 'var(--sky)' }} />
            <span style={{ fontWeight: 650, color: 'var(--text)' }}>API Server</span>
          </div>
          <div style={{ display: 'flex', alignItems: 'flex-end', gap: 12 }}>
            <div style={{ fontSize: 30, fontWeight: 750, color: health?.status === 'healthy' ? 'var(--good)' : (health?.status === 'warning' ? 'var(--warning)' : 'var(--bad)') }}>
              {health?.status === 'healthy' ? 'Online' : (health?.status === 'warning' ? 'Warning' : 'Degraded')}
            </div>
          </div>
          <div style={{ fontSize: 12.5, color: 'var(--muted)', marginTop: 8 }}>Environment: {health?.environment || 'Production'}</div>
        </div>

        {/* Database Status */}
        <div className="sylva-card" style={{ padding: 22 }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 10, marginBottom: 14 }}>
            <Database size={18} style={{ color: 'var(--brand)' }} />
            <span style={{ fontWeight: 650, color: 'var(--text)' }}>Database (PostgreSQL)</span>
          </div>
          <div style={{ display: 'flex', alignItems: 'flex-end', gap: 12 }}>
            <div style={{ fontSize: 30, fontWeight: 750, color: health?.components?.database?.status === 'healthy' ? 'var(--good)' : 'var(--bad)' }}>
              {health?.components?.database?.status === 'healthy' ? 'Connected' : 'Error'}
            </div>
          </div>
          <div style={{ fontSize: 12.5, color: 'var(--muted)', marginTop: 8 }}>{health?.components?.database?.message || '---'}</div>
        </div>

        {/* CPU */}
        <div className="sylva-card" style={{ padding: 22 }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 10, marginBottom: 14 }}>
            <Cpu size={18} style={{ color: 'var(--violet)' }} />
            <span style={{ fontWeight: 650, color: 'var(--text)' }}>Disk Usage</span>
          </div>
          <div style={{ display: 'flex', alignItems: 'flex-end', gap: 12 }}>
            <div style={{ fontSize: 30, fontWeight: 750, color: 'var(--text)' }}>
              {health?.components?.disk?.percent ?? 0}%
            </div>
          </div>
          <div style={{ width: '100%', height: 6, background: 'var(--well)', borderRadius: 99, marginTop: 12, overflow: 'hidden' }}>
            <div style={{ width: `${health?.components?.disk?.percent ?? 0}%`, height: '100%', background: 'var(--brand)', borderRadius: 99 }} />
          </div>
        </div>

        {/* Memory */}
        <div className="sylva-card" style={{ padding: 22 }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 10, marginBottom: 14 }}>
            <HardDrive size={18} style={{ color: 'var(--brand)' }} />
            <span style={{ fontWeight: 650, color: 'var(--text)' }}>Memory Usage</span>
          </div>
          <div style={{ display: 'flex', alignItems: 'flex-end', gap: 12 }}>
            <div style={{ fontSize: 30, fontWeight: 750, color: 'var(--text)' }}>
              {health?.components?.memory?.percent ?? 0}%
            </div>
          </div>
          <div style={{ width: '100%', height: 6, background: 'var(--well)', borderRadius: 99, marginTop: 12, overflow: 'hidden' }}>
            <div style={{ width: `${health?.components?.memory?.percent ?? 0}%`, height: '100%', background: 'var(--sky)', borderRadius: 99 }} />
          </div>
        </div>

      </div>
    </div>
  );
}
