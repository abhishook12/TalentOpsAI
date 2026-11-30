import React, { useEffect, useState, useCallback } from "react";
import { Building2, Cpu, Fingerprint, Flag, History, Mail, MapPin, Monitor, Network, Phone, RefreshCw, Settings, TrendingUp, UserPlus } from "lucide-react";
import api from "../services/api";
import { useSessionState } from '../hooks/useSessionState';
import { motion, AnimatePresence } from "framer-motion";
import { SylvaPageHeader } from "../components/sylva";

export default function ActivityLog() {
  const [activeTab, setActiveTab] = useSessionState('al_activeTab', "database"); // 'database' or 'visitors'
  
  // Database Activity State
  const [activity, setActivity] = useState([]);
  const [dailyStats, setDailyStats] = useState({added: 0, improved: 0, removed: 0});
  const [dbLoading, setDbLoading] = useState(true);
  const [dbFilter, setDbFilter] = useSessionState('al_dbFilter', "all");

  // Visitor Logs State
  const [visitors, setVisitors] = useState([]);
  const [visLoading, setVisLoading] = useState(true);

  const fetchDatabaseActivity = useCallback(async () => {
    try {
      const { data } = await api.get("/analytics/global-activity?limit=200", {
        withCredentials: true,
      });
      setActivity(data.activity || []);
      if(data.daily_stats) setDailyStats(data.daily_stats);
    } catch (error) {
      console.error("Failed to fetch DB activity", error);
    } finally {
      setDbLoading(false);
    }
  }, []);

  const fetchVisitorLogs = useCallback(async () => {
    try {
      const { data } = await api.get("/analytics/visitor-logs?limit=200", {
        withCredentials: true,
      });
      setVisitors(data.logs || []);
    } catch (error) {
      console.error("Failed to fetch visitor logs", error);
    } finally {
      setVisLoading(false);
    }
  }, []);

  const fetchAll = useCallback(() => {
    if (activeTab === 'database') fetchDatabaseActivity();
    else fetchVisitorLogs();
  }, [activeTab, fetchDatabaseActivity, fetchVisitorLogs]);

  useEffect(() => {
    fetchAll();
    const interval = setInterval(() => {
      if (typeof document !== 'undefined' && document.hidden) return;
      fetchAll();
    }, 25000);
    return () => clearInterval(interval);
  }, [fetchAll]);

  const filteredActivity = activity.filter((item) => {
    if (dbFilter === "all") return true;
    return item.category === dbFilter;
  });

  const formatTime = (isoString) => {
    if (!isoString) return "";
    const date = new Date(isoString);
    return date.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
  };

  const dbCategoryOptions = [
    { key: "all", label: "All Activity" },
    { key: "added", label: "New Additions" },
    { key: "improved", label: "Improved" },
    { key: "needs_improvement", label: "Needs Improvement" },
  ];

  const getDbBadgeLabel = (category) => {
    switch (category) {
      case "added": return "ADDED";
      case "improved": return "IMPROVED";
      case "needs_improvement": return "UPDATED";
      case "removed": return "REMOVED";
      default: return "UPDATED";
    }
  };

  const getDbBadgeClasses = (category) =>
    category === "added" ? "sylva-badge sylva-badge--lime" : "sylva-badge";

  return (
    <div style={{ maxWidth: 960, margin: '0 auto', width: '100%', display: 'flex', flexDirection: 'column', gap: 20 }}>
      <SylvaPageHeader
        eyebrow={activeTab === 'database' ? 'Global Activity Log' : 'Live Traffic Monitor'}
        title={activeTab === 'database' ? 'Database Activity' : 'Visitor Logs'}
        highlight={activeTab === 'database' ? 'Activity' : 'Logs'}
        subtitle={activeTab === 'database' ? 'Real-time database mutations and enrichments.' : 'Real-time human traffic and session tracking.'}
        actions={
          <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
            <div style={{ display: 'flex', gap: 4, background: 'var(--well)', padding: 4, borderRadius: 999, border: '1px solid var(--line)' }}>
              <button
                type="button"
                onClick={() => setActiveTab('database')}
                className={`sylva-btn sylva-btn--sm ${activeTab === 'database' ? 'sylva-btn--primary' : 'sylva-btn--ghost'}`}
              >
                Database Activity
              </button>
              <button
                type="button"
                onClick={() => setActiveTab('visitors')}
                className={`sylva-btn sylva-btn--sm ${activeTab === 'visitors' ? 'sylva-btn--primary' : 'sylva-btn--ghost'}`}
              >
                Visitor Traffic
              </button>
            </div>
            <button type="button" onClick={fetchAll} className="sylva-circle-btn" title="Refresh activity">
              <RefreshCw size={15} />
            </button>
            <span className="sylva-badge sylva-badge--lime" style={{ fontFamily: 'var(--mono)', fontSize: 10 }}>
              <span className="sylva-dot" style={{ background: 'var(--brand)' }} />
              LIVE FEED
            </span>
          </div>
        }
      />

      <div>

        {activeTab === 'database' && (
          <>
            <div style={{ marginBottom: 24 }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: 10, marginBottom: 12 }}>
                <h3 style={{ margin: 0, fontSize: 12.5, fontWeight: 700, color: 'var(--text)', textTransform: 'uppercase', letterSpacing: '0.06em' }}>Today&apos;s Progress</h3>
                <div style={{ height: 1, flex: 1, background: 'var(--line)' }} />
              </div>
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(150px, 1fr))', gap: 12 }}>
                <div className="sylva-card" style={{ padding: 16 }}>
                  <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: 8 }}>
                    <span style={{ fontSize: 10, fontFamily: 'var(--mono)', textTransform: 'uppercase', color: 'var(--faint)' }}>New Additions</span>
                    <UserPlus size={15} style={{ color: 'var(--brand)' }} />
                  </div>
                  <div style={{ fontSize: 24, fontWeight: 750, color: 'var(--brand)' }}>{dailyStats.added}</div>
                </div>
                <div className="sylva-card" style={{ padding: 16 }}>
                  <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: 8 }}>
                    <span style={{ fontSize: 10, fontFamily: 'var(--mono)', textTransform: 'uppercase', color: 'var(--faint)' }}>Improved</span>
                    <TrendingUp size={15} style={{ color: 'var(--brand)' }} />
                  </div>
                  <div style={{ fontSize: 24, fontWeight: 750, color: 'var(--text)' }}>{dailyStats.improved}</div>
                </div>
                <div className="sylva-card" style={{ padding: 16 }}>
                  <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: 8 }}>
                    <span style={{ fontSize: 10, fontFamily: 'var(--mono)', textTransform: 'uppercase', color: 'var(--faint)' }}>Removed</span>
                    <Flag size={15} style={{ color: 'var(--faint)' }} />
                  </div>
                  <div style={{ fontSize: 24, fontWeight: 750, color: 'var(--muted)' }}>{dailyStats.removed}</div>
                </div>
                <div className="sylva-card" style={{ padding: 16 }}>
                  <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: 8 }}>
                    <span style={{ fontSize: 10, fontFamily: 'var(--mono)', textTransform: 'uppercase', color: 'var(--faint)' }}>Recent Activity</span>
                    <History size={15} style={{ color: 'var(--faint)' }} />
                  </div>
                  <div style={{ fontSize: 24, fontWeight: 750, color: 'var(--muted)' }}>{activity.length}</div>
                </div>
              </div>
            </div>

            <div style={{ marginBottom: 18, display: 'flex', gap: 8, overflowX: 'auto', paddingBottom: 6 }}>
              {dbCategoryOptions.map((cat) => {
                const isActive = dbFilter === cat.key;
                return (
                  <button
                    key={cat.key}
                    type="button"
                    onClick={() => setDbFilter(cat.key)}
                    className={`sylva-btn sylva-btn--sm ${isActive ? 'sylva-btn--primary' : 'sylva-btn--glass'}`}
                    style={{ whiteSpace: 'nowrap' }}
                  >
                    {cat.label}
                  </button>
                );
              })}
            </div>

            <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
              <AnimatePresence>
                {filteredActivity.map((item, index) => {
                  const label = getDbBadgeLabel(item.category);
                  const badgeClasses = getDbBadgeClasses(item.category);

                  return (
                    <motion.div
                      key={item.id || `${item.name}-${index}`}
                      initial={{ opacity: 0, scale: 0.98 }}
                      animate={{ opacity: 1, scale: 1 }}
                      exit={{ opacity: 0, scale: 0.98 }}
                      className="sylva-card"
                      style={{ padding: 16, display: 'flex', flexDirection: 'column', gap: 8 }}
                    >
                      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                        <span className={badgeClasses} style={{ fontFamily: 'var(--mono)', fontSize: 10 }}>
                          {label}
                        </span>
                        <span style={{ fontSize: 11, fontFamily: 'var(--mono)', color: 'var(--faint)' }}>
                          {formatTime(item.timestamp)}
                        </span>
                      </div>
                      <div>
                        <h3 style={{ margin: 0, fontSize: 15.5, fontWeight: 700, color: 'var(--text)' }}>{item.name || "Unnamed entry"}</h3>
                        <p style={{ margin: '2px 0 0', fontSize: 11.5, textTransform: 'uppercase', letterSpacing: '0.04em', color: 'var(--brand)', fontWeight: 600 }}>
                          {item.title || "No Designation"}
                        </p>
                      </div>
                      <div style={{ marginTop: 4, display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(190px, 1fr))', gap: '6px 14px', fontSize: 11.5, fontFamily: 'var(--mono)' }}>
                        <div style={{ display: 'flex', alignItems: 'center', gap: 6, overflow: 'hidden' }}>
                          <Building2 size={13} style={{ color: 'var(--faint)', flexShrink: 0 }} />
                          <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', color: 'var(--text)' }}>{item.company || "Unknown Company"}</span>
                        </div>
                        <div style={{ display: 'flex', alignItems: 'center', gap: 6, overflow: 'hidden' }}>
                          <MapPin size={13} style={{ color: 'var(--faint)', flexShrink: 0 }} />
                          <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', color: 'var(--text)' }}>{item.location || "Unknown Location"}</span>
                        </div>
                        <div style={{ display: 'flex', alignItems: 'center', gap: 6, overflow: 'hidden' }}>
                          <Mail size={13} style={{ color: 'var(--brand)', flexShrink: 0 }} />
                          <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', color: 'var(--text)' }}>{item.email || "No Email"}</span>
                        </div>
                        <div style={{ display: 'flex', alignItems: 'center', gap: 6, overflow: 'hidden' }}>
                          <Phone size={13} style={{ color: 'var(--faint)', flexShrink: 0 }} />
                          <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', color: 'var(--muted)' }}>{item.phone || "No Phone"}</span>
                        </div>
                      </div>
                    </motion.div>
                  );
                })}

                {filteredActivity.length === 0 && (
                  <div className="sylva-card" style={{ borderStyle: 'dashed', padding: 32, textAlign: 'center', fontFamily: 'var(--mono)', fontSize: 13, color: 'var(--muted)' }}>
                    {dbLoading ? "Loading live data streams..." : "No activity found for this filter."}
                  </div>
                )}
              </AnimatePresence>
            </div>
          </>
        )}

        {activeTab === 'visitors' && (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
            <AnimatePresence>
              {visitors.map((v, index) => (
                <motion.div
                  key={v.id || index}
                  initial={{ opacity: 0, scale: 0.98 }}
                  animate={{ opacity: 1, scale: 1 }}
                  exit={{ opacity: 0, scale: 0.98 }}
                  className="sylva-card"
                  style={{ padding: 16, display: 'flex', flexDirection: 'column', gap: 8 }}
                >
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                    <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                      <span style={{ width: 8, height: 8, borderRadius: '50%', background: v.session_id ? 'var(--brand)' : 'var(--line-2)' }} />
                      <span style={{ fontSize: 11, fontFamily: 'var(--mono)', color: 'var(--faint)', letterSpacing: '0.06em', textTransform: 'uppercase' }}>
                        SESSION {v.session_id ? v.session_id.slice(0,8) : 'ANON'}
                      </span>
                    </div>
                    <span style={{ fontSize: 11, fontFamily: 'var(--mono)', color: 'var(--faint)' }}>
                      {formatTime(v.timestamp)}
                    </span>
                  </div>

                  <div>
                    <h3 style={{ margin: 0, fontSize: 15, fontWeight: 700, color: 'var(--text)', display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                      {v.page}
                      <span className="sylva-badge" style={{ fontFamily: 'var(--mono)', fontSize: 10.5 }}>
                        {v.path}
                      </span>
                    </h3>
                  </div>

                  <div style={{ marginTop: 4, display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(190px, 1fr))', gap: '6px 14px', fontSize: 11.5, fontFamily: 'var(--mono)' }}>
                    <div style={{ display: 'flex', alignItems: 'center', gap: 6, overflow: 'hidden' }}>
                      <Monitor size={13} style={{ color: 'var(--brand)', flexShrink: 0 }} />
                      <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', color: 'var(--text)' }}>{v.os} · {v.browser}</span>
                    </div>
                    <div style={{ display: 'flex', alignItems: 'center', gap: 6, overflow: 'hidden' }}>
                      <Network size={13} style={{ color: 'var(--faint)', flexShrink: 0 }} />
                      <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', color: 'var(--text)' }}>{v.ip_address}</span>
                    </div>
                    <div style={{ display: 'flex', alignItems: 'center', gap: 6, overflow: 'hidden', gridColumn: '1 / -1' }} title={v.raw_ua}>
                      <Fingerprint size={13} style={{ color: 'var(--faint)', flexShrink: 0 }} />
                      <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', color: 'var(--muted)' }}>{v.raw_ua || 'Unknown Device'}</span>
                    </div>
                  </div>
                </motion.div>
              ))}

              {visitors.length === 0 && (
                <div className="sylva-card" style={{ borderStyle: 'dashed', padding: 32, textAlign: 'center', fontFamily: 'var(--mono)', fontSize: 13, color: 'var(--muted)' }}>
                  {visLoading ? "Scanning for active visitors..." : "No visitor data found."}
                </div>
              )}
            </AnimatePresence>
          </div>
        )}

        <div style={{ marginTop: 48, marginBottom: 24, display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 10, textAlign: 'center' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 8, color: 'var(--faint)' }}>
            <Settings size={14} />
            <p style={{ margin: 0, fontSize: 10.5, fontFamily: 'var(--mono)', textTransform: 'uppercase', letterSpacing: '0.12em' }}>
              TALENTOPS ACTIVITY FEED
            </p>
          </div>
          <p style={{ margin: 0, fontSize: 10.5, fontFamily: 'var(--mono)', color: 'var(--faint)' }}>
            LIVE DATABASE & TELEMETRY STREAM
          </p>
        </div>
      </div>
    </div>
  );
}
