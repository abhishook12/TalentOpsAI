import React, { useState, useEffect } from 'react';
import { useAuth } from '../context/AuthContext';
import { useTheme } from '../context/ThemeContext';
import api from '../services/api';
import {
  User,
  Bell,
  Lock,
  Globe,
  Shield,
  Laptop,
  Mail,
  Server,
  MoreVertical,
  Star,
  Loader2,
  Download,
  Zap,
  Sun,
  Moon,
  Monitor,
  ArrowRight,
  Key,
} from 'lucide-react';
import toast from 'react-hot-toast';
import { Link } from '@tanstack/react-router';

import { useSessionState } from '../hooks/useSessionState';
import ConnectionWizard from '../components/ConnectionWizard';
import AddScoutModal from '../components/AddScoutModal';
import AIAutonomySettings from '../components/ai/AIAutonomySettings';
import {
  SylvaBadge,
  SylvaButton,
  SylvaCard,
  SylvaConfirmDialog,
  SylvaDialog,
  SylvaPageHeader,
  SylvaTabs,
} from '../components/sylva';

export default function Settings() {
  const { user, checkAuthStatus } = useAuth();
  const { theme: currentTheme, setTheme } = useTheme();
  const [activeTab, setActiveTab] = useSessionState('settings_activeTab', 'profile');
  const [accounts, setAccounts] = useState([]);
  const [loadingAccounts, setLoadingAccounts] = useState(true);
  const [showConnectionWizard, setShowConnectionWizard] = useState(false);
  const [showAddScoutModal, setShowAddScoutModal] = useState(false);
  const [deleteTargetId, setDeleteTargetId] = useState(null);
  const [testModalAccount, setTestModalAccount] = useState(null);
  const [testToEmail, setTestToEmail] = useState('');
  const [testCcEmail, setTestCcEmail] = useState('');
  const [showTestCc, setShowTestCc] = useState(false);
  const [testBccEmail, setTestBccEmail] = useState('');
  const [showTestBcc, setShowTestBcc] = useState(false);
  const [testSubject, setTestSubject] = useState('TalentOps Test Verification Email');
  const [testBody, setTestBody] = useState(
    '<p>This is a live test email from TalentOps AI to verify genuine sender delivery and CC routing.</p>'
  );
  const [sendingTest, setSendingTest] = useState(false);

  const [formData, setFormData] = useState({
    firstName: user?.first_name || '',
    lastName: user?.last_name || '',
    company: user?.company || '',
    country: user?.country || '',
  });

  const [passwordData, setPasswordData] = useState({
    currentPassword: '',
    newPassword: '',
  });

  const [isSaving, setIsSaving] = useState(false);

  const fetchAccounts = async () => {
    setLoadingAccounts(true);
    try {
      const res = await api.get('/accounts');
      setAccounts(res.data.items || []);
    } catch {
      toast.error('Failed to load connected accounts');
    } finally {
      setLoadingAccounts(false);
    }
  };

  useEffect(() => {
    fetchAccounts();
  }, []);

  const handleConfirmDeleteAccount = async () => {
    if (!deleteTargetId) return;
    try {
      await api.delete(`/accounts/${deleteTargetId}`);
      toast.success('Account removed');
      setDeleteTargetId(null);
      fetchAccounts();
    } catch {
      toast.error('Failed to remove account');
    }
  };

  const handleSetDefaultAccount = async (id) => {
    try {
      await api.post(`/accounts/${id}/set-default`);
      toast.success('Default account updated');
      fetchAccounts();
      checkAuthStatus();
    } catch {
      toast.error('Failed to set default account');
    }
  };

  const handleTestConnection = async (id) => {
    const t = toast.loading('Testing connection...');
    try {
      const res = await api.post(`/accounts/${id}/verify`);
      if (res.data.health_status === 'healthy') {
        toast.success('Connection successful', { id: t });
      } else {
        toast.error('Connection failed', { id: t });
      }
      fetchAccounts();
    } catch {
      toast.error('Connection test failed', { id: t });
      fetchAccounts();
    }
  };

  const handleUpdateDisplayName = async (id, currentName) => {
    const newName = window.prompt(
      'Enter official sender display name (e.g. Abhishek Jadon):',
      currentName || ''
    );
    if (newName !== null) {
      try {
        await api.put(`/accounts/${id}`, { display_name: newName });
        toast.success('Official sender name updated');
        fetchAccounts();
      } catch {
        toast.error('Failed to update sender name');
      }
    }
  };

  const handleOpenTestModal = (acc) => {
    setTestModalAccount(acc);
    setTestToEmail(acc.email_address || user?.email || '');
    setTestCcEmail('');
    setShowTestCc(false);
    setTestBccEmail('');
    setShowTestBcc(false);
    setTestSubject('TalentOps Test Verification Email with CC');
    setTestBody(
      '<p>This is a live test email from TalentOps AI verifying genuine sender delivery and CC routing.</p>'
    );
  };

  const handleSendTestEmail = async (e) => {
    if (e) e.preventDefault();
    if (!testToEmail.trim()) {
      toast.error('Recipient email (To) is required');
      return;
    }
    setSendingTest(true);
    const t = toast.loading(`Sending test email via ${testModalAccount.email_address}...`);
    try {
      const res = await api.post(`/accounts/${testModalAccount.account_id}/test-send`, {
        to_email: testToEmail.trim(),
        cc: testCcEmail.trim() || undefined,
        bcc: testBccEmail.trim() || undefined,
        subject: testSubject.trim(),
        body: testBody,
      });
      toast.success(res.data.message || 'Test email dispatched successfully!', { id: t });
      setTestModalAccount(null);
    } catch (err) {
      toast.error(err.response?.data?.detail || 'Failed to send test email', { id: t });
    } finally {
      setSendingTest(false);
    }
  };

  const handleSaveProfile = async (e) => {
    e.preventDefault();
    setIsSaving(true);
    try {
      await api.put('/users/profile', {
        first_name: formData.firstName,
        last_name: formData.lastName,
        company: formData.company,
        country: formData.country,
      });
      checkAuthStatus();
      toast.success('Profile updated successfully');
    } catch {
      toast.error('Failed to update profile');
    } finally {
      setIsSaving(false);
    }
  };

  const handleUpdatePassword = async () => {
    if (!passwordData.currentPassword || !passwordData.newPassword) {
      return toast.error('Please fill in both password fields');
    }
    setIsSaving(true);
    try {
      await api.put('/users/profile/password', {
        current_password: passwordData.currentPassword,
        new_password: passwordData.newPassword,
      });
      toast.success('Password updated successfully');
      setPasswordData({ currentPassword: '', newPassword: '' });
    } catch (err) {
      toast.error(err.response?.data?.detail || 'Failed to update password');
    } finally {
      setIsSaving(false);
    }
  };

  const tabs = [
    { value: 'profile', label: 'Profile', icon: User },
    { value: 'account', label: 'Account', icon: Key },
    { value: 'appearance', label: 'Appearance', icon: Sun },
    { value: 'notifications', label: 'Notifications', icon: Bell },
    { value: 'security', label: 'Security', icon: Shield },
    { value: 'integrations', label: 'Integrations', icon: Mail },
    { value: 'extension', label: 'Desktop Scout', icon: Laptop },
    { value: 'ai_governance', label: 'AI Governance', icon: Zap },
  ];

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 20, maxWidth: 1180, margin: '0 auto', width: '100%' }}>
      <SylvaConfirmDialog
        isOpen={Boolean(deleteTargetId)}
        onClose={() => setDeleteTargetId(null)}
        onConfirm={handleConfirmDeleteAccount}
        title="Remove Connected Account"
        message="Are you sure you want to remove this sending account? Active campaigns using this sender will pause."
        confirmLabel="Remove Account"
        destructive
      />

      <SylvaPageHeader
        title="Settings"
        highlight="Settings"
        subtitle="Manage your profile, Dark and Light theme preference, sending integrations, Desktop Scout, and AI governance."
      />

      <div style={{ overflowX: 'auto', paddingBottom: 4 }}>
        <SylvaTabs items={tabs} value={activeTab} onChange={setActiveTab} ariaLabel="Settings sections" />
      </div>

      {activeTab === 'profile' && (
        <form onSubmit={handleSaveProfile}>
          <SylvaCard
            title="Profile Settings"
            subtitle="Update your workspace identity and organization details."
            stagger
          >
            <div style={{ display: 'flex', gap: 20, alignItems: 'center', marginBottom: 24, flexWrap: 'wrap' }}>
              <div
                style={{
                  width: 72,
                  height: 72,
                  borderRadius: '50%',
                  background: 'linear-gradient(135deg, var(--sky), var(--accent))',
                  color: 'var(--on-accent)',
                  display: 'grid',
                  placeItems: 'center',
                  fontSize: 28,
                  fontWeight: 700,
                  border: '2px solid var(--rim)',
                }}
              >
                {user?.first_name?.[0] || user?.email?.[0]?.toUpperCase() || 'A'}
              </div>
              <div>
                <div style={{ fontSize: 15, fontWeight: 700, color: 'var(--text)', marginBottom: 3 }}>
                  {user?.first_name} {user?.last_name}
                </div>
                <p style={{ margin: '0 0 10px', fontSize: 13, color: 'var(--muted)' }}>
                  Avatar photos can be uploaded from your Profile page.
                </p>
                <Link to="/profile" className="sylva-btn sylva-btn--glass sylva-btn--sm" style={{ textDecoration: 'none' }}>
                  Manage Photo on Profile
                </Link>
              </div>
            </div>

            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(240px, 1fr))', gap: 16, marginBottom: 22 }}>
              <div className="sylva-field">
                <label className="sylva-field__label">First Name</label>
                <input
                  value={formData.firstName}
                  onChange={(e) => setFormData((p) => ({ ...p, firstName: e.target.value }))}
                />
              </div>
              <div className="sylva-field">
                <label className="sylva-field__label">Last Name</label>
                <input
                  value={formData.lastName}
                  onChange={(e) => setFormData((p) => ({ ...p, lastName: e.target.value }))}
                />
              </div>
              <div className="sylva-field">
                <label className="sylva-field__label">Company</label>
                <input
                  value={formData.company}
                  onChange={(e) => setFormData((p) => ({ ...p, company: e.target.value }))}
                />
              </div>
              <div className="sylva-field">
                <label className="sylva-field__label">Country</label>
                <input
                  value={formData.country}
                  onChange={(e) => setFormData((p) => ({ ...p, country: e.target.value }))}
                />
              </div>
            </div>

            <div style={{ display: 'flex', justifyContent: 'flex-end', paddingTop: 14, borderTop: '1px solid var(--line)' }}>
              <SylvaButton type="submit" variant="primary" loading={isSaving}>
                {isSaving ? 'Saving...' : 'Save Changes'}
              </SylvaButton>
            </div>
          </SylvaCard>
        </form>
      )}

      {activeTab === 'account' && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
          <SylvaCard title="Account Credentials" subtitle="Manage your email identity and password." stagger>
            <div style={{ marginBottom: 24 }}>
              <div className="sylva-eyebrow" style={{ padding: '0 0 6px' }}>Email Address</div>
              <div
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  gap: 12,
                  padding: '12px 16px',
                  background: 'var(--well)',
                  border: '1px solid var(--line)',
                  borderRadius: 14,
                  flexWrap: 'wrap',
                }}
              >
                <div style={{ color: 'var(--text)', fontSize: 14, fontWeight: 600 }}>{user?.email}</div>
                <SylvaBadge tone="neutral">Primary Identity</SylvaBadge>
              </div>
            </div>

            <div>
              <div style={{ fontSize: 14.5, fontWeight: 650, color: 'var(--text)', marginBottom: 4 }}>
                Change Password
              </div>
              <p style={{ margin: '0 0 12px', fontSize: 13, color: 'var(--muted)' }}>
                Update your password to keep your workspace session secure.
              </p>
              <div style={{ display: 'flex', flexDirection: 'column', gap: 10, maxWidth: 400 }}>
                <input
                  type="password"
                  value={passwordData.currentPassword}
                  onChange={(e) => setPasswordData((p) => ({ ...p, currentPassword: e.target.value }))}
                  placeholder="Current Password"
                />
                <input
                  type="password"
                  value={passwordData.newPassword}
                  onChange={(e) => setPasswordData((p) => ({ ...p, newPassword: e.target.value }))}
                  placeholder="New Password"
                />
                <SylvaButton
                  variant="primary"
                  loading={isSaving}
                  onClick={handleUpdatePassword}
                  style={{ width: 'fit-content', marginTop: 4 }}
                >
                  Update Password
                </SylvaButton>
              </div>
            </div>
          </SylvaCard>

          <SylvaCard
            style={{
              background: 'color-mix(in oklab, var(--coral) 10%, var(--glass))',
              borderColor: 'color-mix(in oklab, var(--coral) 30%, transparent)',
            }}
          >
            <h3 style={{ margin: '0 0 6px', fontSize: 16, color: 'var(--bad)', fontWeight: 700 }}>
              Danger Zone
            </h3>
            <p style={{ margin: '0 0 14px', fontSize: 13, color: 'var(--muted)' }}>
              Account deletion is disabled globally to preserve recruiter audit history. Contact an administrator for offboarding.
            </p>
            <SylvaButton variant="danger" disabled>
              Delete Account (Admin Managed)
            </SylvaButton>
          </SylvaCard>
        </div>
      )}

      {activeTab === 'appearance' && (
        <SylvaCard
          title="Appearance & Theme"
          subtitle="Choose between Sylva Milk-Glass Light Mode and Smoked-Glass Dark Mode. Preferences persist automatically across sessions."
          stagger
        >
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))', gap: 14 }}>
            {[
              {
                id: 'light',
                title: 'Light · Milk Glass',
                desc: 'Airy sage-ivory frosted surfaces with charcoal typography.',
                icon: Sun,
                previewBg: '#e9ece7',
                previewCard: '#ffffff',
                previewInk: '#13171a',
              },
              {
                id: 'dark',
                title: 'Dark · Smoked Glass',
                desc: 'Deep pine-charcoal translucency with crisp ivory contrast.',
                icon: Moon,
                previewBg: '#111513',
                previewCard: '#1f2423',
                previewInk: '#f2f4f0',
              },
              {
                id: 'system',
                title: 'Match OS System',
                desc: 'Automatically align with your operating system appearance.',
                icon: Monitor,
                previewBg: 'linear-gradient(135deg, #e9ece7 50%, #111513 50%)',
                previewCard: 'var(--glass-2)',
                previewInk: 'var(--text)',
              },
            ].map((mode) => {
              const Icon = mode.icon;
              const isSelected = currentTheme === mode.id;
              return (
                <button
                  key={mode.id}
                  type="button"
                  onClick={() => {
                    setTheme(mode.id);
                    toast.success(`Switched theme to ${mode.title}`);
                  }}
                  style={{
                    textAlign: 'left',
                    padding: 18,
                    borderRadius: 20,
                    background: isSelected ? 'var(--glass-3)' : 'var(--well)',
                    border: `2px solid ${isSelected ? 'var(--accent)' : 'var(--line)'}`,
                    cursor: 'pointer',
                    display: 'flex',
                    flexDirection: 'column',
                    gap: 12,
                    color: 'var(--text)',
                    transition: 'border-color 0.18s var(--ease), transform 0.18s var(--ease)',
                  }}
                >
                  <div
                    style={{
                      height: 68,
                      borderRadius: 14,
                      background: mode.previewBg,
                      border: '1px solid var(--line)',
                      padding: 10,
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'space-between',
                    }}
                  >
                    <div
                      style={{
                        width: 44,
                        height: 44,
                        borderRadius: 12,
                        background: mode.previewCard,
                        display: 'grid',
                        placeItems: 'center',
                        color: mode.previewInk,
                      }}
                    >
                      <Icon size={20} />
                    </div>
                    {isSelected && <SylvaBadge tone="lime">Active</SylvaBadge>}
                  </div>
                  <div>
                    <div style={{ fontSize: 15, fontWeight: 700, color: 'var(--text)', marginBottom: 4 }}>
                      {mode.title}
                    </div>
                    <div style={{ fontSize: 12.5, color: 'var(--muted)', lineHeight: 1.45 }}>
                      {mode.desc}
                    </div>
                  </div>
                </button>
              );
            })}
          </div>
        </SylvaCard>
      )}

      {activeTab === 'security' && (
        <SylvaCard title="Privacy & Security" subtitle="Manage session integrity and workspace authentication controls." stagger>
          <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
            <div
              style={{
                padding: 16,
                background: 'var(--well)',
                borderRadius: 16,
                border: '1px solid var(--line)',
                display: 'flex',
                justifyContent: 'space-between',
                alignItems: 'center',
                gap: 12,
                flexWrap: 'wrap',
              }}
            >
              <div>
                <div style={{ fontSize: 14.5, fontWeight: 700, color: 'var(--text)' }}>Trusted Device Verification</div>
                <div style={{ fontSize: 13, color: 'var(--muted)', marginTop: 2 }}>
                  New logins require session verification and trusted-device approval when enforced by security policies.
                </div>
              </div>
              <SylvaBadge tone="lime" dot>
                Enforced
              </SylvaBadge>
            </div>

            <div
              style={{
                padding: 16,
                background: 'var(--well)',
                borderRadius: 16,
                border: '1px solid var(--line)',
                display: 'flex',
                alignItems: 'center',
                gap: 14,
              }}
            >
              <div
                style={{
                  width: 40,
                  height: 40,
                  borderRadius: 12,
                  background: 'var(--glass-2)',
                  border: '1px solid var(--rim)',
                  display: 'grid',
                  placeItems: 'center',
                  color: 'var(--brand)',
                  flexShrink: 0,
                }}
              >
                <Laptop size={19} />
              </div>
              <div style={{ flex: 1 }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                  <span style={{ fontWeight: 650, color: 'var(--text)', fontSize: 14 }}>Current Browser Session</span>
                  <SylvaBadge tone="lime">ACTIVE</SylvaBadge>
                </div>
                <div style={{ fontSize: 12.5, color: 'var(--faint)', marginTop: 2 }}>
                  Authenticated via encrypted token & HttpOnly session cookies
                </div>
              </div>
            </div>
          </div>
        </SylvaCard>
      )}

      {activeTab === 'integrations' && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
          <SylvaCard
            title="Sending Accounts"
            subtitle="Connect and verify email senders used for outreach campaigns."
            actions={
              <SylvaButton size="sm" variant="primary" onClick={() => setShowConnectionWizard(true)}>
                + Connect Account
              </SylvaButton>
            }
            stagger
          >
            {loadingAccounts ? (
              <div style={{ padding: 40, textAlign: 'center', color: 'var(--muted)' }}>
                <Loader2 className="animate-spin" size={28} style={{ margin: '0 auto 10px' }} />
                Loading accounts...
              </div>
            ) : accounts.length === 0 ? (
              <div style={{ padding: 40, textAlign: 'center', color: 'var(--muted)' }}>
                <Mail size={28} style={{ margin: '0 auto 10px', display: 'block', color: 'var(--brand)' }} />
                <div style={{ fontSize: 15, fontWeight: 700, color: 'var(--text)', marginBottom: 4 }}>
                  No accounts connected
                </div>
                <div style={{ fontSize: 13 }}>Connect an email account to start sending outreach campaigns.</div>
              </div>
            ) : (
              <div className="sylva-table-wrap" style={{ boxShadow: 'none' }}>
                <table className="sylva-table sylva-table--stack">
                  <thead>
                    <tr>
                      <th>Account</th>
                      <th>Provider</th>
                      <th>Status</th>
                      <th style={{ textAlign: 'center' }}>Default</th>
                      <th style={{ textAlign: 'right' }}>Actions</th>
                    </tr>
                  </thead>
                  <tbody>
                    {accounts.map((acc) => (
                      <tr key={acc.account_id}>
                        <td data-label="Account">
                          <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                            <div
                              style={{
                                width: 32,
                                height: 32,
                                borderRadius: '50%',
                                background: 'var(--well-2)',
                                display: 'grid',
                                placeItems: 'center',
                                fontWeight: 700,
                                fontSize: 13,
                                color: 'var(--text)',
                                flexShrink: 0,
                              }}
                            >
                              {acc.email_address ? acc.email_address[0].toUpperCase() : 'A'}
                            </div>
                            <div>
                              <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
                                <span style={{ fontWeight: 650, color: 'var(--text)' }}>{acc.email_address}</span>
                                {acc.is_shadow_alias && <SylvaBadge tone="sand">Shadow Alias</SylvaBadge>}
                              </div>
                              <div style={{ fontSize: 12, color: 'var(--faint)', marginTop: 2 }}>
                                Sender: <strong style={{ color: 'var(--muted)' }}>{acc.display_name || `${formData.firstName} ${formData.lastName}`.trim() || 'Not set'}</strong>{' '}
                                <button
                                  type="button"
                                  onClick={() => handleUpdateDisplayName(acc.account_id, acc.display_name)}
                                  style={{ background: 'none', color: 'var(--brand)', cursor: 'pointer', fontSize: 11.5, textDecoration: 'underline' }}
                                >
                                  Edit
                                </button>
                              </div>
                            </div>
                          </div>
                        </td>
                        <td data-label="Provider">
                          <div style={{ display: 'flex', alignItems: 'center', gap: 8, color: 'var(--muted)', fontSize: 13 }}>
                            {acc.provider === 'google' && (
                              <img
                                src="https://upload.wikimedia.org/wikipedia/commons/c/c1/Google_%22G%22_logo.svg"
                                alt="Google"
                                style={{ width: 14, height: 14 }}
                              />
                            )}
                            {acc.provider === 'smtp' && <Server size={14} />}
                            <span>
                              {acc.provider === 'microsoft'
                                ? 'Microsoft 365'
                                : acc.provider === 'google'
                                ? 'Gmail'
                                : acc.provider === 'yahoo'
                                ? 'Yahoo Mail'
                                : 'Custom SMTP'}
                            </span>
                          </div>
                        </td>
                        <td data-label="Status">
                          <SylvaBadge tone={acc.health_status === 'healthy' ? 'lime' : 'coral'} dot>
                            {acc.health_status === 'healthy' ? 'Connected' : 'Error'}
                          </SylvaBadge>
                        </td>
                        <td data-label="Default" style={{ textAlign: 'center' }}>
                          <Star
                            size={16}
                            style={{
                              color: acc.is_default ? 'var(--brand)' : 'var(--faint)',
                              fill: acc.is_default ? 'var(--brand)' : 'transparent',
                            }}
                          />
                        </td>
                        <td data-label="Actions" style={{ textAlign: 'right' }}>
                          <div style={{ display: 'flex', gap: 6, justifyContent: 'flex-end', flexWrap: 'wrap' }}>
                            <SylvaButton size="sm" variant="ghost" onClick={() => handleUpdateDisplayName(acc.account_id, acc.display_name)}>
                              Name
                            </SylvaButton>
                            {!acc.is_default && (
                              <SylvaButton size="sm" variant="glass" onClick={() => handleSetDefaultAccount(acc.account_id)}>
                                Make Default
                              </SylvaButton>
                            )}
                            <SylvaButton size="sm" variant="glass" onClick={() => handleTestConnection(acc.account_id)}>
                              Verify
                            </SylvaButton>
                            <SylvaButton size="sm" variant="primary" icon={Mail} onClick={() => handleOpenTestModal(acc)}>
                              Test Send
                            </SylvaButton>
                            <SylvaButton
                              size="sm"
                              variant="danger"
                              aria-label="Remove account"
                              icon={MoreVertical}
                              onClick={() => setDeleteTargetId(acc.account_id)}
                            />
                          </div>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </SylvaCard>

          <SylvaCard title="Supported Providers" subtitle="Choose a provider to connect an outreach sender account." stagger>
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(210px, 1fr))', gap: 12 }}>
              {[
                { id: 'microsoft', name: 'Microsoft 365', desc: 'Connect Outlook or Microsoft 365.', icon: <Mail size={18} /> },
                {
                  id: 'google',
                  name: 'Gmail',
                  desc: 'Connect Gmail or Google Workspace.',
                  icon: (
                    <img
                      src="https://upload.wikimedia.org/wikipedia/commons/c/c1/Google_%22G%22_logo.svg"
                      alt="Google"
                      style={{ width: 18, height: 18 }}
                    />
                  ),
                },
                { id: 'yahoo', name: 'Yahoo Mail', desc: 'Connect Yahoo Mail securely.', icon: <Mail size={18} /> },
                { id: 'smtp', name: 'Custom SMTP', desc: 'Configure custom SMTP credentials.', icon: <Server size={18} /> },
              ].map((provider) => (
                <div
                  key={provider.id}
                  style={{
                    border: '1px solid var(--line)',
                    background: 'var(--well)',
                    borderRadius: 16,
                    padding: 16,
                    display: 'flex',
                    flexDirection: 'column',
                    gap: 10,
                  }}
                >
                  <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                    <div
                      style={{
                        width: 34,
                        height: 34,
                        background: 'var(--glass-2)',
                        borderRadius: 10,
                        display: 'grid',
                        placeItems: 'center',
                        color: 'var(--text)',
                      }}
                    >
                      {provider.icon}
                    </div>
                    <span style={{ fontWeight: 700, color: 'var(--text)', fontSize: 14.5 }}>{provider.name}</span>
                  </div>
                  <p style={{ margin: 0, fontSize: 12.5, color: 'var(--muted)', flex: 1 }}>{provider.desc}</p>
                  <SylvaButton size="sm" variant="glass" onClick={() => setShowConnectionWizard(true)}>
                    Connect
                  </SylvaButton>
                </div>
              ))}
            </div>
          </SylvaCard>

          <SylvaCard style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 14, flexWrap: 'wrap' }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
              <div style={{ width: 38, height: 38, borderRadius: 12, background: 'var(--well)', display: 'grid', placeItems: 'center', color: 'var(--brand)' }}>
                <Lock size={17} />
              </div>
              <div>
                <div style={{ fontWeight: 650, color: 'var(--text)', fontSize: 14 }}>
                  Your credentials are encrypted and stored securely.
                </div>
                <div style={{ fontSize: 12.5, color: 'var(--muted)' }}>
                  You can revoke OAuth or SMTP sender access at any time.
                </div>
              </div>
            </div>
          </SylvaCard>

          {showConnectionWizard && (
            <ConnectionWizard
              onClose={() => setShowConnectionWizard(false)}
              onSuccess={() => {
                setShowConnectionWizard(false);
                fetchAccounts();
              }}
            />
          )}

          <SylvaDialog
            isOpen={Boolean(testModalAccount)}
            onClose={() => setTestModalAccount(null)}
            title="Send Real Test Email (with CC)"
            subtitle={testModalAccount ? `Dispatching through ${testModalAccount.email_address}` : ''}
            maxWidth={540}
          >
            <form onSubmit={handleSendTestEmail} style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
              <div>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 4 }}>
                  <label className="sylva-field__label">To Recipient *</label>
                  <div style={{ display: 'flex', gap: 6 }}>
                    <SylvaButton size="sm" variant="ghost" onClick={() => setShowTestCc(!showTestCc)}>
                      + Cc {testCcEmail ? `(${testCcEmail.split(',').length})` : ''}
                    </SylvaButton>
                    <SylvaButton size="sm" variant="ghost" onClick={() => setShowTestBcc(!showTestBcc)}>
                      + Bcc {testBccEmail ? `(${testBccEmail.split(',').length})` : ''}
                    </SylvaButton>
                  </div>
                </div>
                <input
                  type="email"
                  required
                  value={testToEmail}
                  onChange={(e) => setTestToEmail(e.target.value)}
                  placeholder="recipient@example.com"
                  style={{ width: '100%' }}
                />
              </div>

              {(showTestCc || testCcEmail) && (
                <div className="sylva-field">
                  <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                    <label className="sylva-field__label">Cc</label>
                    <button
                      type="button"
                      onClick={() => {
                        setTestCcEmail('');
                        setShowTestCc(false);
                      }}
                      style={{ background: 'none', color: 'var(--faint)', fontSize: 12, cursor: 'pointer' }}
                    >
                      Remove
                    </button>
                  </div>
                  <input
                    type="text"
                    value={testCcEmail}
                    onChange={(e) => setTestCcEmail(e.target.value)}
                    placeholder="colleague@company.com (comma-separated)"
                  />
                </div>
              )}

              {(showTestBcc || testBccEmail) && (
                <div className="sylva-field">
                  <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                    <label className="sylva-field__label">Bcc</label>
                    <button
                      type="button"
                      onClick={() => {
                        setTestBccEmail('');
                        setShowTestBcc(false);
                      }}
                      style={{ background: 'none', color: 'var(--faint)', fontSize: 12, cursor: 'pointer' }}
                    >
                      Remove
                    </button>
                  </div>
                  <input
                    type="text"
                    value={testBccEmail}
                    onChange={(e) => setTestBccEmail(e.target.value)}
                    placeholder="audit@company.com (comma-separated)"
                  />
                </div>
              )}

              <div className="sylva-field">
                <label className="sylva-field__label">Subject</label>
                <input type="text" required value={testSubject} onChange={(e) => setTestSubject(e.target.value)} />
              </div>

              <div className="sylva-field">
                <label className="sylva-field__label">Message Content</label>
                <textarea rows={4} value={testBody} onChange={(e) => setTestBody(e.target.value)} />
              </div>

              <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8, marginTop: 8 }}>
                <SylvaButton variant="ghost" onClick={() => setTestModalAccount(null)}>
                  Cancel
                </SylvaButton>
                <SylvaButton type="submit" variant="primary" icon={Mail} loading={sendingTest}>
                  {sendingTest ? 'Sending...' : 'Send Test Email'}
                </SylvaButton>
              </div>
            </form>
          </SylvaDialog>
        </div>
      )}

      {activeTab === 'notifications' && (
        <SylvaCard title="Notifications" subtitle="Alert delivery and system updates." stagger>
          <div style={{ padding: 36, textAlign: 'center', color: 'var(--muted)' }}>
            <Bell size={28} style={{ margin: '0 auto 10px', display: 'block', color: 'var(--brand)' }} />
            <div style={{ fontSize: 15, fontWeight: 700, color: 'var(--text)', marginBottom: 4 }}>
              Notifications are managed globally
            </div>
            <div style={{ fontSize: 13 }}>
              Organization-wide notification alerts are configured by your administrator and appear in the top Notification Center.
            </div>
          </div>
        </SylvaCard>
      )}

      {activeTab === 'extension' && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
          <SylvaCard
            stagger
            style={{
              background: 'color-mix(in oklab, var(--lime) 14%, var(--glass))',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              flexWrap: 'wrap',
              gap: 16,
            }}
          >
            <div style={{ minWidth: 0, flex: '1 1 320px' }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: 10, marginBottom: 6, flexWrap: 'wrap' }}>
                <Laptop size={20} style={{ color: 'var(--brand)' }} />
                <h2 style={{ margin: 0, fontSize: 18, fontWeight: 700, color: 'var(--text)' }}>
                  TalentOps Scout Desktop (Windows)
                </h2>
                <SylvaBadge tone="lime">v2.14.7 PRODUCTION</SylvaBadge>
              </div>
              <p style={{ color: 'var(--muted)', fontSize: 13.5, margin: 0, lineHeight: 1.5 }}>
                Official desktop client. Operates quietly in the background, extracts recruiter profiles via native OCR, and syncs verified contacts directly to your workspace.
              </p>
            </div>
            <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap' }}>
              <SylvaButton
                variant="primary"
                icon={Download}
                onClick={() => {
                  const downloadUrl =
                    'https://qpetzpxmuofuepvrqedk.supabase.co/storage/v1/object/public/data-assets/TalentOpsScoutSetup.exe';
                  const a = document.createElement('a');
                  a.href = downloadUrl;
                  a.download = 'TalentOpsScoutSetup.exe';
                  document.body.appendChild(a);
                  a.click();
                  document.body.removeChild(a);
                  toast.success('Desktop Installer download started!');
                }}
              >
                Download Installer
              </SylvaButton>
              <SylvaButton variant="glass" icon={Zap} onClick={() => setShowAddScoutModal(true)}>
                Pair Device (10m Code)
              </SylvaButton>
            </div>
          </SylvaCard>

          <SylvaCard title="Quick 3-Step Setup" stagger>
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(210px, 1fr))', gap: 12 }}>
              {[
                { step: '1. Download Setup', desc: 'Download TalentOpsScoutSetup.exe and complete installation.' },
                { step: '2. Generate Code', desc: 'Click "Pair Device" above to generate a single-use activation code.' },
                { step: '3. Background Sync', desc: 'Scout runs from the system tray and streams verified leads continuously.' },
              ].map((s) => (
                <div key={s.step} style={{ background: 'var(--well)', border: '1px solid var(--line)', borderRadius: 14, padding: 14 }}>
                  <div style={{ fontSize: 13.5, fontWeight: 700, color: 'var(--text)', marginBottom: 4 }}>{s.step}</div>
                  <div style={{ fontSize: 12.5, color: 'var(--muted)' }}>{s.desc}</div>
                </div>
              ))}
            </div>
            <div style={{ marginTop: 16, paddingTop: 14, borderTop: '1px solid var(--line)', display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 10 }}>
              <span style={{ fontSize: 12.5, color: 'var(--muted)' }}>
                Looking for supported platforms, architecture guides, and live telemetry?
              </span>
              <Link to="/download-scout" className="sylva-btn sylva-btn--glass sylva-btn--sm" style={{ textDecoration: 'none' }}>
                <span>Go to Scout Hub</span>
                <ArrowRight size={14} />
              </Link>
            </div>
          </SylvaCard>

          {showAddScoutModal && <AddScoutModal onClose={() => setShowAddScoutModal(false)} />}
        </div>
      )}

      {activeTab === 'ai_governance' && <AIAutonomySettings />}
    </div>
  );
}
