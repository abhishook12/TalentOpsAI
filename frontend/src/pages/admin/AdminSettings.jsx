import { toast } from 'react-hot-toast'
import { useState, useEffect } from 'react';
import api, { getErrorMessage } from '../../services/api';
import { Save, ShieldCheck, Mail, Globe, Lock, HardDrive, RefreshCw } from 'lucide-react';

export default function AdminSettings() {
  const [activeTab, setActiveTab] = useState('general');
  const [settings, setSettings] = useState({
    general_platformName: 'TalentOps',
    general_timezone: 'UTC',
    general_language: 'en-US',
    auth_googleEnabled: true,
    auth_microsoftEnabled: false,
    auth_sessionTimeout: 60,
    email_smtpStatus: 'connected',
    email_defaultSender: 'noreply@talentops.ai',
    sec_rateLimits: 100,
    sec_ipWhitelist: '',
    sys_dataRetentionDays: 365
  });
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    loadSettings();
  }, []);

  const loadSettings = async () => {
    setLoading(true);
    try {
      const { data } = await api.get('/admin/settings');
      if (data && Object.keys(data).length > 0) {
        setSettings(prev => ({ ...prev, ...data }));
      }
    } catch (err) {
      console.error('Settings not loaded from server, using defaults.', err);
    } finally {
      setLoading(false);
    }
  };

  const handleSave = async () => {
    setSaving(true);
    try {
      await api.post('/admin/settings', settings);
      toast.success('Settings saved successfully!');
    } catch (err) {
      toast.error(getErrorMessage(err, 'Failed to save settings'));
    } finally {
      setSaving(false);
    }
  };

  const handleChange = (key, value) => {
    setSettings(prev => ({ ...prev, [key]: value }));
  };

  const tabs = [
    { id: 'general', label: 'General', icon: Globe },
    { id: 'auth', label: 'Authentication', icon: ShieldCheck },
    { id: 'email', label: 'Email & SMTP', icon: Mail },
    { id: 'security', label: 'Security', icon: Lock },
    { id: 'system', label: 'System & Data', icon: HardDrive }
  ];

  return (
    <div className="page-enter" style={{ padding: '24px 16px', maxWidth: 1200, margin: '0 auto', color: 'var(--text)' }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 14, marginBottom: 24 }}>
        <div>
          <h1 style={{ margin: 0, fontSize: 26, fontWeight: 750, color: 'var(--text)', letterSpacing: '-0.02em' }}>Platform Settings</h1>
          <p style={{ margin: '6px 0 0', color: 'var(--muted)', fontSize: 13.5 }}>Global configurations for the TalentOps platform.</p>
        </div>
        <button
          type="button"
          onClick={handleSave}
          disabled={saving || loading}
          className="sylva-btn sylva-btn--primary"
        >
          {saving ? <RefreshCw size={16} className="animate-spin" /> : <Save size={16} />}
          Save Changes
        </button>
      </div>

      <div style={{ display: 'flex', gap: 24, flexWrap: 'wrap', alignItems: 'flex-start' }}>
        {/* Sidebar Tabs */}
        <div style={{ width: '100%', maxWidth: 230, flexShrink: 0, display: 'flex', flexDirection: 'column', gap: 6 }}>
          {tabs.map(tab => {
            const active = activeTab === tab.id
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => setActiveTab(tab.id)}
                className={active ? 'sylva-btn sylva-btn--primary' : 'sylva-btn sylva-btn--ghost'}
                style={{ justifyContent: 'flex-start', width: '100%' }}
              >
                <tab.icon size={17} />
                {tab.label}
              </button>
            )
          })}
        </div>

        {/* Content Area */}
        <div className="sylva-card" style={{ flex: '1 1 320px', minWidth: 0, padding: 28, minHeight: 460 }}>
          {loading ? (
            <div style={{ color: 'var(--muted)', textAlign: 'center', marginTop: 100 }}>Loading settings...</div>
          ) : (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 22 }}>
              
              {activeTab === 'general' && (
                <>
                  <h2 style={{ margin: '0 0 8px', fontSize: 19, fontWeight: 700, color: 'var(--text)' }}>General Settings</h2>
                  
                  <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                    <label style={{ fontSize: 13, color: 'var(--muted)', fontWeight: 600 }}>Platform Name</label>
                    <input value={settings.general_platformName} onChange={e => handleChange('general_platformName', e.target.value)} className="sylva-input" />
                  </div>

                  <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))', gap: 16 }}>
                    <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                      <label style={{ fontSize: 13, color: 'var(--muted)', fontWeight: 600 }}>Timezone</label>
                      <select value={settings.general_timezone} onChange={e => handleChange('general_timezone', e.target.value)} className="sylva-input">
                        <option value="UTC">UTC</option>
                        <option value="America/New_York">Eastern Time (US & Canada)</option>
                        <option value="America/Los_Angeles">Pacific Time (US & Canada)</option>
                      </select>
                    </div>
                    <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                      <label style={{ fontSize: 13, color: 'var(--muted)', fontWeight: 600 }}>Language</label>
                      <select value={settings.general_language} onChange={e => handleChange('general_language', e.target.value)} className="sylva-input">
                        <option value="en-US">English (US)</option>
                        <option value="en-GB">English (UK)</option>
                        <option value="es">Spanish</option>
                        <option value="fr">French</option>
                      </select>
                    </div>
                  </div>
                </>
              )}

              {activeTab === 'auth' && (
                <>
                  <h2 style={{ margin: '0 0 8px', fontSize: 19, fontWeight: 700, color: 'var(--text)' }}>Authentication</h2>
                  
                  <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', padding: 16, background: 'var(--well)', borderRadius: 12, border: '1px solid var(--line)' }}>
                    <div>
                      <div style={{ fontWeight: 650, color: 'var(--text)' }}>Google OAuth</div>
                      <div style={{ fontSize: 13, color: 'var(--muted)', marginTop: 4 }}>Allow users to sign in with their Google accounts.</div>
                    </div>
                    <input type="checkbox" checked={settings.auth_googleEnabled} onChange={e => handleChange('auth_googleEnabled', e.target.checked)} style={{ transform: 'scale(1.2)' }} />
                  </div>

                  <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', padding: 16, background: 'var(--well)', borderRadius: 12, border: '1px solid var(--line)' }}>
                    <div>
                      <div style={{ fontWeight: 650, color: 'var(--text)' }}>Microsoft OAuth</div>
                      <div style={{ fontSize: 13, color: 'var(--muted)', marginTop: 4 }}>Allow users to sign in with Microsoft/Office365.</div>
                    </div>
                    <input type="checkbox" checked={settings.auth_microsoftEnabled} onChange={e => handleChange('auth_microsoftEnabled', e.target.checked)} style={{ transform: 'scale(1.2)' }} />
                  </div>

                  <div style={{ display: 'flex', flexDirection: 'column', gap: 8, marginTop: 8 }}>
                    <label style={{ fontSize: 13, color: 'var(--muted)', fontWeight: 600 }}>Session Timeout (Minutes)</label>
                    <input type="number" value={settings.auth_sessionTimeout} onChange={e => handleChange('auth_sessionTimeout', e.target.value)} className="sylva-input" style={{ maxWidth: 200 }} />
                  </div>
                </>
              )}

              {activeTab === 'email' && (
                <>
                  <h2 style={{ margin: '0 0 8px', fontSize: 19, fontWeight: 700, color: 'var(--text)' }}>Email & SMTP</h2>
                  
                  <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                    <label style={{ fontSize: 13, color: 'var(--muted)', fontWeight: 600 }}>Default Sender Email</label>
                    <input value={settings.email_defaultSender} onChange={e => handleChange('email_defaultSender', e.target.value)} className="sylva-input" />
                  </div>

                  <div style={{ display: 'flex', alignItems: 'center', gap: 12, flexWrap: 'wrap', padding: 16, background: 'var(--brand-bg)', borderRadius: 12, border: '1px solid var(--brand-border)', marginTop: 8 }}>
                    <ShieldCheck size={20} style={{ color: 'var(--brand)' }} />
                    <div>
                      <div style={{ fontWeight: 650, color: 'var(--brand)' }}>SMTP Connected</div>
                      <div style={{ fontSize: 12.5, color: 'var(--muted)' }}>The email gateway is functioning normally.</div>
                    </div>
                    <button type="button" className="sylva-btn sylva-btn--sm sylva-btn--glass" style={{ marginLeft: 'auto' }}>Send Test Email</button>
                  </div>
                </>
              )}

              {activeTab === 'security' && (
                <>
                  <h2 style={{ margin: '0 0 8px', fontSize: 19, fontWeight: 700, color: 'var(--text)' }}>Security</h2>
                  
                  <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                    <label style={{ fontSize: 13, color: 'var(--muted)', fontWeight: 600 }}>API Rate Limit (Requests / minute)</label>
                    <input type="number" value={settings.sec_rateLimits} onChange={e => handleChange('sec_rateLimits', e.target.value)} className="sylva-input" style={{ maxWidth: 200 }} />
                  </div>

                  <div style={{ display: 'flex', flexDirection: 'column', gap: 8, marginTop: 8 }}>
                    <label style={{ fontSize: 13, color: 'var(--muted)', fontWeight: 600 }}>IP Whitelist (Comma separated)</label>
                    <textarea value={settings.sec_ipWhitelist} onChange={e => handleChange('sec_ipWhitelist', e.target.value)} rows={4} className="sylva-input" style={{ resize: 'vertical', padding: 12 }} placeholder="e.g. 192.168.1.1, 10.0.0.0/24" />
                  </div>
                </>
              )}

              {activeTab === 'system' && (
                <>
                  <h2 style={{ margin: '0 0 8px', fontSize: 19, fontWeight: 700, color: 'var(--text)' }}>System & Data</h2>
                  
                  <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                    <label style={{ fontSize: 13, color: 'var(--muted)', fontWeight: 600 }}>Data Retention (Days)</label>
                    <input type="number" value={settings.sys_dataRetentionDays} onChange={e => handleChange('sys_dataRetentionDays', e.target.value)} className="sylva-input" style={{ maxWidth: 200 }} />
                  </div>
                  
                  <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: 12, padding: 16, background: 'var(--well)', borderRadius: 12, border: '1px solid var(--line)', marginTop: 12 }}>
                    <div>
                      <div style={{ fontWeight: 650, color: 'var(--text)' }}>Database Backup</div>
                      <div style={{ fontSize: 13, color: 'var(--muted)', marginTop: 4 }}>Trigger a manual PostgreSQL dump to secure storage.</div>
                    </div>
                    <button type="button" className="sylva-btn sylva-btn--sm sylva-btn--glass">Backup Now</button>
                  </div>
                </>
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
