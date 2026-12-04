import React, { useEffect, useRef } from 'react';
import { X, Mail, ArrowRight } from 'lucide-react';
import { API, getStoredToken } from '../services/api';
import toast from 'react-hot-toast';

export function openOAuthConnectPopup(selectedProvider, { onSuccess } = {}) {
  const token = getStoredToken() || '';
  const endpoint = selectedProvider === 'google' ? 'google/login' : 'oauth/login';
  const w = window.open(
    `${API}/bridge/${endpoint}?popup=true&token=${encodeURIComponent(token)}`,
    'Connect Account',
    'width=500,height=650,scrollbars=yes,resizable=yes'
  );

  let resolved = false;
  let pollTimer = null;

  const messageListener = (event) => {
    if (event.data === 'oauth_success') handleSuccess();
  };

  const handleSuccess = () => {
    if (resolved) return;
    resolved = true;
    window.removeEventListener('message', messageListener);
    if (pollTimer) clearInterval(pollTimer);
    toast.success(`Successfully connected ${selectedProvider === 'google' ? 'Gmail' : 'Microsoft Outlook'} account!`);
    if (onSuccess) onSuccess();
  };

  window.addEventListener('message', messageListener);

  if (w) {
    pollTimer = setInterval(() => {
      try {
        if (w.closed) {
          clearInterval(pollTimer);
          window.removeEventListener('message', messageListener);
        }
      } catch (_) {
        // cross-origin access denied — popup is still open, keep polling
      }
    }, 500);
  }

  setTimeout(() => {
    if (!resolved) {
      window.removeEventListener('message', messageListener);
      if (pollTimer) clearInterval(pollTimer);
    }
  }, 5 * 60 * 1000);
}

export default function ConnectionWizard({ onClose, onSuccess, initialProvider = null }) {
  const autoLaunchedRef = useRef(false);

  useEffect(() => {
    if (initialProvider && !autoLaunchedRef.current) {
      autoLaunchedRef.current = true;
      openOAuthConnectPopup(initialProvider, { onSuccess });
    }
  }, [initialProvider, onSuccess]);

  const handleOAuthConnect = (selectedProvider) => {
    openOAuthConnectPopup(selectedProvider, { onSuccess });
  };

  const ProviderCard = ({ name, icon, onClick, bgColor, textColor }) => (
    <button
      type="button"
      onClick={onClick}
      style={{
        display: 'flex',
        alignItems: 'center',
        gap: 16,
        padding: '16px 20px',
        background: 'var(--bg-base)',
        border: '1px solid var(--card-border)',
        borderRadius: 12,
        width: '100%',
        cursor: 'pointer',
        transition: 'all 0.2s',
        textAlign: 'left',
      }}
      onMouseEnter={(e) => {
        e.currentTarget.style.borderColor = 'var(--brand)';
        e.currentTarget.style.background = 'var(--bg-hover)';
      }}
      onMouseLeave={(e) => {
        e.currentTarget.style.borderColor = 'var(--card-border)';
        e.currentTarget.style.background = 'var(--bg-base)';
      }}
    >
      <div
        style={{
          width: 40,
          height: 40,
          borderRadius: 8,
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          background: bgColor,
          color: textColor,
        }}
      >
        {icon}
      </div>
      <div style={{ flex: 1 }}>
        <div style={{ fontSize: 16, fontWeight: 600, color: 'var(--text-primary)' }}>{name}</div>
      </div>
      <ArrowRight size={18} style={{ color: 'var(--text-secondary)' }} />
    </button>
  );

  return (
    <div
      className="sylva-scrim"
      style={{ zIndex: 1000, display: 'flex', alignItems: 'center', justifyContent: 'center', padding: 16 }}
      onClick={onClose}
    >
      <div
        className="sylva-card"
        style={{
          background: 'var(--float)',
          padding: 28,
          width: 480,
          maxWidth: '100%',
          maxHeight: '90dvh',
          overflowY: 'auto',
          position: 'relative',
        }}
        onClick={(e) => e.stopPropagation()}
      >
        <button
          onClick={onClose}
          className="sylva-icon-btn"
          style={{ position: 'absolute', top: 16, right: 16 }}
          aria-label="Close"
        >
          <X size={16} />
        </button>

        <h2 style={{ margin: '0 0 18px', fontSize: 22, fontWeight: 700, color: 'var(--text-primary)' }}>
          Connect a Sending Account
        </h2>

        <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
          <ProviderCard
            name="Microsoft Outlook / 365 (OAuth)"
            icon={<Mail size={20} />}
            bgColor="var(--tone-sky-bg)"
            textColor="var(--tone-sky-ink)"
            onClick={() => handleOAuthConnect('microsoft')}
          />
          <ProviderCard
            name="Gmail (OAuth)"
            icon={<Mail size={20} />}
            bgColor="var(--tone-coral-bg)"
            textColor="var(--tone-coral-ink)"
            onClick={() => handleOAuthConnect('google')}
          />
        </div>
      </div>
    </div>
  );
}
