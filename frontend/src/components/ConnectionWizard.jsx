import React, { useState } from 'react';
import { X, Mail, ArrowRight } from 'lucide-react';
import api, { API, getStoredToken } from '../services/api';
import toast from 'react-hot-toast';

export default function ConnectionWizard({ onClose, onSuccess }) {
  const [step, setStep] = useState('provider'); // provider, smtp_form
  const [provider, setProvider] = useState(null); // 'google', 'microsoft', 'yahoo', 'custom'
  const [isLoading, setIsLoading] = useState(false);
  
  const [smtpData, setSmtpData] = useState({
    email_address: '',
    display_name: '',
    smtp_host: '',
    smtp_port: '587',
    smtp_user: '',
    smtp_pass: ''
  });

  const handleOAuthConnect = (selectedProvider) => {
    setProvider(selectedProvider);
    // Use the canonical getStoredToken() — same function used by Axios interceptors,
    // handles legacy_admin_bypass_token, auth_session fallback, etc.
    const token = getStoredToken() || '';
    const endpoint = selectedProvider === 'google' ? 'google/login' : 'oauth/login';
    const w = window.open(`${API}/bridge/${endpoint}?popup=true&token=${encodeURIComponent(token)}`, 'Connect Account', 'width=500,height=650,scrollbars=yes,resizable=yes');
    
    let resolved = false;

    const handleSuccess = () => {
      if (resolved) return;
      resolved = true;
      window.removeEventListener('message', messageListener);
      if (pollTimer) clearInterval(pollTimer);
      toast.success(`Successfully connected ${selectedProvider === 'google' ? 'Gmail' : 'Microsoft Outlook'} account!`);
      onSuccess();
    };

    // Primary: listen for postMessage from the popup success page
    const messageListener = (event) => {
      if (event.data === 'oauth_success') handleSuccess();
    };
    window.addEventListener('message', messageListener);

    // Fallback: poll every 500ms in case postMessage is blocked (cross-origin quirks)
    let pollTimer = null;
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

    // Cleanup after 5 minutes regardless
    setTimeout(() => {
      if (!resolved) {
        window.removeEventListener('message', messageListener);
        if (pollTimer) clearInterval(pollTimer);
      }
    }, 5 * 60 * 1000);
  };

  const handleConnectLocalOutlook = async () => {
    const t = toast.loading('Connecting to local Outlook desktop application...');
    try {
      const res = await api.post('/accounts/connect-local-outlook');
      toast.success(`Connected to Outlook: ${res.data.email_address}!`, { id: t });
      if (onSuccess) onSuccess();
      onClose();
    } catch (err) {
      toast.error(err.response?.data?.detail || 'Failed to connect to local Outlook', { id: t });
    }
  };

  const handleSmtpSubmit = async (e) => {
    e.preventDefault();
    setIsLoading(true);
    try {
      await api.post('/accounts/smtp', {
        email_address: smtpData.email_address,
        display_name: smtpData.display_name,
        smtp_host: smtpData.smtp_host,
        smtp_port: parseInt(smtpData.smtp_port, 10),
        smtp_user: smtpData.smtp_user,
        smtp_pass: smtpData.smtp_pass
      });
      toast.success('Successfully connected SMTP account!');
      onSuccess();
    } catch (err) {
      toast.error(err.response?.data?.detail || 'SMTP Connection Failed');
    } finally {
      setIsLoading(false);
    }
  };

  const ProviderCard = ({ name, description, icon, onClick, bgColor, textColor }) => (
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
        textAlign: 'left'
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
      <div style={{
        width: 40, height: 40, borderRadius: 8, display: 'flex', alignItems: 'center', justifyContent: 'center',
        background: bgColor, color: textColor
      }}>
        {icon}
      </div>
      <div style={{ flex: 1 }}>
        <div style={{ fontSize: 16, fontWeight: 600, color: 'var(--text-primary)' }}>{name}</div>
        <div style={{ fontSize: 13, color: 'var(--text-secondary)' }}>{description || `Connect ${name}`}</div>
      </div>
      <ArrowRight size={18} style={{ color: 'var(--text-secondary)' }} />
    </button>
  );

  return (
    <div className="sylva-scrim" style={{ zIndex: 1000, display: 'flex', alignItems: 'center', justifyContent: 'center', padding: 16 }} onClick={onClose}>
      <div className="sylva-card" style={{ background: 'var(--float)', padding: 28, width: 480, maxWidth: '100%', maxHeight: '90dvh', overflowY: 'auto', position: 'relative' }} onClick={(e) => e.stopPropagation()}>
        <button onClick={onClose} className="sylva-icon-btn" style={{ position: 'absolute', top: 16, right: 16 }} aria-label="Close">
          <X size={16} />
        </button>
        
        <h2 style={{ margin: '0 0 6px', fontSize: 22, fontWeight: 700, color: 'var(--text-primary)' }}>Connect a Sending Account</h2>
        <p style={{ color: 'var(--text-secondary)', marginBottom: 20, fontSize: 13.5 }}>Choose the email provider you want to connect.</p>
        
        {step === 'provider' && (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
            <ProviderCard 
              name="Desktop Outlook (1-Click Local Connect)" 
              description="Sends via your local Outlook app — emails land in Sent Items instantly"
              icon={<Mail size={20} />} 
              bgColor="var(--tone-sky-bg)" 
              textColor="var(--tone-sky-ink)" 
              onClick={handleConnectLocalOutlook} 
            />
            <ProviderCard 
              name="Gmail (App Password - Recommended)" 
              description="Genuine Gmail delivery, permanent connection, zero proxy"
              icon={<Mail size={20} />} 
              bgColor="var(--tone-coral-bg)" 
              textColor="var(--tone-coral-ink)" 
              onClick={() => {
                setProvider('google');
                setSmtpData(prev => ({ 
                  ...prev, 
                  smtp_host: 'smtp.gmail.com', 
                  smtp_port: '587' 
                }));
                setStep('smtp_form');
              }} 
            />
            <ProviderCard 
              name="Gmail (1-Click OAuth)" 
              description="Connect via Google login popup"
              icon={<Mail size={20} />} 
              bgColor="var(--tone-coral-bg)" 
              textColor="var(--tone-coral-ink)" 
              onClick={() => handleOAuthConnect('google')} 
            />
            <ProviderCard 
              name="Microsoft Outlook / 365 (Direct / App Password - Recommended)" 
              description="Direct connection for any PC, Mac, Linux, or remote workstation"
              icon={<Mail size={20} />} 
              bgColor="var(--tone-sky-bg)" 
              textColor="var(--tone-sky-ink)" 
              onClick={() => {
                setProvider('microsoft');
                setSmtpData(prev => ({ 
                  ...prev, 
                  smtp_host: 'smtp.office365.com', 
                  smtp_port: '587' 
                }));
                setStep('smtp_form');
              }} 
            />
            <ProviderCard 
              name="Microsoft Outlook / 365 (Cloud OAuth)" 
              description="For @outlook.com or Microsoft 365 work accounts via popup"
              icon={<Mail size={20} />} 
              bgColor="var(--tone-sky-bg)" 
              textColor="var(--tone-sky-ink)" 
              onClick={() => handleOAuthConnect('microsoft')} 
            />
            <ProviderCard 
              name="Yahoo Mail" 
              description="Connect via Yahoo App Password"
              icon={<Mail size={20} />} 
              bgColor="rgba(96, 1, 210, 0.1)" 
              textColor="#6001d2" 
              onClick={() => {
                setProvider('yahoo');
                setSmtpData(prev => ({ ...prev, smtp_host: 'smtp.mail.yahoo.com', smtp_port: '587' }));
                setStep('smtp_form');
              }} 
            />
            <ProviderCard 
              name="Custom SMTP" 
              description="Connect any corporate SMTP mail server"
              icon={<Mail size={20} />} 
              bgColor="var(--bg-hover)" 
              textColor="var(--text-primary)" 
              onClick={() => {
                setProvider('custom');
                setStep('smtp_form');
              }} 
            />
          </div>
        )}

        {step === 'smtp_form' && (
          <form onSubmit={handleSmtpSubmit} style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
            <button 
              type="button" 
              onClick={() => setStep('provider')} 
              style={{ background: 'none', border: 'none', color: 'var(--brand)', cursor: 'pointer', textAlign: 'left', padding: 0, fontSize: 14, fontWeight: 500 }}
            >
              ← Back to Providers
            </button>
            
            <div style={{ padding: '12px 16px', background: 'var(--brand-bg)', color: 'var(--brand)', borderRadius: 8, fontSize: 14, marginBottom: 8 }}>
              Configure SMTP for <strong>{provider.toUpperCase()}</strong>.
            </div>
            
            <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
              <label style={{ fontSize: 13, fontWeight: 600, color: 'var(--text-secondary)' }}>Email Address</label>
              <input value={smtpData.email_address} onChange={e => setSmtpData({...smtpData, email_address: e.target.value, smtp_user: e.target.value})} placeholder="you@company.com" style={{ padding: '10px 14px', borderRadius: 6, border: '1px solid var(--card-border)', background: 'var(--bg-base)' }} required type="email" />
            </div>
            
            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 16 }}>
              <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
                <label style={{ fontSize: 13, fontWeight: 600, color: 'var(--text-secondary)' }}>Display Name</label>
                <input value={smtpData.display_name} onChange={e => setSmtpData({...smtpData, display_name: e.target.value})} placeholder="John Doe" style={{ padding: '10px 14px', borderRadius: 6, border: '1px solid var(--card-border)', background: 'var(--bg-base)', color: 'var(--text-primary)' }} />
              </div>
              <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
                <label style={{ fontSize: 13, fontWeight: 600, color: 'var(--text-secondary)' }}>SMTP Username</label>
                <input value={smtpData.smtp_user} onChange={e => setSmtpData({...smtpData, smtp_user: e.target.value})} style={{ padding: '10px 14px', borderRadius: 6, border: '1px solid var(--card-border)', background: 'var(--bg-base)', color: 'var(--text-primary)' }} required />
              </div>
            </div>

            <div style={{ display: 'grid', gridTemplateColumns: '1fr 100px', gap: 16 }}>
              <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
                <label style={{ fontSize: 13, fontWeight: 600, color: 'var(--text-secondary)' }}>SMTP Host</label>
                <input value={smtpData.smtp_host} onChange={e => setSmtpData({...smtpData, smtp_host: e.target.value})} placeholder="smtp.example.com" style={{ padding: '10px 14px', borderRadius: 6, border: '1px solid var(--card-border)', background: 'var(--bg-base)', color: 'var(--text-primary)' }} required />
              </div>
              <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
                <label style={{ fontSize: 13, fontWeight: 600, color: 'var(--text-secondary)' }}>Port</label>
                <input value={smtpData.smtp_port} onChange={e => setSmtpData({...smtpData, smtp_port: e.target.value})} placeholder="587" style={{ padding: '10px 14px', borderRadius: 6, border: '1px solid var(--card-border)', background: 'var(--bg-base)', color: 'var(--text-primary)' }} required />
              </div>
            </div>

            <div style={{ display: 'flex', flexDirection: 'column', gap: 6, marginBottom: 16 }}>
              <label style={{ fontSize: 13, fontWeight: 600, color: 'var(--text-secondary)' }}>App Password / SMTP Password</label>
              <input type="password" value={smtpData.smtp_pass} onChange={e => setSmtpData({...smtpData, smtp_pass: e.target.value})} placeholder="••••••••" style={{ padding: '10px 14px', borderRadius: 6, border: '1px solid var(--card-border)', background: 'var(--bg-base)', color: 'var(--text-primary)' }} required />
              {provider === 'google' && <div style={{ fontSize: 12, color: 'var(--text-secondary)' }}>For Gmail, you must use an <a href="https://myaccount.google.com/apppasswords" target="_blank" rel="noreferrer" style={{ color: 'var(--brand)' }}>App Password</a>.</div>}
              {provider === 'microsoft' && <div style={{ fontSize: 12, color: 'var(--text-secondary)' }}>For Outlook / Microsoft 365, enter your account password or an App Password (if 2FA is active).</div>}
            </div>

            <button type="submit" disabled={isLoading} className="btn-primary" style={{ padding: 14, fontSize: 15, display: 'flex', justifyContent: 'center', alignItems: 'center' }}>
              {isLoading ? 'Connecting...' : 'Connect Account'}
            </button>
          </form>
        )}
      </div>
    </div>
  );
}
