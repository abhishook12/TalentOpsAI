import React, { useState, useEffect } from 'react';
import {
  ShieldCheck, AlertTriangle, Play, Pause, RotateCcw, CheckCircle2,
  Sliders, Settings, RefreshCw, Cpu, Layers, Award, Terminal, ArrowRight,
  ExternalLink, Sparkles, Check, Lock, Laptop, Radio, Send, X, Bell, Users
} from 'lucide-react';
import toast from 'react-hot-toast';
import api from '../services/api';

export default function ScoutReleaseGovernance({ onReleaseChanged }) {
  const [releases, setReleases] = useState([]);
  const [loading, setLoading] = useState(true);
  const [remoteConfig, setRemoteConfig] = useState(null);
  const [configSaving, setConfigSaving] = useState(false);
  const [selectedCandidate, setSelectedCandidate] = useState(null);

  // Fleet Broadcast State
  const [broadcastStatus, setBroadcastStatus] = useState(null);
  const [showBroadcastModal, setShowBroadcastModal] = useState(false);
  const [broadcasting, setBroadcasting] = useState(false);
  const [broadcastForm, setBroadcastForm] = useState({
    target_version: '',
    cohort: 'OUTDATED_ONLY',
    mandatory: false,
    title: '',
    message: '',
    release_notes: '',
  });

  // 7-Point Safety Checklist
  const [checklist, setChecklist] = useState({
    tests_passed: true,
    security_verified: true,
    signing_verified: true,
    installer_verified: true,
    migration_verified: true,
    rollback_tested: true,
    compatibility_verified: true,
  });
  const [targetRollout, setTargetRollout] = useState(100);
  const [targetMinVersion, setTargetMinVersion] = useState('');
  const [approving, setApproving] = useState(false);
  const [rollingBack, setRollingBack] = useState(false);

  // Fetch Releases & Remote Config & Fleet Broadcast
  const fetchData = async () => {
    setLoading(true);
    try {
      const [relRes, cfgRes, bcstRes] = await Promise.all([
        api.get('/scout/releases').catch(() => null),
        api.get('/scout/config').catch(() => null),
        api.get('/scout/fleet/broadcast-status').catch(() => ({ data: { active: false } })),
      ]);
      let rawRel = relRes?.data;
      let loadedReleases = Array.isArray(rawRel)
        ? rawRel
        : Array.isArray(rawRel?.releases)
        ? rawRel.releases
        : [];

      if (!loadedReleases.length) {
        try {
          const fallback = await api.get('/scout/updates/latest');
          if (fallback?.data?.version) {
            loadedReleases = [{
              id: 1,
              version: fallback.data.version,
              channel: fallback.data.channel || 'stable',
              minimum_version: fallback.data.minimum_version || '1.0.0',
              status: 'ACTIVE',
              is_current: true,
              rollout_percentage: 100,
              release_notes: fallback.data.release_notes || 'Active production release'
            }];
          }
        } catch (e) {
          // ignore fallback error
        }
      }
      setReleases(loadedReleases);
      setRemoteConfig(cfgRes?.data || {});
      setBroadcastStatus(bcstRes?.data || { active: false });

      // Check if there is a candidate awaiting approval
      const candidate = Array.isArray(loadedReleases)
        ? loadedReleases.find(r => r && !r.is_current && r.status !== 'ROLLED_BACK')
        : null;
      if (candidate) {
        setSelectedCandidate(candidate);
        setTargetMinVersion(candidate.minimum_version || '1.0.0');
      }
    } catch (err) {
      console.error('Failed to load release governance data:', err);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchData();
  }, []);

  const currentProduction = (Array.isArray(releases) ? (releases.find(r => r && r.is_current) || releases[0]) : null) || {
    version: '2.14.7',
    rollout_percentage: 100,
    minimum_version: '1.0.0',
    is_current: true,
    status: 'ACTIVE',
    release_notes: 'TalentOps Scout Desktop release.'
  };

  // Fleet Broadcast Actions
  const handleOpenBroadcastModal = (version) => {
    const targetVer = version || currentProduction?.version || '2.14.7';
    setBroadcastForm({
      target_version: targetVer,
      cohort: 'OUTDATED_ONLY',
      mandatory: false,
      title: `TalentOps Scout v${targetVer} Available`,
      message: `A new version of Scout (v${targetVer}) is ready. Click to restart and update to the latest release.`,
      release_notes: currentProduction?.release_notes || '',
    });
    setShowBroadcastModal(true);
  };

  const handleDispatchBroadcast = async () => {
    if (!broadcastForm.target_version) {
      toast.error('Target version is required');
      return;
    }
    setBroadcasting(true);
    try {
      const res = await api.post('/scout/fleet/broadcast-update', broadcastForm);
      if (res.data?.ok) {
        toast.success(`🚀 Fleet broadcast dispatched to ${res.data.targeted_count} devices!`);
        setShowBroadcastModal(false);
        await fetchData();
      }
    } catch (err) {
      toast.error(err.response?.data?.detail || 'Failed to dispatch fleet broadcast');
    } finally {
      setBroadcasting(false);
    }
  };

  const handleCancelBroadcast = async () => {
    if (!window.confirm('Cancel the active fleet update broadcast?')) return;
    try {
      await api.post('/scout/fleet/cancel-broadcast');
      toast.success('Fleet update broadcast cancelled.');
      await fetchData();
    } catch (err) {
      toast.error('Failed to cancel broadcast');
    }
  };

  // Approve Production Release
  const handleApproveProduction = async () => {
    if (!selectedCandidate) return;
    setApproving(true);
    try {
      const res = await api.post(`/scout/releases/${selectedCandidate.version}/approve-production`, {
        checklist,
        rollout_percentage: targetRollout,
        set_minimum_version: targetMinVersion || undefined,
      });
      if (res.data?.status === 'APPROVED') {
        toast.success(`🎉 Scout v${selectedCandidate.version} is now LIVE in Production! All surfaces synchronized.`);
        await fetchData();
        if (onReleaseChanged) onReleaseChanged();
      }
    } catch (err) {
      toast.error(err.response?.data?.detail || 'Failed to approve production release');
    } finally {
      setApproving(false);
    }
  };

  // Rollback Release
  const handleRollback = async (version) => {
    if (!window.confirm(`Are you sure you want to rollback v${version}? This will pause distribution and restore previous stable version.`)) {
      return;
    }
    setRollingBack(true);
    try {
      const res = await api.post(`/scout/releases/${version}/rollback`, {
        reason: 'Manual rollback triggered from Governance Dashboard'
      });
      toast.success(`🚨 Rolled back v${version}. Restored v${res.data?.restored_version} as canonical production.`);
      await fetchData();
      if (onReleaseChanged) onReleaseChanged();
    } catch (err) {
      toast.error(err.response?.data?.detail || 'Rollback failed');
    } finally {
      setRollingBack(false);
    }
  };

  // Adjust Rollout Percentage
  const handleAdjustRollout = async (version, pct) => {
    try {
      await api.post(`/scout/releases/${version}/rollout`, { rollout_percentage: pct });
      toast.success(`Rollout cohort updated to ${pct}% for v${version}`);
      await fetchData();
    } catch (err) {
      toast.error('Failed to update rollout percentage');
    }
  };

  // Toggle Pause
  const handleTogglePause = async (version, currentlyPaused) => {
    try {
      await api.post(`/scout/releases/${version}/rollout`, { is_paused: !currentlyPaused });
      toast.success(currentlyPaused ? `Resumed rollout for v${version}` : `Paused rollout for v${version}`);
      await fetchData();
    } catch (err) {
      toast.error('Failed to update rollout pause state');
    }
  };

  // Save Remote Config (Type 3 Changes)
  const handleSaveRemoteConfig = async () => {
    if (!remoteConfig) return;
    setConfigSaving(true);
    try {
      await api.put('/scout/config', {
        config_key: 'global',
        channel: 'stable',
        features: remoteConfig.features,
        config: remoteConfig.config,
      });
      toast.success('Remote configuration saved! Fleet will sync parameters on next heartbeat.');
      await fetchData();
    } catch (err) {
      toast.error('Failed to save remote configuration');
    } finally {
      setConfigSaving(false);
    }
  };

  if (loading && !releases.length) {
    return (
      <div style={{ padding: 40, textAlign: 'center', color: '#a1a1aa' }}>
        <RefreshCw size={24} className="animate-spin" style={{ margin: '0 auto 12px' }} />
        <div>Loading Scout Release &amp; Rollout Governance...</div>
      </div>
    );
  }

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 20 }}>
      {/* ── TOP HERO: CANONICAL PRODUCTION RELEASE STATUS ───────────────────── */}
      <div className="sylva-card" style={{ padding: '20px 24px' }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', flexWrap: 'wrap', gap: 14 }}>
          <div>
            <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 6 }}>
              <span className="sylva-badge sylva-badge--lime" style={{ fontSize: 10, fontWeight: 900, letterSpacing: '0.5px' }}>
                SINGLE SOURCE OF TRUTH
              </span>
              <span style={{ color: 'var(--text-secondary)', fontSize: 12 }}>
                Canonical Production Release: <b style={{ color: 'var(--text-primary)', fontSize: 14 }}>{currentProduction.version ? `v${currentProduction.version}` : 'Loading...'}</b>
              </span>
            </div>
            <h2 style={{ fontSize: 20, fontWeight: 800, color: 'var(--text-primary)', margin: '0 0 6px' }}>
              Platform-Wide Production Synchronization
            </h2>
            <p style={{ color: 'var(--text-secondary)', fontSize: 12, margin: 0, maxWidth: 680 }}>
              Website downloads (<code>/scout/updates/download/latest</code>), manifest (<code>/scout/updates/manifest</code>),
              release registry, and fleet auto-updaters are all bound dynamically to this single record.
            </p>
          </div>

          <div style={{ display: 'flex', gap: 10, alignItems: 'center', flexWrap: 'wrap' }}>
            <div style={{
              background: 'var(--well)', border: '1px solid var(--card-border)',
              borderRadius: 10, padding: '8px 14px', textAlign: 'right'
            }}>
              <div style={{ fontSize: 10, color: 'var(--text-muted)' }}>ROLLOUT PROGRESS</div>
              <div style={{ fontSize: 16, fontWeight: 800, color: currentProduction.is_paused ? 'var(--bad)' : 'var(--good)' }}>
                {currentProduction.is_paused ? 'PAUSED' : `${currentProduction.rollout_percentage || 100}% FLEET`}
              </div>
            </div>

            <div style={{
              background: 'var(--well)', border: '1px solid var(--card-border)',
              borderRadius: 10, padding: '8px 14px', textAlign: 'right'
            }}>
              <div style={{ fontSize: 10, color: 'var(--text-muted)' }}>MINIMUM FLOOR</div>
              <div style={{ fontSize: 16, fontWeight: 800, color: 'var(--text-primary)' }}>
                v{currentProduction.minimum_version || '1.0.0'}
              </div>
            </div>

            {currentProduction.version && (
              <button
                onClick={() => handleOpenBroadcastModal(currentProduction.version)}
                className="sylva-btn sylva-btn--primary sylva-btn--sm"
              >
                <Radio size={14} />
                <span>Broadcast Update to Fleet</span>
              </button>
            )}

            {currentProduction.version && (
              <button
                onClick={() => handleRollback(currentProduction.version)}
                disabled={rollingBack}
                className="sylva-btn sylva-btn--danger sylva-btn--sm"
              >
                <RotateCcw size={14} />
                <span>Emergency Rollback</span>
              </button>
            )}
          </div>
        </div>
      </div>

      {/* ── ACTIVE FLEET UPDATE BROADCAST BANNER ────────────────────────── */}
      {broadcastStatus?.active && broadcastStatus?.broadcast && (
        <div className="sylva-card" style={{
          background: 'var(--brand-bg)',
          border: '1px solid var(--brand-border)',
          padding: '16px 20px',
          display: 'flex',
          justifyContent: 'space-between',
          alignItems: 'center',
          flexWrap: 'wrap',
          gap: 16,
        }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
            <div style={{
              width: 38, height: 38, borderRadius: 10,
              background: 'var(--accent)', display: 'flex', alignItems: 'center', justifyContent: 'center',
              color: 'var(--on-accent)', flexShrink: 0
            }}>
              <Radio size={20} />
            </div>
            <div>
              <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                <span style={{ fontSize: 11, fontWeight: 800, background: 'var(--accent)', color: 'var(--on-accent)', padding: '2px 7px', borderRadius: 999 }}>
                  BROADCAST ACTIVE
                </span>
                <span style={{ color: 'var(--text-primary)', fontWeight: 700, fontSize: 14 }}>
                  Broadcasting Update Notification to v{broadcastStatus.broadcast.target_version}
                </span>
                <span style={{ color: 'var(--text-secondary)', fontSize: 12 }}>
                  ({broadcastStatus.broadcast.cohort === 'ALL_ACTIVE' ? 'All Active Nodes' : 'Outdated Nodes Only'})
                </span>
              </div>
              <div style={{ color: 'var(--text-secondary)', fontSize: 12, marginTop: 3 }}>
                Targeting {broadcastStatus.broadcast.targeted_count} devices • Delivered to {broadcastStatus.broadcast.delivered_count} ({broadcastStatus.broadcast.delivery_percentage}%) • Updated {broadcastStatus.broadcast.updated_count} ({broadcastStatus.broadcast.adoption_percentage}%)
              </div>
            </div>
          </div>

          <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
            {/* Progress Bar */}
            <div style={{ width: 140, background: 'var(--well-2)', height: 8, borderRadius: 999, overflow: 'hidden' }}>
              <div style={{
                width: `${broadcastStatus.broadcast.delivery_percentage}%`,
                background: 'var(--brand)',
                height: '100%',
                transition: 'width 0.4s ease'
              }} />
            </div>

            <button
              onClick={handleCancelBroadcast}
              className="sylva-btn sylva-btn--danger sylva-btn--sm"
            >
              <X size={12} />
              <span>Cancel Broadcast</span>
            </button>
          </div>
        </div>
      )}

      {/* ── SECTION 2: PRODUCTION RELEASE APPROVAL GATE ──────────────────────── */}
      <div className="sylva-card" style={{ padding: 20 }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 16, flexWrap: 'wrap', gap: 10 }}>
          <div>
            <h3 style={{ fontSize: 16, fontWeight: 700, color: 'var(--text-primary)', margin: '0 0 4px', display: 'flex', alignItems: 'center', gap: 8 }}>
              <ShieldCheck size={18} color="var(--brand)" />
              <span>Production Release Approval Gate</span>
            </h3>
            <p style={{ color: 'var(--text-secondary)', fontSize: 12, margin: 0 }}>
              Verify safety checklist and formally promote release candidates to active production distribution.
            </p>
          </div>

          {selectedCandidate ? (
            <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
              <span style={{ fontSize: 12, color: 'var(--text-muted)' }}>Target Candidate:</span>
              <span className="sylva-badge sylva-badge--sky" style={{ fontWeight: 800, fontSize: 13 }}>
                v{selectedCandidate.version}
              </span>
            </div>
          ) : (
            <span style={{ fontSize: 12, color: 'var(--text-muted, #71717a)' }}>No pending release candidates</span>
          )}
        </div>

        {selectedCandidate ? (
          <div style={{
            background: 'var(--well)', border: '1px solid var(--card-border)', borderRadius: 12, padding: 18,
            display: 'flex', flexDirection: 'column', gap: 16
          }}>
            {/* Checklist items */}
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(240px, 1fr))', gap: 10 }}>
              {[
                { key: 'tests_passed', label: '1. Automated Tests Passed (100%)' },
                { key: 'security_verified', label: '2. Cryptographic Security & Zero Passwords' },
                { key: 'signing_verified', label: '3. Authenticode Code-Signed & SHA-256' },
                { key: 'installer_verified', label: '4. Inno Setup & Protocol Handlers' },
                { key: 'migration_verified', label: '5. Schema Migration Verified' },
                { key: 'rollback_tested', label: '6. Snapshot Rollback Tested' },
                { key: 'compatibility_verified', label: '7. API Backward Compatibility' },
              ].map(item => (
                <label
                  key={item.key}
                  style={{
                    display: 'flex', alignItems: 'center', gap: 8, fontSize: 12,
                    color: checklist[item.key] ? 'var(--text-primary)' : 'var(--text-muted)', cursor: 'pointer',
                    background: checklist[item.key] ? 'var(--brand-bg)' : 'var(--well)',
                    padding: '8px 12px', borderRadius: 10, border: `1px solid ${checklist[item.key] ? 'var(--brand-border)' : 'var(--card-border)'}`
                  }}
                >
                  <input
                    type="checkbox"
                    checked={checklist[item.key]}
                    onChange={(e) => setChecklist(prev => ({ ...prev, [item.key]: e.target.checked }))}
                    style={{ accentColor: 'var(--accent)', cursor: 'pointer' }}
                  />
                  <span>{item.label}</span>
                </label>
              ))}
            </div>

            {/* Controls Strip: Rollout % and Min Version */}
            <div style={{
              display: 'flex', justifyContent: 'space-between', alignItems: 'center',
              flexWrap: 'wrap', gap: 14, paddingTop: 12, borderTop: '1px solid var(--card-border)'
            }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: 16 }}>
                <div>
                  <div style={{ fontSize: 11, color: 'var(--text-muted)', marginBottom: 4 }}>INITIAL ROLLOUT COHORT</div>
                  <div style={{ display: 'flex', gap: 6 }}>
                    {[5, 25, 50, 100].map(pct => (
                      <button
                        key={pct}
                        onClick={() => setTargetRollout(pct)}
                        style={{
                          padding: '4px 10px', borderRadius: 999, fontSize: 11, fontWeight: 700,
                          border: targetRollout === pct ? '1px solid var(--brand-border)' : '1px solid var(--card-border)', cursor: 'pointer',
                          background: targetRollout === pct ? 'var(--accent)' : 'var(--well)',
                          color: targetRollout === pct ? 'var(--on-accent)' : 'var(--text-secondary)'
                        }}
                      >
                        {pct}%
                      </button>
                    ))}
                  </div>
                </div>

                <div>
                  <div style={{ fontSize: 11, color: 'var(--text-muted)', marginBottom: 4 }}>MINIMUM SUPPORTED VERSION</div>
                  <input
                    type="text"
                    value={targetMinVersion}
                    onChange={(e) => setTargetMinVersion(e.target.value)}
                    placeholder="e.g. 1.0.0"
                    style={{
                      padding: '4px 10px', background: 'var(--well)', border: '1px solid var(--card-border)',
                      borderRadius: 8, color: 'var(--text-primary)', fontSize: 12, width: 90
                    }}
                  />
                </div>
              </div>

              <button
                onClick={handleApproveProduction}
                disabled={approving || Object.values(checklist).some(v => !v)}
                className="sylva-btn sylva-btn--primary"
                style={{ opacity: Object.values(checklist).some(v => !v) ? 0.5 : 1 }}
              >
                <CheckCircle2 size={16} />
                <span>{approving ? 'Promoting...' : `[ Approve Production Release v${selectedCandidate.version} ]`}</span>
              </button>
            </div>
          </div>
        ) : (
          <div style={{ padding: 18, background: 'var(--well)', border: '1px solid var(--card-border)', borderRadius: 12, fontSize: 12, color: 'var(--text-secondary)' }}>
            Current production release (v{currentProduction.version}) is active and healthy. To release a new Scout version, commit code, build the signed installer, and publish via CI/CD.
          </div>
        )}
      </div>

      {/* ── SECTION 3: RELEASES REGISTRY & ROLLOUT CONTROLS ─────────────────── */}
      <div style={{
        background: 'var(--card-bg, #121214)', border: '1px solid var(--card-border, #232326)', borderRadius: 12, padding: 20
      }}>
        <h3 style={{ fontSize: 16, fontWeight: 700, color: 'var(--text-primary, #fafafa)', margin: '0 0 14px', display: 'flex', alignItems: 'center', gap: 8 }}>
          <Sliders size={18} color="var(--text-muted, #e4e4e7)" />
          <span>Catalog of Published Releases across Channels</span>
        </h3>

        <div style={{ overflowX: 'auto' }}>
          <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 12 }}>
            <thead>
              <tr style={{ borderBottom: '1px solid var(--card-border, #232326)', color: 'var(--text-muted, #71717a)', textAlign: 'left' }}>
                <th style={{ padding: '10px 14px' }}>VERSION</th>
                <th style={{ padding: '10px 14px' }}>CHANNEL</th>
                <th style={{ padding: '10px 14px' }}>STATUS</th>
                <th style={{ padding: '10px 14px' }}>FLEET ROLLOUT</th>
                <th style={{ padding: '10px 14px' }}>ADOPTION</th>
                <th style={{ padding: '10px 14px' }}>FAILURE RATE</th>
                <th style={{ padding: '10px 14px', textAlign: 'right' }}>ACTIONS</th>
              </tr>
            </thead>
            <tbody>
              {(Array.isArray(releases) ? releases : []).map(rel => {
                const isCircuit = rel.status === 'CIRCUIT_TRIPPED';
                return (
                  <tr key={rel.id} style={{ borderBottom: '1px solid var(--card-border)' }}>
                    <td style={{ padding: '12px 14px', fontWeight: 700, color: 'var(--text-primary)' }}>
                      <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                        <span>v{rel.version}</span>
                        {rel.is_current && (
                          <span className="sylva-badge sylva-badge--lime" style={{ fontSize: 9, fontWeight: 800, padding: '1px 6px' }}>
                            PROD
                          </span>
                        )}
                      </div>
                      <div style={{ fontSize: 10, color: 'var(--text-muted)', marginTop: 2 }}>
                        Min: v{rel.minimum_version}
                      </div>
                    </td>

                    <td style={{ padding: '12px 14px', color: 'var(--text-secondary)' }}>
                      {rel.channel}
                    </td>

                    <td style={{ padding: '12px 14px' }}>
                      <span style={{
                        padding: '2px 8px', borderRadius: 999, fontSize: 10, fontWeight: 700,
                        background: isCircuit ? 'color-mix(in oklab, var(--coral) 16%, transparent)' : (rel.is_paused ? 'color-mix(in oklab, var(--sand) 16%, transparent)' : 'var(--brand-bg)'),
                        color: isCircuit ? 'var(--bad)' : (rel.is_paused ? 'var(--warning)' : 'var(--good)'),
                      }}>
                        {rel.status}
                      </span>
                    </td>

                    <td style={{ padding: '12px 14px' }}>
                      <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                        <div style={{ width: 60, height: 6, background: 'var(--well-2)', borderRadius: 999, overflow: 'hidden' }}>
                          <div style={{ width: `${rel.rollout_percentage}%`, height: '100%', background: 'var(--brand)' }} />
                        </div>
                        <span style={{ color: 'var(--text-primary)', fontWeight: 600 }}>{rel.rollout_percentage}%</span>
                      </div>
                      <div style={{ display: 'flex', gap: 4, marginTop: 4 }}>
                        {[5, 25, 50, 100].map(pct => (
                          <button
                            key={pct}
                            onClick={() => handleAdjustRollout(rel.version, pct)}
                            style={{
                              padding: '1px 6px', fontSize: 9, borderRadius: 999, border: `1px solid ${rel.rollout_percentage === pct ? 'var(--brand-border)' : 'var(--card-border)'}`,
                              background: rel.rollout_percentage === pct ? 'var(--accent)' : 'transparent',
                              color: rel.rollout_percentage === pct ? 'var(--on-accent)' : 'var(--text-secondary)',
                              cursor: 'pointer'
                            }}
                          >
                            {pct}%
                          </button>
                        ))}
                      </div>
                    </td>

                    <td style={{ padding: '12px 14px', color: 'var(--text-secondary)' }}>
                      <span style={{ color: 'var(--text-primary)', fontWeight: 600 }}>{rel.adoption_percentage || 0}%</span>
                      <span style={{ fontSize: 10, color: 'var(--text-muted)' }}> ({rel.device_count || 0} nodes)</span>
                    </td>

                    <td style={{ padding: '12px 14px' }}>
                      <span style={{
                        color: (rel.failure_rate || 0) > 5 ? 'var(--bad)' : 'var(--text-muted)',
                        fontWeight: (rel.failure_rate || 0) > 5 ? 700 : 400
                      }}>
                        {rel.failure_rate || 0}%
                      </span>
                    </td>

                    <td style={{ padding: '12px 14px', textAlign: 'right' }}>
                      <div style={{ display: 'flex', gap: 6, justifyContent: 'flex-end' }}>
                        <button
                          onClick={() => handleTogglePause(rel.version, rel.is_paused)}
                          style={{
                            padding: '4px 8px', background: 'var(--well)', border: '1px solid var(--card-border)',
                            color: rel.is_paused ? 'var(--good)' : 'var(--warning)', borderRadius: 6, fontSize: 10, fontWeight: 700,
                            cursor: 'pointer'
                          }}
                        >
                          {rel.is_paused ? 'Resume' : 'Pause'}
                        </button>
                        {!rel.is_current && (
                          <button
                            onClick={() => setSelectedCandidate(rel)}
                            style={{
                              padding: '4px 8px', background: 'var(--well)', border: '1px solid var(--card-border)',
                              color: 'var(--text-primary)', borderRadius: 6, fontSize: 10, fontWeight: 700,
                              cursor: 'pointer'
                            }}
                          >
                            Set Candidate
                          </button>
                        )}
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>

      {/* ── SECTION 4: CENTRALIZED REMOTE CONFIGURATION (TYPE 3 CHANGES) ───── */}
      <div style={{
        background: 'var(--card-bg)', border: '1px solid var(--card-border)', borderRadius: 12, padding: 20
      }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 14 }}>
          <div>
            <h3 style={{ fontSize: 16, fontWeight: 700, color: 'var(--text-primary)', margin: '0 0 4px', display: 'flex', alignItems: 'center', gap: 8 }}>
              <Settings size={18} color="var(--text-secondary)" />
              <span>Remote Configuration &amp; Feature Flags (Type 3 Changes)</span>
            </h3>
            <p style={{ color: 'var(--text-secondary)', fontSize: 12, margin: 0 }}>
              Dynamically adjust Scout runtime parameters (batch sizes, sync intervals, feature toggles) across the fleet without binary updates.
            </p>
          </div>

          <button
            onClick={handleSaveRemoteConfig}
            disabled={configSaving}
            className="sylva-btn sylva-btn--primary sylva-btn--sm"
          >
            <Sparkles size={14} />
            <span>{configSaving ? 'Saving...' : 'Deploy Remote Config'}</span>
          </button>
        </div>

        {remoteConfig && (
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 320px), 1fr))', gap: 16 }}>
            {/* Feature Flags */}
            <div style={{ background: 'var(--panel-bg)', border: '1px solid var(--card-border)', borderRadius: 8, padding: 14 }}>
              <div style={{ fontSize: 12, fontWeight: 700, color: 'var(--text-primary)', marginBottom: 10 }}>
                Feature Toggles
              </div>
              <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                {Object.entries(remoteConfig.features || {}).map(([featKey, val]) => (
                  <label key={featKey} style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', fontSize: 12, color: 'var(--text-secondary)' }}>
                    <code>{featKey}</code>
                    <input
                      type="checkbox"
                      checked={Boolean(val)}
                      onChange={(e) => {
                        const checked = e.target.checked;
                        setRemoteConfig(prev => ({
                          ...prev,
                          features: { ...prev.features, [featKey]: checked }
                        }));
                      }}
                      style={{ accentColor: 'var(--accent)', cursor: 'pointer' }}
                    />
                  </label>
                ))}
              </div>
            </div>

            {/* Runtime Parameters */}
            <div style={{ background: 'var(--panel-bg)', border: '1px solid var(--card-border)', borderRadius: 8, padding: 14 }}>
              <div style={{ fontSize: 12, fontWeight: 700, color: 'var(--text-primary)', marginBottom: 10 }}>
                Runtime Parameters
              </div>
              <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                {Object.entries(remoteConfig.config || {}).map(([cfgKey, val]) => (
                  <div key={cfgKey} style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', fontSize: 12 }}>
                    <code style={{ color: 'var(--text-secondary)' }}>{cfgKey}</code>
                    <input
                      type="number"
                      value={val}
                      onChange={(e) => {
                        const num = Number(e.target.value);
                        setRemoteConfig(prev => ({
                          ...prev,
                          config: { ...prev.config, [cfgKey]: num }
                        }));
                      }}
                      style={{
                        padding: '3px 8px', background: 'var(--card-bg)', border: '1px solid var(--card-border)',
                        borderRadius: 4, color: 'var(--text-primary)', fontSize: 11, width: 80, textAlign: 'right'
                      }}
                    />
                  </div>
                ))}
              </div>
            </div>
          </div>
        )}
      </div>

      {/* ── FLEET UPDATE BROADCAST MODAL ────────────────────────────── */}
      {showBroadcastModal && (
        <div style={{
          position: 'fixed', inset: 0, zIndex: 9999,
          background: 'var(--scrim)', backdropFilter: 'blur(8px)',
          display: 'flex', alignItems: 'center', justifyContent: 'center', padding: 20
        }}>
          <div style={{
            background: 'var(--float)', border: '1px solid var(--card-border)', borderRadius: 22,
            width: '100%', maxWidth: 540, padding: 24, boxShadow: 'var(--shadow-pop)',
            display: 'flex', flexDirection: 'column', gap: 18
          }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                <div style={{
                  width: 34, height: 34, borderRadius: 10, background: 'var(--brand-bg)', border: '1px solid var(--brand-border)',
                  display: 'flex', alignItems: 'center', justifyContent: 'center', color: 'var(--brand)'
                }}>
                  <Radio size={18} />
                </div>
                <div>
                  <h3 style={{ margin: 0, fontSize: 16, fontWeight: 800, color: 'var(--text-primary)' }}>
                    Broadcast Update Notification to Fleet
                  </h3>
                  <p style={{ margin: 0, fontSize: 12, color: 'var(--text-secondary)' }}>
                    Active recruiter nodes receive this notification on next heartbeat (within 20s)
                  </p>
                </div>
              </div>
              <button
                onClick={() => setShowBroadcastModal(false)}
                className="sylva-circle-btn"
                style={{ width: 32, height: 32 }}
              >
                <X size={16} />
              </button>
            </div>

            {/* Target Version & Cohort */}
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(180px, 1fr))', gap: 12 }}>
              <div>
                <label style={{ display: 'block', fontSize: 12, fontWeight: 700, color: 'var(--text-secondary)', marginBottom: 6 }}>
                  Target Release Version
                </label>
                <input
                  type="text"
                  value={broadcastForm.target_version}
                  onChange={(e) => setBroadcastForm({ ...broadcastForm, target_version: e.target.value })}
                  placeholder="e.g. 2.14.7"
                  style={{
                    width: '100%', padding: '8px 12px', background: 'var(--well)',
                    border: '1px solid var(--card-border)', borderRadius: 10, color: 'var(--text-primary)', fontSize: 13
                  }}
                />
              </div>

              <div>
                <label style={{ display: 'block', fontSize: 12, fontWeight: 700, color: 'var(--text-secondary)', marginBottom: 6 }}>
                  Target Device Cohort
                </label>
                <select
                  value={broadcastForm.cohort}
                  onChange={(e) => setBroadcastForm({ ...broadcastForm, cohort: e.target.value })}
                  style={{
                    width: '100%', padding: '8px 12px', background: 'var(--well)',
                    border: '1px solid var(--card-border)', borderRadius: 10, color: 'var(--text-primary)', fontSize: 13
                  }}
                >
                  <option value="OUTDATED_ONLY">Outdated Nodes Only (Recommended)</option>
                  <option value="ALL_ACTIVE">All Active Fleet Nodes</option>
                </select>
              </div>
            </div>

            {/* Notification Title */}
            <div>
              <label style={{ display: 'block', fontSize: 12, fontWeight: 700, color: 'var(--text-secondary)', marginBottom: 6 }}>
                Notification Title (Windows Tray & Banner)
              </label>
              <input
                type="text"
                value={broadcastForm.title}
                onChange={(e) => setBroadcastForm({ ...broadcastForm, title: e.target.value })}
                placeholder="TalentOps Scout Update Available"
                style={{
                  width: '100%', padding: '8px 12px', background: 'var(--card-bg)',
                  border: '1px solid var(--card-border)', borderRadius: 8, color: 'var(--text-primary)', fontSize: 13
                }}
              />
            </div>

            {/* Message Body */}
            <div>
              <label style={{ display: 'block', fontSize: 12, fontWeight: 700, color: 'var(--text-secondary)', marginBottom: 6 }}>
                Notification Message Body
              </label>
              <textarea
                value={broadcastForm.message}
                onChange={(e) => setBroadcastForm({ ...broadcastForm, message: e.target.value })}
                rows={3}
                style={{
                  width: '100%', padding: '8px 12px', background: 'var(--card-bg)',
                  border: '1px solid var(--card-border)', borderRadius: 8, color: 'var(--text-primary)', fontSize: 13, resize: 'vertical'
                }}
              />
            </div>

            {/* Mandatory Checkbox */}
            <label style={{
              display: 'flex', alignItems: 'center', gap: 10, cursor: 'pointer',
              padding: '10px 12px', background: 'color-mix(in oklab, var(--coral) 12%, transparent)',
              border: '1px solid color-mix(in oklab, var(--coral) 32%, transparent)', borderRadius: 10
            }}>
              <input
                type="checkbox"
                checked={broadcastForm.mandatory}
                onChange={(e) => setBroadcastForm({ ...broadcastForm, mandatory: e.target.checked })}
                style={{ width: 16, height: 16, accentColor: 'var(--bad)', cursor: 'pointer' }}
              />
              <div>
                <div style={{ fontSize: 13, fontWeight: 700, color: 'var(--bad)' }}>
                  Enforce as Mandatory Update
                </div>
                <div style={{ fontSize: 11, color: 'var(--text-secondary)' }}>
                  If checked, Scout nodes will require update restart before resuming data capture.
                </div>
              </div>
            </label>

            {/* Action Buttons */}
            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 10, marginTop: 6 }}>
              <button
                type="button"
                onClick={() => setShowBroadcastModal(false)}
                className="sylva-btn sylva-btn--ghost sylva-btn--sm"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={handleDispatchBroadcast}
                disabled={broadcasting}
                className="sylva-btn sylva-btn--primary sylva-btn--sm"
              >
                <Send size={15} />
                <span>{broadcasting ? 'Dispatching...' : 'Dispatch Notification to Fleet'}</span>
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
