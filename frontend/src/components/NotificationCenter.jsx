import { useState, useEffect, useCallback } from 'react';
import { Bell, Check, Info, AlertTriangle, AlertCircle, Radio, Send, Plus, X, ShieldAlert, CheckCircle2, XCircle } from 'lucide-react';
import api from '../services/api';
import { motion, AnimatePresence } from 'framer-motion';
import { useAuth } from '../context/AuthContext';
import toast from 'react-hot-toast';
import { SylvaBadge, SylvaButton, SylvaIconButton } from './sylva';

export default function NotificationCenter() {
  const { user, isAdmin } = useAuth();
  const canBroadcast = Boolean(
    isAdmin || user?.role === 'admin' || user?.email === 'abhishekjadon824@gmail.com'
  );

  const [isOpen, setIsOpen] = useState(false);
  const [notifications, setNotifications] = useState([]);
  const [pendingApprovals, setPendingApprovals] = useState([]);
  const [decidingId, setDecidingId] = useState(null);
  const [showComposer, setShowComposer] = useState(false);
  const [isSending, setIsSending] = useState(false);
  const [composerForm, setComposerForm] = useState({
    title: '',
    message: '',
    type: 'info',
  });

  const fetchNotifications = useCallback(async () => {
    try {
      const res = await api.get('/notifications', { skipCache: true });
      if (Array.isArray(res.data)) {
        setNotifications(res.data);
      }
      if (isAdmin) {
        const pendingRes = await api.get('/admin/devices/pending-approvals', { skipCache: true });
        if (Array.isArray(pendingRes.data?.pending)) {
          setPendingApprovals(pendingRes.data.pending);
        }
      }
    } catch (e) {
      console.error(e);
    }
  }, [isAdmin]);

  const handleApprovalDecision = async (reqItem, decision) => {
    const deviceId = reqItem?.device_id;
    if (!deviceId || decidingId) return;
    setDecidingId(deviceId);
    try {
      await api.post(`/admin/devices/${deviceId}/decision`, { decision });
      setPendingApprovals((prev) => prev.filter((item) => item.device_id !== deviceId));
      setIsOpen(false);
      window.dispatchEvent(
        new CustomEvent('talentops:login-approval-updated', {
          detail: {
            decision,
            name: reqItem.full_name || reqItem.user_email,
            email: reqItem.user_email,
          },
        })
      );
      await fetchNotifications();
    } catch (err) {
      toast.error(err.response?.data?.detail || 'Failed to update approval');
    } finally {
      setDecidingId(null);
    }
  };

  useEffect(() => {
    fetchNotifications();
    const interval = setInterval(() => {
      if (typeof document !== 'undefined' && document.hidden) return;
      fetchNotifications();
    }, 90000);
    return () => clearInterval(interval);
  }, [fetchNotifications]);

  useEffect(() => {
    window.dispatchEvent(
      new CustomEvent(isOpen ? 'talentops:notifications-opened' : 'talentops:notifications-closed')
    );
  }, [isOpen]);

  useEffect(() => {
    const handleToggle = () => setIsOpen((o) => !o);
    const onKeyDown = (e) => {
      if (e.key === 'Escape') setIsOpen(false);
    };
    window.addEventListener('toggle-notification-center', handleToggle);
    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('talentops:login-approval-updated', fetchNotifications);
    return () => {
      window.removeEventListener('toggle-notification-center', handleToggle);
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('talentops:login-approval-updated', fetchNotifications);
    };
  }, [fetchNotifications]);

  const markAllRead = async () => {
    try {
      await api.post('/notifications/read');
      setNotifications((prev) => prev.map((n) => ({ ...n, read: true })));
    } catch (e) {
      console.error(e);
    }
  };

  const markItemRead = async (id) => {
    try {
      await api.post(`/notifications/${id}/read`);
      setNotifications((prev) => prev.map((n) => (n.id === id ? { ...n, read: true } : n)));
    } catch (e) {
      console.error(e);
    }
  };

  const handleSendBroadcast = async (e) => {
    e.preventDefault();
    if (!composerForm.title.trim() || !composerForm.message.trim()) {
      toast.error('Title and message are required');
      return;
    }
    setIsSending(true);
    try {
      const res = await api.post('/notifications', {
        title: composerForm.title.trim(),
        message: composerForm.message.trim(),
        type: composerForm.type,
        user_id: null,
      });
      if (res.data?.notification) {
        setNotifications((prev) => [
          res.data.notification,
          ...prev.filter((x) => x.id !== res.data.notification.id),
        ]);
      }
      toast.success('Fleet broadcast dispatched successfully.');
      setComposerForm({ title: '', message: '', type: 'info' });
      setShowComposer(false);
      await fetchNotifications();
    } catch (err) {
      toast.error(err.response?.data?.detail || 'Failed to dispatch broadcast');
    } finally {
      setIsSending(false);
    }
  };

  const unreadCount = notifications.filter((n) => !n.read).length + (isAdmin ? pendingApprovals.length : 0);

  return (
    <div style={{ position: 'relative' }}>
      <SylvaIconButton
        label="Notifications"
        icon={Bell}
        badgeDot={unreadCount > 0}
        active={isOpen}
        onClick={() => setIsOpen((o) => !o)}
      />

      <AnimatePresence>
        {isOpen && (
          <>
            <div
              onClick={() => setIsOpen(false)}
              style={{ position: 'fixed', inset: 0, zIndex: 89 }}
            />
            <motion.div
              role="dialog"
              aria-label="Notifications"
              initial={{ opacity: 0, y: 8, scale: 0.97 }}
              animate={{ opacity: 1, y: 0, scale: 1 }}
              exit={{ opacity: 0, y: 8, scale: 0.97 }}
              transition={{ duration: 0.18, ease: [0.2, 0.8, 0.2, 1] }}
              style={{
                position: 'absolute',
                top: 50,
                right: 0,
                width: 'min(390px, calc(100vw - 24px))',
                maxHeight: '78vh',
                background: 'var(--float)',
                border: '1px solid var(--line-2)',
                borderRadius: 'var(--r-drawer)',
                zIndex: 90,
                boxShadow: 'var(--shadow-pop)',
                display: 'flex',
                flexDirection: 'column',
                overflow: 'hidden',
              }}
            >
              <div
                style={{
                  padding: '16px 18px',
                  borderBottom: '1px solid var(--line)',
                  display: 'flex',
                  justifyContent: 'space-between',
                  alignItems: 'center',
                  gap: 10,
                }}
              >
                <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                  <h3 style={{ margin: 0, fontSize: 15, fontWeight: 700, color: 'var(--text)' }}>
                    Notifications
                  </h3>
                  {unreadCount > 0 && <SylvaBadge tone="coral">{unreadCount} new</SylvaBadge>}
                </div>
                <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                  {canBroadcast && (
                    <SylvaButton
                      size="sm"
                      variant={showComposer ? 'ghost' : 'glass'}
                      icon={showComposer ? X : Plus}
                      onClick={() => setShowComposer(!showComposer)}
                      title="Dispatch fleet broadcast"
                    >
                      {showComposer ? 'Cancel' : 'Broadcast'}
                    </SylvaButton>
                  )}
                  {unreadCount > 0 && (
                    <button
                      type="button"
                      onClick={markAllRead}
                      style={{
                        background: 'none',
                        border: 'none',
                        color: 'var(--brand)',
                        fontSize: 12.5,
                        cursor: 'pointer',
                        fontWeight: 650,
                      }}
                    >
                      Mark all read
                    </button>
                  )}
                </div>
              </div>

              {canBroadcast && showComposer && (
                <form
                  onSubmit={handleSendBroadcast}
                  style={{
                    padding: '14px 16px',
                    background: 'var(--well)',
                    borderBottom: '1px solid var(--line)',
                    display: 'flex',
                    flexDirection: 'column',
                    gap: 8,
                  }}
                >
                  <div
                    style={{
                      fontSize: 12,
                      fontWeight: 700,
                      color: 'var(--text)',
                      display: 'flex',
                      alignItems: 'center',
                      gap: 6,
                    }}
                  >
                    <Radio size={13} style={{ color: 'var(--brand)' }} />
                    <span>Dispatch Global Fleet Broadcast</span>
                  </div>
                  <input
                    type="text"
                    placeholder="Broadcast title..."
                    value={composerForm.title}
                    onChange={(e) => setComposerForm({ ...composerForm, title: e.target.value })}
                  />
                  <textarea
                    rows={2}
                    placeholder="Broadcast announcement message..."
                    value={composerForm.message}
                    onChange={(e) => setComposerForm({ ...composerForm, message: e.target.value })}
                    style={{ resize: 'none' }}
                  />
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginTop: 2 }}>
                    <select
                      value={composerForm.type}
                      onChange={(e) => setComposerForm({ ...composerForm, type: e.target.value })}
                      style={{ minHeight: 34, padding: '4px 10px', fontSize: 12.5 }}
                    >
                      <option value="info">Info</option>
                      <option value="update">Update</option>
                      <option value="success">Success</option>
                      <option value="warning">Warning</option>
                    </select>
                    <SylvaButton
                      type="submit"
                      size="sm"
                      variant="primary"
                      icon={Send}
                      loading={isSending}
                    >
                      {isSending ? 'Sending...' : 'Send Broadcast'}
                    </SylvaButton>
                  </div>
                </form>
              )}

              <div style={{ overflowY: 'auto', flex: 1, padding: 8 }}>
                {isAdmin && pendingApprovals.length > 0 && (
                  <div style={{ marginBottom: 8 }}>
                    <div
                      style={{
                        fontSize: 11,
                        fontWeight: 750,
                        textTransform: 'uppercase',
                        letterSpacing: '0.05em',
                        color: 'var(--sand)',
                        padding: '6px 10px 4px',
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'space-between',
                      }}
                    >
                      <span>Login Entrance Requests ({pendingApprovals.length})</span>
                      <button
                        type="button"
                        onClick={() => {
                          setIsOpen(false);
                          window.dispatchEvent(new CustomEvent('talentops:open-login-approvals'));
                        }}
                        style={{
                          background: 'none',
                          border: 'none',
                          color: 'var(--brand)',
                          fontSize: 11,
                          fontWeight: 700,
                          cursor: 'pointer',
                        }}
                      >
                        Open Popup
                      </button>
                    </div>
                    {pendingApprovals.map((req) => (
                      <div
                        key={`pending-${req.device_id}`}
                        style={{
                          padding: '12px 14px',
                          background: 'color-mix(in srgb, var(--sand) 8%, var(--well))',
                          border: '1px solid color-mix(in srgb, var(--sand) 28%, var(--line))',
                          borderRadius: 14,
                          margin: '4px 0',
                          display: 'flex',
                          flexDirection: 'column',
                          gap: 8,
                        }}
                      >
                        <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                          <ShieldAlert size={16} style={{ color: 'var(--sand)', flexShrink: 0 }} />
                          <div style={{ flex: 1, minWidth: 0 }}>
                            <div style={{ fontSize: 13, fontWeight: 700, color: 'var(--text)' }}>
                              {req.full_name} ({req.role_name})
                            </div>
                            <div style={{ fontSize: 12, color: 'var(--muted)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                              {req.user_email} · {req.device_name} · {req.ip_address}
                            </div>
                          </div>
                        </div>
                        <div style={{ display: 'flex', gap: 8 }}>
                          <SylvaButton
                            size="sm"
                            variant="primary"
                            disabled={decidingId === req.device_id}
                            onClick={() => handleApprovalDecision(req, 'allow')}
                            icon={CheckCircle2}
                            style={{ flex: 1, justifyContent: 'center', background: 'var(--good, #16a34a)', borderColor: 'var(--good, #16a34a)' }}
                          >
                            Allow
                          </SylvaButton>
                          <SylvaButton
                            size="sm"
                            variant="ghost"
                            disabled={decidingId === req.device_id}
                            onClick={() => handleApprovalDecision(req, 'deny')}
                            icon={XCircle}
                            style={{ flex: 1, justifyContent: 'center', color: 'var(--bad, #ef4444)' }}
                          >
                            Deny
                          </SylvaButton>
                        </div>
                      </div>
                    ))}
                  </div>
                )}

                {notifications.length === 0 && (!isAdmin || pendingApprovals.length === 0) ? (
                  <div style={{ padding: 40, textAlign: 'center', color: 'var(--faint)', fontSize: 13.5 }}>
                    No notifications yet.
                  </div>
                ) : (
                  notifications.map((n) => {
                    let Icon = Info;
                    let color = 'var(--sky)';
                    if (n.type === 'success') { Icon = Check; color = 'var(--good)'; }
                    if (n.type === 'warning') { Icon = AlertTriangle; color = 'var(--sand)'; }
                    if (n.type === 'error') { Icon = AlertCircle; color = 'var(--coral)'; }
                    if (n.type === 'update') { Icon = Radio; color = 'var(--brand)'; }

                    return (
                      <div
                        key={n.id}
                        onClick={() => !n.read && markItemRead(n.id)}
                        style={{
                          display: 'flex',
                          gap: 12,
                          padding: '12px 14px',
                          background: n.read ? 'transparent' : 'var(--well)',
                          border: n.read ? '1px solid transparent' : '1px solid var(--line)',
                          borderRadius: 14,
                          margin: '3px 0',
                          cursor: n.read ? 'default' : 'pointer',
                          transition: 'background 0.14s var(--ease)',
                        }}
                        title={n.read ? '' : 'Click to mark as read'}
                      >
                        <div
                          style={{
                            flexShrink: 0,
                            width: 32,
                            height: 32,
                            borderRadius: 10,
                            background: `color-mix(in oklab, ${color} 16%, transparent)`,
                            color,
                            display: 'flex',
                            alignItems: 'center',
                            justifyContent: 'center',
                          }}
                        >
                          <Icon size={16} />
                        </div>
                        <div style={{ flex: 1, minWidth: 0 }}>
                          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'baseline', gap: 8 }}>
                            <div style={{ fontSize: 13.5, fontWeight: n.read ? 600 : 700, color: 'var(--text)', marginBottom: 2 }}>
                              {n.title}
                            </div>
                            {!n.read && (
                              <span style={{ width: 7, height: 7, borderRadius: 999, background: color, flexShrink: 0 }} />
                            )}
                          </div>
                          <div style={{ fontSize: 12.5, color: 'var(--muted)', lineHeight: 1.4 }}>{n.message}</div>
                          <div style={{ fontSize: 11, color: 'var(--faint)', marginTop: 5 }}>
                            {n.created_at ? new Date(n.created_at).toLocaleString() : ''}
                          </div>
                        </div>
                      </div>
                    );
                  })
                )}
              </div>
            </motion.div>
          </>
        )}
      </AnimatePresence>
    </div>
  );
}
