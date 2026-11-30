import React, { useEffect, useState, useRef } from 'react';
import { useAuth } from '../context/AuthContext';
import {
  User,
  Shield,
  Key,
  Mail,
  MapPin,
  Building,
  LogOut,
  Link as LinkIcon,
  Activity,
  Clock,
  Camera,
  UploadCloud,
  Trash2,
  Loader2,
} from 'lucide-react';
import api, { getErrorMessage } from '../services/api';
import toast from 'react-hot-toast';
import { useNavigate } from '@tanstack/react-router';
import ConnectOutlookModal from '../components/ConnectOutlookModal';
import {
  SylvaBadge,
  SylvaButton,
  SylvaCard,
  SylvaConfirmDialog,
  SylvaPageHeader,
} from '../components/sylva';

export default function Profile() {
  const { user, logout, updateUser } = useAuth();
  const navigate = useNavigate();
  const [bridgeStatus, setBridgeStatus] = useState(null);
  const [loadingBridge, setLoadingBridge] = useState(true);
  const [bridgeError, setBridgeError] = useState(false);
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [uploadingAvatar, setUploadingAvatar] = useState(false);
  const [isDragging, setIsDragging] = useState(false);
  const [confirmRemoveAvatar, setConfirmRemoveAvatar] = useState(false);
  const fileInputRef = useRef(null);

  const handleFileSelected = async (file) => {
    if (!file) return;
    if (!file.type.startsWith('image/')) {
      toast.error('Please select an image file (.jpg, .png, .webp, etc.)');
      return;
    }
    if (file.size > 10 * 1024 * 1024) {
      toast.error('Image size must be under 10MB');
      return;
    }

    setUploadingAvatar(true);
    const formData = new FormData();
    formData.append('file', file);

    try {
      const res = await api.post('/auth/avatar', formData, {
        headers: { 'Content-Type': 'multipart/form-data' },
      });
      if (res.data?.avatar_url) {
        if (updateUser) updateUser({ avatar_url: res.data.avatar_url });
        toast.success('Profile photo updated successfully!');
      }
    } catch (err) {
      toast.error(getErrorMessage(err, 'Failed to upload photo'));
    } finally {
      setUploadingAvatar(false);
      if (fileInputRef.current) fileInputRef.current.value = '';
    }
  };

  const handleRemovePhoto = async () => {
    setConfirmRemoveAvatar(false);
    setUploadingAvatar(true);
    try {
      await api.delete('/auth/avatar');
      if (updateUser) updateUser({ avatar_url: null });
      toast.success('Profile photo removed');
    } catch (err) {
      toast.error(getErrorMessage(err, 'Failed to remove photo'));
    } finally {
      setUploadingAvatar(false);
    }
  };

  const fetchBridgeStatus = async () => {
    setBridgeError(false);
    try {
      const res = await api.get('/bridge/status');
      setBridgeStatus(res.data);
    } catch (e) {
      console.error(e);
      setBridgeError(true);
    } finally {
      setLoadingBridge(false);
    }
  };

  useEffect(() => {
    fetchBridgeStatus();
  }, []);

  if (!user) return null;

  const isGoogle = user.auth_provider === 'google';

  const handleConnectOutlook = () => setIsModalOpen(true);

  const handleDisconnectOutlook = async () => {
    try {
      await api.post('/bridge/disconnect');
      fetchBridgeStatus();
      toast.success('Outlook disconnected');
    } catch (e) {
      console.error(e);
      toast.error('Failed to disconnect Outlook');
    }
  };

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 18, maxWidth: 1120, margin: '0 auto', width: '100%' }}>
      <ConnectOutlookModal
        isOpen={isModalOpen}
        onClose={() => setIsModalOpen(false)}
        onSuccess={fetchBridgeStatus}
      />

      <SylvaConfirmDialog
        isOpen={confirmRemoveAvatar}
        onClose={() => setConfirmRemoveAvatar(false)}
        onConfirm={handleRemovePhoto}
        title="Remove Profile Photo"
        message="Remove your custom profile photo and revert to initials?"
        confirmLabel="Remove Photo"
        destructive
        loading={uploadingAvatar}
      />

      <SylvaPageHeader
        title="My Profile"
        highlight="Profile"
        subtitle="Manage your workspace identity, connected Outlook bridge, and authentication method."
      />

      <div
        style={{
          display: 'grid',
          gridTemplateColumns: 'repeat(auto-fit, minmax(290px, 1fr))',
          gap: 18,
          alignItems: 'start',
        }}
      >
        {/* Left Profile Identity Card */}
        <SylvaCard stagger style={{ textAlign: 'center', padding: 28 }}>
          <div style={{ position: 'relative', width: 108, height: 108, margin: '0 auto 16px' }}>
            <div
              onClick={() => fileInputRef.current?.click()}
              onDragOver={(e) => {
                e.preventDefault();
                setIsDragging(true);
              }}
              onDragLeave={() => setIsDragging(false)}
              onDrop={(e) => {
                e.preventDefault();
                setIsDragging(false);
                if (e.dataTransfer.files?.[0]) handleFileSelected(e.dataTransfer.files[0]);
              }}
              style={{
                width: 108,
                height: 108,
                borderRadius: '50%',
                border: isDragging ? '2px dashed var(--accent)' : '2px solid var(--rim)',
                margin: '0 auto',
                display: 'grid',
                placeItems: 'center',
                color: 'var(--on-accent)',
                fontSize: 38,
                fontWeight: 700,
                background: user.avatar_url
                  ? `url(${user.avatar_url}) center/cover no-repeat`
                  : 'linear-gradient(135deg, var(--sky), var(--accent))',
                cursor: 'pointer',
                position: 'relative',
                overflow: 'hidden',
                boxShadow: 'var(--shadow)',
              }}
              title="Click or drag photo here to upload from PC"
            >
              {!user.avatar_url && (user.first_name?.[0] || 'U')}

              <div
                style={{
                  position: 'absolute',
                  inset: 0,
                  background: 'rgba(0, 0, 0, 0.52)',
                  display: 'flex',
                  flexDirection: 'column',
                  alignItems: 'center',
                  justifyContent: 'center',
                  color: 'var(--on-photo)',
                  opacity: uploadingAvatar ? 1 : 0,
                  transition: 'opacity 0.2s ease',
                  fontSize: 11.5,
                  fontWeight: 600,
                  gap: 4,
                }}
                onMouseEnter={(e) => {
                  if (!uploadingAvatar) e.currentTarget.style.opacity = '1';
                }}
                onMouseLeave={(e) => {
                  if (!uploadingAvatar) e.currentTarget.style.opacity = '0';
                }}
              >
                {uploadingAvatar ? (
                  <>
                    <Loader2 size={20} className="animate-spin" />
                    <span>Uploading...</span>
                  </>
                ) : (
                  <>
                    <Camera size={20} />
                    <span>Change</span>
                  </>
                )}
              </div>
            </div>

            <button
              type="button"
              onClick={() => fileInputRef.current?.click()}
              aria-label="Upload photo from PC"
              style={{
                position: 'absolute',
                bottom: 2,
                right: 2,
                width: 30,
                height: 30,
                borderRadius: '50%',
                background: 'var(--accent)',
                color: 'var(--on-accent)',
                display: 'grid',
                placeItems: 'center',
                cursor: 'pointer',
                border: '2px solid var(--solid)',
                boxShadow: 'var(--shadow)',
              }}
            >
              <Camera size={14} strokeWidth={2.4} />
            </button>
          </div>

          <input
            ref={fileInputRef}
            type="file"
            accept="image/png,image/jpeg,image/webp,image/gif"
            style={{ display: 'none' }}
            onChange={(e) => {
              if (e.target.files?.[0]) handleFileSelected(e.target.files[0]);
            }}
          />

          <div style={{ display: 'flex', justifyContent: 'center', gap: 8, marginBottom: 18 }}>
            <SylvaButton
              size="sm"
              variant="glass"
              icon={UploadCloud}
              disabled={uploadingAvatar}
              onClick={() => fileInputRef.current?.click()}
            >
              Upload from PC
            </SylvaButton>
            {user.avatar_url && (
              <SylvaButton
                size="sm"
                variant="danger"
                icon={Trash2}
                disabled={uploadingAvatar}
                onClick={() => setConfirmRemoveAvatar(true)}
                aria-label="Remove custom photo"
              />
            )}
          </div>

          <h2 style={{ fontFamily: 'var(--font-display)', fontSize: 22, fontWeight: 700, margin: '0 0 4px', color: 'var(--text)' }}>
            {user.first_name} {user.last_name}
          </h2>
          <p style={{ color: 'var(--muted)', fontSize: 13.5, margin: '0 0 20px' }}>
            {user.role || 'Member'}
          </p>

          <SylvaButton
            variant="danger"
            icon={LogOut}
            onClick={logout}
            style={{ width: '100%' }}
          >
            Sign Out
          </SylvaButton>
        </SylvaCard>

        {/* Right Details Column */}
        <div style={{ display: 'flex', flexDirection: 'column', gap: 18, gridColumn: 'span 1' }}>
          <SylvaCard
            title="Account Details"
            actions={<SylvaBadge tone="lime" icon={Shield}>Active</SylvaBadge>}
            stagger
          >
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(210px, 1fr))', gap: 16 }}>
              <div>
                <div className="sylva-eyebrow" style={{ padding: '0 0 6px' }}>Email Address</div>
                <div style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: 14, color: 'var(--text)' }}>
                  <Mail size={15} style={{ color: 'var(--muted)' }} />
                  <span>{user.email}</span>
                </div>
              </div>

              <div>
                <div className="sylva-eyebrow" style={{ padding: '0 0 6px' }}>Company</div>
                <div style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: 14, color: 'var(--text)' }}>
                  <Building size={15} style={{ color: 'var(--muted)' }} />
                  <span>{user.company || 'Not Specified'}</span>
                </div>
              </div>

              <div>
                <div className="sylva-eyebrow" style={{ padding: '0 0 6px' }}>Location</div>
                <div style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: 14, color: 'var(--text)' }}>
                  <MapPin size={15} style={{ color: 'var(--muted)' }} />
                  <span>{user.country || 'Not Specified'}</span>
                </div>
              </div>
            </div>
          </SylvaCard>

          <SylvaCard title="Email Bridge & Outlook Connection" stagger>
            <div
              style={{
                background: 'var(--well)',
                padding: 20,
                borderRadius: 16,
                border: '1px solid var(--line)',
              }}
            >
              {!loadingBridge && bridgeStatus && bridgeStatus.connected_email ? (
                <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
                    <div
                      style={{
                        width: 44,
                        height: 44,
                        borderRadius: 14,
                        background: bridgeStatus.status === 'online' ? 'var(--brand-bg)' : 'color-mix(in oklab, var(--sand) 20%, transparent)',
                        color: bridgeStatus.status === 'online' ? 'var(--good)' : 'var(--warning)',
                        display: 'grid',
                        placeItems: 'center',
                        flexShrink: 0,
                      }}
                    >
                      <Activity size={22} />
                    </div>
                    <div>
                      <div style={{ fontSize: 15.5, fontWeight: 700, color: 'var(--text)' }}>
                        {bridgeStatus.status === 'online' ? 'Bridge Online' : 'Bridge Offline (Account Linked)'}
                      </div>
                      <p style={{ margin: '2px 0 0', fontSize: 13, color: 'var(--muted)' }}>
                        {bridgeStatus.status === 'online'
                          ? 'Your Outlook account is securely linked and actively syncing.'
                          : 'Your Outlook account is linked, but the local bridge client is currently offline.'}
                      </p>
                    </div>
                  </div>

                  <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(190px, 1fr))', gap: 10 }}>
                    <div style={{ background: 'var(--glass-2)', padding: 12, borderRadius: 12, border: '1px solid var(--line)' }}>
                      <div className="sylva-eyebrow" style={{ padding: '0 0 4px' }}>Connected Email</div>
                      <div style={{ fontSize: 13.5, fontWeight: 600, color: 'var(--text)', display: 'flex', alignItems: 'center', gap: 6 }}>
                        <Mail size={14} style={{ color: 'var(--muted)' }} />
                        <span>{bridgeStatus.connected_email}</span>
                      </div>
                    </div>
                    <div style={{ background: 'var(--glass-2)', padding: 12, borderRadius: 12, border: '1px solid var(--line)' }}>
                      <div className="sylva-eyebrow" style={{ padding: '0 0 4px' }}>Last Heartbeat</div>
                      <div style={{ fontSize: 13.5, fontWeight: 600, color: 'var(--text)', display: 'flex', alignItems: 'center', gap: 6 }}>
                        <Clock size={14} style={{ color: 'var(--muted)' }} />
                        <span>{bridgeStatus.last_heartbeat ? new Date(bridgeStatus.last_heartbeat).toLocaleString() : 'Never'}</span>
                      </div>
                    </div>
                  </div>

                  {bridgeStatus.stats && (
                    <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: 10, padding: 14, borderRadius: 14, background: 'var(--glass-2)', border: '1px solid var(--line)', textAlign: 'center' }}>
                      <div>
                        <div style={{ fontSize: 22, fontWeight: 700, color: 'var(--text)' }}>{bridgeStatus.stats.pending || 0}</div>
                        <div style={{ fontSize: 11.5, color: 'var(--faint)' }}>Pending</div>
                      </div>
                      <div>
                        <div style={{ fontSize: 22, fontWeight: 700, color: 'var(--good)' }}>{bridgeStatus.stats.sent || 0}</div>
                        <div style={{ fontSize: 11.5, color: 'var(--faint)' }}>Sent</div>
                      </div>
                      <div>
                        <div style={{ fontSize: 22, fontWeight: 700, color: 'var(--bad)' }}>{bridgeStatus.stats.failed || 0}</div>
                        <div style={{ fontSize: 11.5, color: 'var(--faint)' }}>Failed</div>
                      </div>
                    </div>
                  )}

                  <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap' }}>
                    <SylvaButton variant="danger" onClick={handleDisconnectOutlook} style={{ flex: 1 }}>
                      Disconnect Outlook
                    </SylvaButton>
                    <SylvaButton variant="primary" onClick={handleConnectOutlook} style={{ flex: 1 }}>
                      Reconnect Account
                    </SylvaButton>
                  </div>
                </div>
              ) : (
                <div style={{ textAlign: 'center', padding: '14px 8px' }}>
                  <div
                    style={{
                      width: 52,
                      height: 52,
                      borderRadius: 18,
                      background: 'var(--glass-2)',
                      border: '1px solid var(--rim)',
                      display: 'grid',
                      placeItems: 'center',
                      margin: '0 auto 14px',
                      color: 'var(--muted)',
                    }}
                  >
                    <LinkIcon size={24} />
                  </div>
                  <h3 style={{ margin: '0 0 6px', fontSize: 16.5, fontWeight: 700, color: 'var(--text)' }}>
                    {bridgeError ? 'Failed to check status — please refresh' : 'Outlook Not Connected'}
                  </h3>
                  <p style={{ margin: '0 auto 18px', fontSize: 13.5, color: 'var(--muted)', maxWidth: 380 }}>
                    Connect your Microsoft Outlook account to enable the TalentOps Email Bridge and campaign tracking.
                  </p>
                  <SylvaButton variant="primary" onClick={handleConnectOutlook}>
                    Connect Outlook Account
                  </SylvaButton>
                </div>
              )}
            </div>
          </SylvaCard>

          <SylvaCard title="Authentication" icon={Key} stagger>
            {isGoogle ? (
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', padding: 16, background: 'var(--well)', borderRadius: 16, border: '1px solid var(--line)', gap: 12 }}>
                <div>
                  <div style={{ fontWeight: 700, fontSize: 14.5, color: 'var(--text)', marginBottom: 3 }}>
                    Google OAuth Connected
                  </div>
                  <div style={{ color: 'var(--muted)', fontSize: 13 }}>
                    You sign in using Google Workspace. Password management is handled via Google.
                  </div>
                </div>
                <img
                  src="https://upload.wikimedia.org/wikipedia/commons/c/c1/Google_%22G%22_logo.svg"
                  alt="Google"
                  style={{ width: 22, height: 22, flexShrink: 0 }}
                />
              </div>
            ) : (
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', padding: 16, background: 'var(--well)', borderRadius: 16, border: '1px solid var(--line)', gap: 12, flexWrap: 'wrap' }}>
                <div>
                  <div style={{ fontWeight: 700, fontSize: 14.5, color: 'var(--text)', marginBottom: 3 }}>
                    Password Authentication
                  </div>
                  <div style={{ color: 'var(--muted)', fontSize: 13 }}>
                    You use a local TalentOps password to access this account.
                  </div>
                </div>
                <SylvaButton size="sm" variant="primary" onClick={() => navigate({ to: '/settings' })}>
                  Change Password
                </SylvaButton>
              </div>
            )}
          </SylvaCard>
        </div>
      </div>
    </div>
  );
}
