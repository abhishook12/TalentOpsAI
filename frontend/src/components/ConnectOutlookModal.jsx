import React, { useState, useEffect, useRef } from 'react';
import { Mail, Laptop, Cloud, Key, Loader2, CheckCircle2, AlertCircle, X, ArrowRight } from 'lucide-react';
import api, { API as API_BASE_URL } from '../services/api';

const isLocalPcHost = () => {
  if (typeof window === 'undefined' || !window.location?.hostname) return false;
  const h = window.location.hostname;
  return h === 'localhost' || h === '127.0.0.1' || h.startsWith('192.168.') || h.startsWith('10.');
};

const ConnectOutlookModal = ({ isOpen, onClose, onSuccess, defaultTab = 'direct' }) => {
  const canUseLocalDesktop = isLocalPcHost();
  const safeDefaultTab = defaultTab === 'desktop' && !canUseLocalDesktop ? 'direct' : defaultTab;
  const [activeTab, setActiveTab] = useState(safeDefaultTab);
  const [status, setStatus] = useState('idle'); // 'idle', 'connecting', 'verifying', 'success', 'error'
  const [errorMessage, setErrorMessage] = useState('');
  const [successInfo, setSuccessInfo] = useState(null);

  // Direct credentials state (universal across all systems)
  const [directEmail, setDirectEmail] = useState('');
  const [directPassword, setDirectPassword] = useState('');
  const [directHost, setDirectHost] = useState('smtp.office365.com');
  const [directPort, setDirectPort] = useState('587');
  const [showAdvanced, setShowAdvanced] = useState(false);

  // Local desktop state (Windows 1-click)
  const [desktopEmail, setDesktopEmail] = useState('');
  const [downloadingHelper, setDownloadingHelper] = useState(false);

  const windowCheckIntervalRef = useRef(null);

  // Auto-detect server host when typing email addresses
  const handleEmailChange = (val) => {
    setDirectEmail(val);
    const lower = val.toLowerCase();
    if (lower.includes('@technovion.com')) {
      setDirectHost('mail.technovion.com');
    } else if (lower.includes('@outlook.com') || lower.includes('@hotmail.com') || lower.includes('@live.com') || lower.includes('@msn.com')) {
      setDirectHost('smtp-mail.outlook.com');
    } else if (directHost === 'smtp-mail.outlook.com' || directHost === 'mail.technovion.com') {
      setDirectHost('smtp.office365.com');
    }
  };

  // Reset state when modal is toggled
  useEffect(() => {
    if (!isOpen) {
      setStatus('idle');
      setErrorMessage('');
      setSuccessInfo(null);
      if (windowCheckIntervalRef.current) {
        clearInterval(windowCheckIntervalRef.current);
      }
    }
  }, [isOpen]);

  // Polling mechanism during OAuth verification
  useEffect(() => {
    let intervalId;
    if (status === 'verifying') {
      intervalId = setInterval(async () => {
        try {
          const res = await api.get('/bridge/status');
          if (res.data?.connected_email || res.data?.status === 'online') {
            setStatus('success');
            setSuccessInfo(res.data?.connected_email || 'Connected');
            clearInterval(intervalId);
            setTimeout(() => {
              if (onSuccess) onSuccess();
              onClose();
            }, 1500);
          }
        } catch (err) {
          console.error("Error polling bridge status:", err);
        }
      }, 1500);
    }
    
    return () => {
      if (intervalId) clearInterval(intervalId);
      if (windowCheckIntervalRef.current) clearInterval(windowCheckIntervalRef.current);
    };
  }, [status, onClose, onSuccess]);

  // Handle direct connect (Universal / Cross-platform)
  const handleDirectConnect = async (e) => {
    if (e) e.preventDefault();
    if (!directEmail || !directPassword) {
      setErrorMessage('Please provide both your email address and password / app password.');
      return;
    }
    setStatus('connecting');
    setErrorMessage('');
    try {
      const res = await api.post('/accounts/connect-local-outlook', {
        email_address: directEmail.trim(),
        password: directPassword.trim(),
        smtp_host: directHost.trim(),
        smtp_port: parseInt(directPort, 10) || 587
      });
      setStatus('success');
      setSuccessInfo(res.data?.email_address || directEmail);
      setTimeout(() => {
        if (onSuccess) onSuccess();
        onClose();
      }, 1500);
    } catch (err) {
      setStatus('idle');
      const msg = err.response?.data?.detail || err.message || 'Failed to authenticate with Outlook mail server.';
      setErrorMessage(msg);
    }
  };

  // Handle 1-Click Local Desktop Outlook
  const handleDesktopConnect = async () => {
    setStatus('connecting');
    setErrorMessage('');
    try {
      const payload = desktopEmail.trim() ? { email_address: desktopEmail.trim() } : {};
      const res = await api.post('/accounts/connect-local-outlook', payload);
      setStatus('success');
      setSuccessInfo(res.data?.email_address || 'Local Desktop Outlook Profile');
      setTimeout(() => {
        if (onSuccess) onSuccess();
        onClose();
      }, 1500);
    } catch (err) {
      setStatus('idle');
      const msg = err.response?.data?.detail || err.message || 'Failed to connect to local Outlook application.';
      setErrorMessage(msg);
    }
  };

  // Download personalized Outlook Helper zip (scoped 7-day key, no plaintext password)
  const handleDownloadHelper = async () => {
    setDownloadingHelper(true);
    setErrorMessage('');
    try {
      const res = await api.get('/bridge/download-helper', { responseType: 'blob' });
      const blob = new Blob([res.data], { type: 'application/zip' });
      const url = window.URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = 'TalentOps_Outlook_Bridge.zip';
      document.body.appendChild(a);
      a.click();
      a.remove();
      window.URL.revokeObjectURL(url);
    } catch (err) {
      const msg = err.response?.data?.detail || 'Could not create your personal helper download. Please make sure you are signed in and try again.';
      setErrorMessage(msg);
    } finally {
      setDownloadingHelper(false);
    }
  };

  // Handle Cloud OAuth Flow
  const handleOAuthConnect = () => {
    setStatus('verifying');
    setErrorMessage('');
    const token = localStorage.getItem('session_token') || sessionStorage.getItem('session_token');
    const currentOrigin = window.location.origin;
    
    const authUrl = `${API_BASE_URL}/bridge/oauth/login?token=${token}&redirect_uri=${encodeURIComponent(currentOrigin + '/profile?bridge=connected')}&popup=true`;
    
    const popupWidth = 600;
    const popupHeight = 700;
    const left = window.screen.width / 2 - popupWidth / 2;
    const top = window.screen.height / 2 - popupHeight / 2;
    
    const authWindow = window.open(
      authUrl,
      'OutlookAuth',
      `width=${popupWidth},height=${popupHeight},left=${left},top=${top},toolbar=no,menubar=no,scrollbars=yes,resizable=yes`
    );

    if (windowCheckIntervalRef.current) clearInterval(windowCheckIntervalRef.current);
    windowCheckIntervalRef.current = setInterval(() => {
      if (authWindow && authWindow.closed) {
        clearInterval(windowCheckIntervalRef.current);
        setTimeout(() => {
          setStatus((prev) => (prev === 'verifying' ? 'idle' : prev));
        }, 8000);
      }
    }, 1000);
  };

  // Handle Escape key to close
  useEffect(() => {
    if (isOpen) {
      setActiveTab(defaultTab === 'desktop' && !canUseLocalDesktop ? 'direct' : defaultTab);
      setErrorMessage('');
    }
  }, [isOpen, defaultTab, canUseLocalDesktop]);

  useEffect(() => {
    if (!isOpen) return;
    const handleKeyDown = (e) => {
      if (e.key === 'Escape' && status !== 'connecting' && status !== 'verifying') {
        onClose();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isOpen, status, onClose]);

  if (!isOpen) return null;

  return (
    <div className="fixed inset-0 z-[1000] flex items-center justify-center p-4">
      <div
        className="sylva-scrim"
        style={{ zIndex: 0 }}
        onClick={status !== 'connecting' && status !== 'verifying' ? onClose : undefined}
      />

      {/* Modal Box */}
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="connect-outlook-title"
        className="relative sylva-card w-full max-w-lg overflow-hidden flex flex-col p-0"
        style={{ background: 'var(--float, #1f2423)', zIndex: 10 }}
      >
        {/* Header */}
        <div className="px-6 py-4 border-b border-[var(--card-border)] flex items-center justify-between">
          <div className="flex items-center gap-2.5">
            <div className="w-8 h-8 rounded-lg flex items-center justify-center" style={{ background: 'var(--tone-sky-bg)', color: 'var(--tone-sky-ink)' }}>
              <Mail size={18} />
            </div>
            <div>
              <h2 id="connect-outlook-title" className="text-base font-bold text-[var(--text-primary)]">
                Connect Outlook Account
              </h2>
              <p className="text-xs text-[var(--text-secondary)]">
                Microsoft 365, Outlook.com, and Corporate Exchange
              </p>
            </div>
          </div>
          {status !== 'connecting' && status !== 'verifying' && (
            <button 
              onClick={onClose}
              className="sylva-icon-btn"
              aria-label="Close"
            >
              <X size={16} />
            </button>
          )}
        </div>

        {/* Tab Navigation */}
        {status !== 'connecting' && status !== 'verifying' && status !== 'success' && (
          <div className="flex border-b border-[var(--card-border)] p-1.5 gap-1.5 text-xs font-medium" style={{ background: 'var(--pill-bg)' }}>
            <button
              type="button"
              onClick={() => { setActiveTab('direct'); setErrorMessage(''); }}
              className={`flex-1 flex items-center justify-center gap-1.5 py-2 px-2.5 rounded-lg transition-all cursor-pointer ${
                activeTab === 'direct'
                  ? 'bg-[var(--bg-elevated)] text-[var(--text-primary)] font-semibold shadow-sm border border-[var(--card-border)]'
                  : 'text-[var(--text-secondary)] border border-transparent'
              }`}
            >
              <Key size={14} />
              <span>Direct / Any System</span>
            </button>
            {canUseLocalDesktop && (
              <button
                type="button"
                onClick={() => { setActiveTab('desktop'); setErrorMessage(''); }}
                className={`flex-1 flex items-center justify-center gap-1.5 py-2 px-2.5 rounded-lg transition-all cursor-pointer ${
                  activeTab === 'desktop'
                    ? 'bg-[var(--bg-elevated)] text-[var(--text-primary)] font-semibold shadow-sm border border-[var(--card-border)]'
                    : 'text-[var(--text-secondary)] border border-transparent'
                }`}
              >
                <Laptop size={14} />
                <span>Local Desktop</span>
              </button>
            )}
            <button
              type="button"
              onClick={() => { setActiveTab('oauth'); setErrorMessage(''); }}
              className={`flex-1 flex items-center justify-center gap-1.5 py-2 px-2.5 rounded-lg transition-all cursor-pointer ${
                activeTab === 'oauth'
                  ? 'bg-[var(--bg-elevated)] text-[var(--text-primary)] font-semibold shadow-sm border border-[var(--card-border)]'
                  : 'text-[var(--text-secondary)] border border-transparent'
              }`}
            >
              <Cloud size={14} />
              <span>Microsoft OAuth</span>
            </button>
          </div>
        )}

        {/* Body Content */}
        <div className="p-6">
          
          {(status === 'connecting' || status === 'verifying') && (
            <div className="py-10 flex flex-col items-center text-center">
              <Loader2 className="w-12 h-12 animate-spin mb-4" style={{ color: 'var(--tone-sky-ink)' }} />
              <h3 className="text-base font-semibold text-[var(--text-primary)] mb-1.5">
                {status === 'verifying' ? 'Authenticating with Microsoft...' : 'Verifying Outlook Connection...'}
              </h3>
              <p className="text-xs text-[var(--text-secondary)] max-w-sm">
                {status === 'verifying'
                  ? 'Please complete the Microsoft sign-in popup. Detecting authentication confirmation...'
                  : 'Validating credentials with Outlook mail server and synchronizing bridge...'}
              </p>
            </div>
          )}

          {status === 'success' && (
            <div className="py-10 flex flex-col items-center text-center">
              <div className="w-14 h-14 rounded-full flex items-center justify-center mb-4" style={{ background: 'var(--tone-lime-bg)', color: 'var(--tone-lime-ink)' }}>
                <CheckCircle2 size={30} />
              </div>
              <h3 className="text-base font-semibold text-[var(--text-primary)] mb-1.5">
                Outlook Connected Successfully!
              </h3>
              <p className="text-xs text-[var(--text-secondary)] max-w-sm">
                Sending account <strong className="text-[var(--text-primary)]">{successInfo}</strong> is linked and active.
              </p>
            </div>
          )}

          {status === 'idle' && (
            <>
              {activeTab === 'direct' && (
                <form onSubmit={handleDirectConnect} className="space-y-4">
                  <div className="text-xs text-[var(--text-secondary)] leading-relaxed p-3 rounded-lg border border-[var(--card-border)]" style={{ background: 'var(--tone-sky-bg)' }}>
                    <span className="font-semibold" style={{ color: 'var(--tone-sky-ink)' }}>Universal Connection:</span> Connects directly via Outlook/Office 365 secure mail gateway across any OS without tenant admin consent blocks.
                  </div>

                  <div className="space-y-1.5">
                    <label className="text-xs font-semibold text-[var(--text-secondary)]">
                      Outlook or Microsoft 365 Email
                    </label>
                    <input
                      type="email"
                      required
                      placeholder="you@company.com or you@outlook.com"
                      value={directEmail}
                      onChange={(e) => handleEmailChange(e.target.value)}
                    />
                  </div>

                  <div className="space-y-1.5">
                    <div className="flex items-center justify-between">
                      <label className="text-xs font-semibold text-[var(--text-secondary)]">
                        Password or App Password
                      </label>
                      <span className="text-[10px] text-[var(--text-muted)]">
                        (M365 App Password if 2FA active)
                      </span>
                    </div>
                    <input
                      type="password"
                      required
                      placeholder="••••••••••••"
                      value={directPassword}
                      onChange={(e) => setDirectPassword(e.target.value)}
                    />
                  </div>

                  <div className="pt-1">
                    <button
                      type="button"
                      onClick={() => setShowAdvanced(!showAdvanced)}
                      className="text-[11px] text-[var(--text-secondary)] hover:text-[var(--text-primary)] flex items-center gap-1 transition-colors cursor-pointer"
                    >
                      <span>{showAdvanced ? '− Hide Server Settings' : '+ Advanced Server Settings'}</span>
                      <span className="text-[var(--text-muted)]">({directHost}:{directPort})</span>
                    </button>
                    
                    {showAdvanced && (
                      <div className="grid grid-cols-3 gap-2 pt-2.5">
                        <div className="col-span-2 space-y-1">
                          <label className="text-[10px] uppercase font-bold text-[var(--text-muted)]">SMTP Host</label>
                          <input
                            type="text"
                            value={directHost}
                            onChange={(e) => setDirectHost(e.target.value)}
                          />
                        </div>
                        <div className="space-y-1">
                          <label className="text-[10px] uppercase font-bold text-[var(--text-muted)]">Port</label>
                          <input
                            type="text"
                            value={directPort}
                            onChange={(e) => setDirectPort(e.target.value)}
                          />
                        </div>
                      </div>
                    )}
                  </div>

                  <button
                    type="submit"
                    className="sylva-btn sylva-btn--primary w-full justify-center mt-2"
                  >
                    <span>Connect &amp; Verify Account</span>
                    <ArrowRight size={16} />
                  </button>

                  <div className="pt-3 mt-3 border-t border-[var(--card-border)] space-y-2">
                    <div className="text-xs font-semibold text-[var(--text-primary)]">
                      Don&apos;t have your Outlook email password?
                    </div>
                    <p className="text-[11px] text-[var(--text-secondary)] leading-relaxed">
                      Download your tiny 6 KB Windows helper, unzip, and double-click <strong className="text-[var(--text-primary)]">start_outlook_bridge.bat</strong>. No password typing needed — it connects automatically using a safe 7-day key, sends from your real work address, and saves emails in your Outlook Sent Items.
                    </p>
                    <button
                      type="button"
                      onClick={handleDownloadHelper}
                      disabled={downloadingHelper}
                      className="sylva-btn sylva-btn--glass w-full justify-center"
                    >
                      {downloadingHelper ? <Loader2 size={15} className="animate-spin" /> : <Laptop size={15} />}
                      <span>{downloadingHelper ? 'Preparing Your Helper...' : 'Download Outlook Helper (6 KB)'}</span>
                    </button>
                  </div>
                </form>
              )}

              {activeTab === 'desktop' && (
                <div className="space-y-4">
                  <div className="text-xs text-[var(--text-secondary)] leading-relaxed p-3 rounded-lg border border-[var(--card-border)]" style={{ background: 'var(--bg-elevated)' }}>
                    <span className="font-semibold text-[var(--text-primary)]">Local Workstation Integration:</span> Auto-detects and connects directly to the Microsoft Outlook desktop client running on this PC.
                  </div>

                  <div className="space-y-1.5">
                    <label className="text-xs font-semibold text-[var(--text-secondary)]">
                      Target Outlook Email (Optional)
                    </label>
                    <input
                      type="email"
                      placeholder="Leave blank to auto-detect active profile"
                      value={desktopEmail}
                      onChange={(e) => setDesktopEmail(e.target.value)}
                    />
                    <p className="text-[11px] text-[var(--text-muted)]">
                      If you have multiple Outlook profiles, enter the specific email you want to send from.
                    </p>
                  </div>

                  <button
                    type="button"
                    onClick={handleDesktopConnect}
                    className="sylva-btn sylva-btn--primary w-full justify-center"
                  >
                    <Laptop size={16} />
                    <span>Connect Local Desktop Outlook</span>
                  </button>
                </div>
              )}

              {activeTab === 'oauth' && (
                <div className="space-y-4 text-center py-2">
                  <div className="w-12 h-12 mx-auto rounded-full flex items-center justify-center" style={{ background: 'var(--tone-sky-bg)', color: 'var(--tone-sky-ink)' }}>
                    <Cloud size={24} />
                  </div>
                  <div>
                    <h4 className="text-sm font-semibold text-[var(--text-primary)] mb-1">
                      Microsoft 365 Cloud OAuth
                    </h4>
                    <p className="text-xs text-[var(--text-secondary)] max-w-sm mx-auto">
                      Authorize TalentOps via Microsoft&apos;s official cloud login popup.
                    </p>
                  </div>

                  <div className="text-left text-[11px] p-2.5 rounded-lg border border-[var(--card-border)]" style={{ background: 'var(--tone-sand-bg)', color: 'var(--tone-sand-ink)' }}>
                    <strong>Note:</strong> If your organization restricts third-party OAuth apps, use the <strong>Direct / Any System</strong> tab for instant connection.
                  </div>

                  <button
                    type="button"
                    onClick={handleOAuthConnect}
                    className="sylva-btn sylva-btn--primary w-full justify-center"
                  >
                    <Cloud size={16} />
                    <span>Sign in with Microsoft</span>
                  </button>
                </div>
              )}
            </>
          )}

          {/* Error Message Alert */}
          {errorMessage && (
            <div className="mt-4 p-3 bg-red-500/10 border border-red-500/20 text-red-400 rounded-lg text-xs flex items-start gap-2.5 leading-relaxed animate-in fade-in duration-200">
              <AlertCircle size={16} className="shrink-0 mt-0.5 text-red-400" />
              <div className="flex-1">
                <span>{errorMessage}</span>
              </div>
            </div>
          )}

        </div>
      </div>
    </div>
  );
};

export default ConnectOutlookModal;
