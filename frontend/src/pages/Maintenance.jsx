import React from 'react';
import { useNavigate } from '@tanstack/react-router';
import { useAuth } from '../context/AuthContext';
import { AlertTriangle, LogOut, Terminal } from 'lucide-react';
import { SylvaButton, SylvaCard } from '../components/sylva';

export default function Maintenance() {
  const { logout } = useAuth();
  const navigate = useNavigate({ from: '/' });

  const handleSignOut = async () => {
    try {
      await logout();
    } finally {
      navigate({ to: '/login' });
    }
  };

  return (
    <div
      style={{
        minHeight: '100dvh',
        display: 'grid',
        placeItems: 'center',
        padding: 20,
      }}
    >
      <SylvaCard style={{ maxWidth: 460, width: '100%', padding: 36, textAlign: 'center' }}>
        <div
          style={{
            width: 64,
            height: 64,
            background: 'var(--brand-bg)',
            border: '1px solid var(--brand-border)',
            borderRadius: 20,
            display: 'inline-grid',
            placeItems: 'center',
            marginBottom: 20,
            color: 'var(--brand)',
          }}
        >
          <Terminal size={28} />
        </div>

        <h1
          style={{
            fontFamily: 'var(--font-display)',
            fontSize: 24,
            fontWeight: 700,
            color: 'var(--text)',
            margin: '0 0 8px',
            display: 'inline-flex',
            alignItems: 'center',
            gap: 8,
          }}
        >
          <AlertTriangle size={22} style={{ color: 'var(--warning)' }} />
          <span>Development Notice</span>
        </h1>

        <p style={{ color: 'var(--muted)', margin: '0 0 22px', fontSize: 14 }}>
          TalentOps is currently undergoing scheduled platform maintenance.
        </p>

        <div
          style={{
            background: 'var(--well)',
            padding: 18,
            borderRadius: 16,
            border: '1px solid var(--line)',
            marginBottom: 24,
            textAlign: 'left',
          }}
        >
          <p style={{ fontSize: 13.5, color: 'var(--muted)', margin: '0 0 10px' }}>
            Access has been temporarily restricted while new updates are verified.
          </p>
          <p style={{ fontSize: 13.5, color: 'var(--text)', fontWeight: 600, margin: '0 0 10px' }}>
            Your account has not been deleted.
          </p>
          <p style={{ fontSize: 13.5, color: 'var(--muted)', margin: 0 }}>
            Please contact your administrator if you require immediate access.
          </p>
        </div>

        <SylvaButton variant="glass" icon={LogOut} onClick={handleSignOut} style={{ width: '100%' }}>
          Sign Out
        </SylvaButton>
      </SylvaCard>
    </div>
  );
}
