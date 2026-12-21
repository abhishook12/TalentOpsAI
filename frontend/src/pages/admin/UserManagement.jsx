import { toast } from 'react-hot-toast'
import React, { useState, useEffect, useCallback, useRef } from 'react';
import api, { getErrorMessage } from '../../services/api';
import { UploadCloud, Camera, Trash2, Loader2 } from 'lucide-react';
import TeamRevealReportCard from '../../components/admin/TeamRevealReportCard';

export default function UserManagement() {
  const [users, setUsers] = useState([]);
  const [analytics, setAnalytics] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  
  // Filters & Pagination
  const [search, setSearch] = useState('');
  const [roleFilter, setRoleFilter] = useState('');
  const [statusFilter, setStatusFilter] = useState('');
  const [page, setPage] = useState(1);
  const [totalPages, setTotalPages] = useState(1);
  const limit = 50;
  
  // Selection & Details
  const [selectedUsers, setSelectedUsers] = useState([]);
  const [selectedUserDetail, setSelectedUserDetail] = useState(null);
  const [userDetailLoading, setUserDetailLoading] = useState(false);
  const [userSessions, setUserSessions] = useState([]);
  const [userHistory, setUserHistory] = useState([]);
  const [uploadingAvatarId, setUploadingAvatarId] = useState(null);
  const adminFileInputRef = useRef(null);
  
  // Modals / Overlays
  const [showCreateModal, setShowCreateModal] = useState(false);
  const [newUser, setNewUser] = useState({ email: '', first_name: '', last_name: '', role_name: 'user', company: '' });

  const handleAdminAvatarUpload = async (userId, file) => {
    if (!file) return;
    if (!file.type.startsWith('image/')) {
      toast.error('Please select a valid image file (.jpg, .png, .webp)');
      return;
    }
    const formData = new FormData();
    formData.append('file', file);
    setUploadingAvatarId(userId);
    try {
      const res = await api.post(`/users/${userId}/avatar`, formData, {
        headers: { 'Content-Type': 'multipart/form-data' }
      });
      const newAvatar = res.data.avatar_url;
      setSelectedUserDetail(prev => prev ? { ...prev, avatar_url: newAvatar } : null);
      setUsers(prev => prev.map(u => u.id === userId ? { ...u, avatar_url: newAvatar } : u));
      toast.success('User photo updated successfully!');
    } catch (err) {
      toast.error(getErrorMessage(err, 'Failed to upload user photo'));
    } finally {
      setUploadingAvatarId(null);
      if (adminFileInputRef.current) adminFileInputRef.current.value = '';
    }
  };

  const handleAdminRemoveAvatar = async (userId) => {
    if (!window.confirm('Remove photo for this user?')) return;
    setUploadingAvatarId(userId);
    try {
      await api.delete(`/users/${userId}/avatar`);
      setSelectedUserDetail(prev => prev ? { ...prev, avatar_url: null } : null);
      setUsers(prev => prev.map(u => u.id === userId ? { ...u, avatar_url: null } : u));
      toast.success('User photo removed');
    } catch (err) {
      toast.error(getErrorMessage(err, 'Failed to remove user photo'));
    } finally {
      setUploadingAvatarId(null);
    }
  };

  const loadAnalytics = useCallback(async () => {
    try {
      const { data } = await api.get('/users/analytics');
      setAnalytics(data);
    } catch (err) {
      console.error("Failed to load analytics", err);
    }
  }, []);

  const loadUsers = useCallback(async () => {
    setLoading(true);
    try {
      const { data } = await api.get('/users', { 
        params: { 
          search: search || undefined,
          role: roleFilter || undefined,
          status: statusFilter || undefined,
          skip: (page - 1) * limit,
          limit
        } 
      });
      setUsers(data.items || []);
      setTotalPages(data.pages || 1);
    } catch (err) {
      setError(getErrorMessage(err, 'Failed to load users'));
    } finally {
      setLoading(false);
    }
  }, [search, roleFilter, statusFilter, page, limit]);

  useEffect(() => {
    loadAnalytics();
  }, [loadAnalytics]);

  useEffect(() => {
    const timer = setTimeout(() => {
      loadUsers();
    }, 400);
    return () => clearTimeout(timer);
  }, [loadUsers]);

  const toggleSelection = (id) => {
    if (selectedUsers.includes(id)) {
      setSelectedUsers(selectedUsers.filter(uId => uId !== id));
    } else {
      setSelectedUsers([...selectedUsers, id]);
    }
  };

  const toggleAll = () => {
    if (selectedUsers.length === users.length && users.length > 0) {
      setSelectedUsers([]);
    } else {
      setSelectedUsers(users.map(u => u.id));
    }
  };

  const executeBulkAction = async (action, value) => {
    if (selectedUsers.length === 0) return;
    if (!window.confirm(`Are you sure you want to perform this action on ${selectedUsers.length} users?`)) return;
    
    try {
      await api.post('/users/bulk-action', { user_ids: selectedUsers, action, value });
      setSelectedUsers([]);
      loadUsers();
      loadAnalytics();
    } catch (err) {
      toast.error(getErrorMessage(err, 'Bulk action failed'));
    }
  };

  const updateRole = async (user, role_name) => {
    try {
      await api.put(`/users/${user.id}/status`, { role_name });
      loadUsers();
    } catch (err) {
      toast.error(getErrorMessage(err, 'Failed to update user role'));
    }
  };

  const deleteUser = async (id) => {
    if (!window.confirm("Are you sure you want to delete this user?")) return;
    try {
      await api.delete(`/users/${id}`);
      loadUsers();
      loadAnalytics();
    } catch (err) {
      toast.error(getErrorMessage(err, 'Failed to delete user'));
    }
  };

  const forceLogout = async (id) => {
    if (!window.confirm("Force logout all active sessions for this user?")) return;
    try {
      await api.post(`/users/${id}/force-logout`);
      toast.success("User has been logged out.");
      if (selectedUserDetail?.id === id) loadUserDetails(id);
    } catch (err) {
      toast.error(getErrorMessage(err, 'Failed to force logout'));
    }
  };

  const loadUserDetails = async (id) => {
    setUserDetailLoading(true);
    setSelectedUserDetail(null);
    try {
      const [userRes, sessionsRes, historyRes] = await Promise.all([
        api.get(`/users/${id}`),
        api.get(`/users/${id}/sessions`),
        api.get(`/users/${id}/login-history`)
      ]);
      setSelectedUserDetail(userRes.data);
      setUserSessions(sessionsRes.data);
      setUserHistory(historyRes.data);
    } catch (err) {
      toast.error(getErrorMessage(err, 'Failed to load user details'));
    } finally {
      setUserDetailLoading(false);
    }
  };

  const handleCreateUser = async (e) => {
    e.preventDefault();
    try {
      await api.post('/users/', newUser);
      setShowCreateModal(false);
      setNewUser({ email: '', first_name: '', last_name: '', role_name: 'user', company: '' });
      loadUsers();
      loadAnalytics();
    } catch (err) {
      toast.error(getErrorMessage(err, 'Failed to create user'));
    }
  };

  return (
    <div className="page-enter" style={{ padding: '24px 16px', maxWidth: 1400, margin: '0 auto', color: 'var(--text)' }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 14, marginBottom: 24 }}>
        <div>
          <h1 style={{ margin: 0, fontSize: 26, fontWeight: 750, color: 'var(--text)', letterSpacing: '-0.02em' }}>User Management</h1>
          <p style={{ margin: '6px 0 0', color: 'var(--muted)', fontSize: 13.5 }}>Manage roles, permissions, and platform access.</p>
        </div>
        <button type="button" onClick={() => setShowCreateModal(true)} className="sylva-btn sylva-btn--primary">
          + Add New User
        </button>
      </div>

      {/* Analytics Cards */}
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(200px, 1fr))', gap: 16, marginBottom: 24 }}>
        {[
          { label: 'Total Users', value: analytics?.total || 0, color: 'var(--sky)' },
          { label: 'Active Users', value: analytics?.active || 0, color: 'var(--good)' },
          { label: 'Inactive Users', value: analytics?.inactive || 0, color: 'var(--warning)' },
          { label: 'New This Week', value: analytics?.new_last_7_days || 0, color: 'var(--brand)' }
        ].map((stat, i) => (
          <div key={i} className="sylva-card" style={{ padding: 20, position: 'relative', overflow: 'hidden' }}>
            <div style={{ position: 'absolute', top: 0, left: 0, width: 4, height: '100%', background: stat.color }} />
            <div style={{ color: 'var(--faint)', fontSize: 12, fontWeight: 650, textTransform: 'uppercase', letterSpacing: 0.5 }}>{stat.label}</div>
            <div style={{ fontSize: 30, fontWeight: 750, marginTop: 8, color: 'var(--text)' }}>{stat.value}</div>
          </div>
        ))}
      </div>

      {/* Toolbar */}
      <div style={{ display: 'flex', gap: 12, marginBottom: 18, flexWrap: 'wrap' }}>
        <input
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          placeholder="Search by name, email, or company..."
          className="sylva-input"
          style={{ flex: '1 1 280px' }}
        />
        <select
          value={roleFilter}
          onChange={(e) => setRoleFilter(e.target.value)}
          className="sylva-input"
          style={{ width: 'auto', minWidth: 140 }}
        >
          <option value="">All Roles</option>
          <option value="superadmin">Superadmin</option>
          <option value="admin">Admin</option>
          <option value="user">User</option>
        </select>
        <select
          value={statusFilter}
          onChange={(e) => setStatusFilter(e.target.value)}
          className="sylva-input"
          style={{ width: 'auto', minWidth: 140 }}
        >
          <option value="">All Statuses</option>
          <option value="Active">Active</option>
          <option value="Inactive">Inactive</option>
          <option value="Deleted">Deleted</option>
        </select>

        {selectedUsers.length > 0 && (
          <div style={{ display: 'flex', alignItems: 'center', gap: 10, background: 'var(--brand-bg)', padding: '6px 14px', borderRadius: 10, border: '1px solid var(--brand-border)' }}>
            <span style={{ fontSize: 13, fontWeight: 650, color: 'var(--brand)' }}>{selectedUsers.length} selected</span>
            <button type="button" onClick={() => executeBulkAction('status', 'Active')} className="sylva-btn sylva-btn--sm sylva-btn--glass" style={{ color: 'var(--good)' }}>Activate</button>
            <button type="button" onClick={() => executeBulkAction('status', 'Inactive')} className="sylva-btn sylva-btn--sm sylva-btn--glass">Deactivate</button>
            <button type="button" onClick={() => executeBulkAction('delete')} className="sylva-btn sylva-btn--sm sylva-btn--danger">Delete</button>
          </div>
        )}
      </div>

      {error && (
        <div style={{ color: 'var(--bad)', padding: 12, background: 'color-mix(in srgb, var(--bad) 10%, transparent)', border: '1px solid color-mix(in srgb, var(--bad) 26%, transparent)', borderRadius: 10, marginBottom: 18 }}>
          {error}
        </div>
      )}

      <div style={{ display: 'flex', gap: 20, flexWrap: 'wrap', alignItems: 'flex-start' }}>
        {/* Main Table */}
        <div className="sylva-card custom-scrollbar" style={{ flex: '1 1 560px', padding: 0, overflowX: 'auto', overflowY: 'auto', maxHeight: 'calc(100vh - 300px)' }}>
          <table style={{ width: '100%', borderCollapse: 'collapse', textAlign: 'left', fontSize: 14 }}>
            <thead style={{ background: 'var(--well)', borderBottom: '1px solid var(--line)' }}>
              <tr>
                <th style={{ padding: '14px 16px', width: 40 }}><input type="checkbox" checked={users.length > 0 && selectedUsers.length === users.length} onChange={toggleAll} /></th>
                <th style={{ padding: '14px 16px', fontWeight: 650, color: 'var(--faint)', fontSize: 12 }}>User</th>
                <th style={{ padding: '14px 16px', fontWeight: 650, color: 'var(--faint)', fontSize: 12 }}>Company</th>
                <th style={{ padding: '14px 16px', fontWeight: 650, color: 'var(--faint)', fontSize: 12 }}>Role</th>
                <th style={{ padding: '14px 16px', fontWeight: 650, color: 'var(--faint)', fontSize: 12 }}>Status</th>
                <th style={{ padding: '14px 16px', fontWeight: 650, color: 'var(--faint)', fontSize: 12 }}>Actions</th>
              </tr>
            </thead>
            <tbody>
              {loading && users.length === 0 ? (
                <tr><td colSpan={6} style={{ padding: '24px 20px', textAlign: 'center', color: 'var(--muted)' }}>Loading users...</td></tr>
              ) : users.length === 0 ? (
                <tr><td colSpan={6} style={{ padding: 40, textAlign: 'center', color: 'var(--muted)' }}>No users found.</td></tr>
              ) : (
                users.map(user => (
                  <tr key={user.id} style={{ borderBottom: '1px solid var(--line)', transition: 'background 0.2s', cursor: 'pointer' }} onClick={() => loadUserDetails(user.id)} className="hover-row">
                    <td style={{ padding: '14px 16px' }} onClick={(e) => e.stopPropagation()}>
                      <input type="checkbox" checked={selectedUsers.includes(user.id)} onChange={() => toggleSelection(user.id)} />
                    </td>
                    <td style={{ padding: '14px 16px' }}>
                      <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
                        {user.avatar_url ? (
                          <img
                            src={user.avatar_url}
                            alt="User avatar"
                            style={{ width: 34, height: 34, borderRadius: '50%', objectFit: 'cover', border: '1px solid var(--line)', flexShrink: 0 }}
                          />
                        ) : (
                          <div style={{
                            width: 34, height: 34, borderRadius: '50%',
                            background: 'var(--accent)',
                            display: 'flex', alignItems: 'center', justifyContent: 'center',
                            fontWeight: 700, fontSize: 13, color: 'var(--on-accent)', flexShrink: 0
                          }}>
                            {user.first_name?.[0] || 'U'}
                          </div>
                        )}
                        <div>
                          <div style={{ fontWeight: 650, color: 'var(--text)' }}>{user.first_name} {user.last_name}</div>
                          <div style={{ fontSize: 12, color: 'var(--faint)' }}>{user.email}</div>
                        </div>
                      </div>
                    </td>
                    <td style={{ padding: '14px 16px', color: 'var(--muted)' }}>{user.company || '-'}</td>
                    <td style={{ padding: '14px 16px' }} onClick={(e) => e.stopPropagation()}>
                      <select
                        value={user.role_name}
                        onChange={(e) => updateRole(user, e.target.value)}
                        className="sylva-input"
                        style={{ padding: '6px 10px', fontSize: 13, height: 'auto' }}
                      >
                        <option value="superadmin">Superadmin</option>
                        <option value="admin">Admin</option>
                        <option value="user">User</option>
                        <option value="readonly">Read-Only</option>
                      </select>
                    </td>
                    <td style={{ padding: '14px 16px' }}>
                      <span className={`sylva-badge ${user.status === 'Active' ? 'sylva-badge--lime' : user.status === 'Inactive' ? 'sylva-badge--sand' : 'sylva-badge--coral'}`}>
                        {user.status || 'Unknown'}
                      </span>
                    </td>
                    <td style={{ padding: '14px 16px' }} onClick={(e) => e.stopPropagation()}>
                      <div style={{ display: 'flex', gap: 8 }}>
                        <button type="button" onClick={() => forceLogout(user.id)} className="sylva-btn sylva-btn--sm sylva-btn--glass">Logout</button>
                        <button type="button" onClick={() => deleteUser(user.id)} className="sylva-btn sylva-btn--sm sylva-btn--danger">Delete</button>
                      </div>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
          
          {/* Pagination */}
          {totalPages > 1 && (
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', padding: 16, borderTop: '1px solid var(--line)' }}>
              <button type="button" disabled={page === 1} onClick={() => setPage(page - 1)} className="sylva-btn sylva-btn--sm sylva-btn--glass">Previous</button>
              <span style={{ fontSize: 13, color: 'var(--muted)' }}>Page {page} of {totalPages}</span>
              <button type="button" disabled={page === totalPages} onClick={() => setPage(page + 1)} className="sylva-btn sylva-btn--sm sylva-btn--glass">Next</button>
            </div>
          )}
        </div>

        {/* Side Panel (Slide out) */}
        {selectedUserDetail && (
          <div className="sylva-card" style={{ width: 'min(400px, 100%)', background: 'var(--float)', padding: 0, display: 'flex', flexDirection: 'column', overflow: 'hidden' }}>
            <div style={{ padding: 18, borderBottom: '1px solid var(--line)', display: 'flex', justifyContent: 'space-between', alignItems: 'center', background: 'var(--well)' }}>
              <h2 style={{ margin: 0, fontSize: 17, fontWeight: 700, color: 'var(--text)' }}>User Details</h2>
              <button type="button" onClick={() => setSelectedUserDetail(null)} className="sylva-circle-btn" aria-label="Close">
                &times;
              </button>
            </div>
            
            <div style={{ padding: 20, overflowY: 'auto', flex: 1 }}>
              <div style={{ textAlign: 'center', marginBottom: 22 }}>
                <div style={{ position: 'relative', width: 84, height: 84, margin: '0 auto 12px' }}>
                  {selectedUserDetail.avatar_url ? (
                    <img
                      src={selectedUserDetail.avatar_url}
                      alt="User avatar"
                      style={{
                        width: 84, height: 84, borderRadius: '50%', objectFit: 'cover',
                        border: '2px solid var(--line)', boxShadow: 'var(--shadow)'
                      }}
                    />
                  ) : (
                    <div style={{
                      width: 84, height: 84, borderRadius: '50%',
                      background: 'var(--accent)',
                      display: 'flex', alignItems: 'center', justifyContent: 'center',
                      fontSize: 28, fontWeight: 800, color: 'var(--on-accent)',
                      border: '2px solid var(--line)'
                    }}>
                      {selectedUserDetail.first_name?.[0]}{selectedUserDetail.last_name?.[0]}
                    </div>
                  )}

                  {uploadingAvatarId === selectedUserDetail.id && (
                    <div style={{
                      position: 'absolute', inset: 0, borderRadius: '50%',
                      background: 'var(--scrim)', display: 'flex', alignItems: 'center', justifyContent: 'center'
                    }}>
                      <Loader2 size={24} className="animate-spin" style={{ color: 'var(--brand)' }} />
                    </div>
                  )}
                </div>

                {/* Upload from PC & Remove controls for admin */}
                <div style={{ display: 'flex', justifyContent: 'center', gap: 8, marginBottom: 12 }}>
                  <button
                    type="button"
                    onClick={() => adminFileInputRef.current?.click()}
                    disabled={uploadingAvatarId === selectedUserDetail.id}
                    className="sylva-btn sylva-btn--sm sylva-btn--glass"
                    title="Upload photo for this user from your PC"
                  >
                    <UploadCloud size={13} /> Upload Photo from PC
                  </button>
                  {selectedUserDetail.avatar_url && (
                    <button
                      type="button"
                      onClick={() => handleAdminRemoveAvatar(selectedUserDetail.id)}
                      disabled={uploadingAvatarId === selectedUserDetail.id}
                      className="sylva-btn sylva-btn--sm sylva-btn--danger"
                      title="Remove user photo"
                    >
                      <Trash2 size={12} />
                    </button>
                  )}
                </div>

                <input
                  ref={adminFileInputRef}
                  type="file"
                  accept="image/png,image/jpeg,image/webp,image/gif"
                  style={{ display: 'none' }}
                  onChange={(e) => {
                    if (e.target.files?.[0]) handleAdminAvatarUpload(selectedUserDetail.id, e.target.files[0]);
                  }}
                />

                <h3 style={{ margin: '0 0 4px', fontSize: 19, color: 'var(--text)' }}>{selectedUserDetail.first_name} {selectedUserDetail.last_name}</h3>
                <div style={{ color: 'var(--muted)', fontSize: 13.5 }}>{selectedUserDetail.email}</div>
              </div>

              <div style={{ marginBottom: 22 }}>
                <h4 style={{ margin: '0 0 10px', fontSize: 11.5, textTransform: 'uppercase', color: 'var(--faint)', letterSpacing: 0.5 }}>Information</h4>
                <div style={{ background: 'var(--well)', border: '1px solid var(--line)', borderRadius: 10, padding: 12, fontSize: 13 }}>
                  <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: 8 }}>
                    <span style={{ color: 'var(--muted)' }}>Company:</span>
                    <span style={{ color: 'var(--text)' }}>{selectedUserDetail.company || '-'}</span>
                  </div>
                  <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: 8 }}>
                    <span style={{ color: 'var(--muted)' }}>Country:</span>
                    <span style={{ color: 'var(--text)' }}>{selectedUserDetail.country || '-'}</span>
                  </div>
                  <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                    <span style={{ color: 'var(--muted)' }}>Joined:</span>
                    <span style={{ color: 'var(--text)' }}>{new Date(selectedUserDetail.created_at).toLocaleDateString()}</span>
                  </div>
                </div>
              </div>

              <div style={{ marginBottom: 22 }}>
                <h4 style={{ margin: '0 0 10px', fontSize: 11.5, textTransform: 'uppercase', color: 'var(--faint)', letterSpacing: 0.5 }}>Active Sessions ({userSessions.filter(s => s.is_active).length})</h4>
                {userSessions.length > 0 ? userSessions.filter(s => s.is_active).map(session => (
                  <div key={session.id} style={{ background: 'var(--well)', border: '1px solid var(--line)', borderRadius: 10, padding: 12, fontSize: 12, marginBottom: 8, borderLeft: '3px solid var(--brand)' }}>
                    <div style={{ fontWeight: 650, marginBottom: 4, color: 'var(--text)' }}>{session.device || 'Unknown Device'} - {session.browser}</div>
                    <div style={{ color: 'var(--muted)' }}>IP: {session.ip_address}</div>
                  </div>
                )) : <div style={{ fontSize: 13, color: 'var(--muted)' }}>No active sessions</div>}
              </div>

              <div>
                <h4 style={{ margin: '0 0 10px', fontSize: 11.5, textTransform: 'uppercase', color: 'var(--faint)', letterSpacing: 0.5 }}>Recent Logins</h4>
                {userHistory.length > 0 ? userHistory.slice(0, 5).map(hist => (
                  <div key={hist.id} style={{ display: 'flex', alignItems: 'center', gap: 12, padding: '8px 0', borderBottom: '1px solid var(--line)', fontSize: 12 }}>
                    <div style={{ width: 8, height: 8, borderRadius: '50%', background: hist.status === 'success' ? 'var(--good)' : 'var(--bad)' }} />
                    <div style={{ flex: 1 }}>
                      <div style={{ color: 'var(--text)' }}>{hist.ip_address} ({hist.os})</div>
                      <div style={{ color: 'var(--faint)', fontSize: 11 }}>{new Date(hist.timestamp).toLocaleString()}</div>
                    </div>
                  </div>
                )) : <div style={{ fontSize: 13, color: 'var(--muted)' }}>No login history</div>}
              </div>
            </div>
          </div>
        )}
      </div>

      {/* Create Modal Overlay */}
      {showCreateModal && (
        <div className="modal-backdrop" style={{ position: 'fixed', inset: 0, background: 'var(--scrim)', backdropFilter: 'blur(6px)', display: 'flex', alignItems: 'center', justifyContent: 'center', zIndex: 100, padding: 16 }}>
          <div className="sylva-card modal-enter" style={{ background: 'var(--float)', border: '1px solid var(--line)', padding: 28, width: '100%', maxWidth: 420 }}>
            <h2 style={{ margin: '0 0 20px', fontSize: 20, fontWeight: 700, color: 'var(--text)' }}>Create New User</h2>
            <form onSubmit={handleCreateUser}>
              <div style={{ display: 'flex', gap: 12, marginBottom: 14 }}>
                <div style={{ flex: 1 }}>
                  <label style={{ display: 'block', fontSize: 12, color: 'var(--muted)', marginBottom: 6 }}>First Name</label>
                  <input required value={newUser.first_name} onChange={e => setNewUser({...newUser, first_name: e.target.value})} className="sylva-input" style={{ width: '100%' }} />
                </div>
                <div style={{ flex: 1 }}>
                  <label style={{ display: 'block', fontSize: 12, color: 'var(--muted)', marginBottom: 6 }}>Last Name</label>
                  <input required value={newUser.last_name} onChange={e => setNewUser({...newUser, last_name: e.target.value})} className="sylva-input" style={{ width: '100%' }} />
                </div>
              </div>
              <div style={{ marginBottom: 14 }}>
                <label style={{ display: 'block', fontSize: 12, color: 'var(--muted)', marginBottom: 6 }}>Email</label>
                <input required type="email" value={newUser.email} onChange={e => setNewUser({...newUser, email: e.target.value})} className="sylva-input" style={{ width: '100%' }} />
              </div>
              <div style={{ marginBottom: 14 }}>
                <label style={{ display: 'block', fontSize: 12, color: 'var(--muted)', marginBottom: 6 }}>Company (Optional)</label>
                <input value={newUser.company} onChange={e => setNewUser({...newUser, company: e.target.value})} className="sylva-input" style={{ width: '100%' }} />
              </div>
              <div style={{ marginBottom: 22 }}>
                <label style={{ display: 'block', fontSize: 12, color: 'var(--muted)', marginBottom: 6 }}>Role</label>
                <select value={newUser.role_name} onChange={e => setNewUser({...newUser, role_name: e.target.value})} className="sylva-input" style={{ width: '100%' }}>
                  <option value="user">User</option>
                  <option value="admin">Admin</option>
                  <option value="superadmin">Superadmin</option>
                  <option value="readonly">Read-Only</option>
                </select>
              </div>
              <div style={{ display: 'flex', gap: 10, justifyContent: 'flex-end' }}>
                <button type="button" onClick={() => setShowCreateModal(false)} className="sylva-btn sylva-btn--glass">Cancel</button>
                <button type="submit" className="sylva-btn sylva-btn--primary">Create User</button>
              </div>
            </form>
          </div>
        </div>
      )}
      
      <TeamRevealReportCard />

      <style>{`
        .hover-row:hover { background: var(--hover-bg); }
      `}</style>
    </div>
  );
}

