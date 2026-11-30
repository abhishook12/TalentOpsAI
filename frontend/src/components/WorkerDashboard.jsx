import React, { useEffect, useState, useRef } from "react";
import api from "../services/api";
import { motion, AnimatePresence } from "framer-motion";
import EnrichmentLiveFeed from "./EnrichmentLiveFeed";

const fetchStatus = async () => {
  const { data } = await api.get("/admin/workers/status");
  return data;
};

const fetchLogs = async (name) => {
  const { data } = await api.get(`/admin/workers/logs/${name}`);
  return data;
};

export default function WorkerDashboard() {
  const [workers, setWorkers] = useState([]);
  const [loading, setLoading] = useState(true);
  const [expandedWorker, setExpandedWorker] = useState(null);
  const [logs, setLogs] = useState([]);
  const logsEndRef = useRef(null);

  const load = async () => {
    try {
      const data = await fetchStatus();
      setWorkers(data);
    } catch (e) {
      console.error("Failed to load workers", e);
    } finally {
      setLoading(false);
    }
  };

  const loadLogs = async (name) => {
    try {
      const data = await fetchLogs(name);
      setLogs(data);
    } catch (e) {
      console.error("Failed to load logs", e);
    }
  };

  useEffect(() => {
    load();
    const interval = setInterval(() => {
      if (typeof document !== 'undefined' && document.hidden) return;
      load();
    }, 15000);
    return () => clearInterval(interval);
  }, []);

  useEffect(() => {
    if (expandedWorker) {
      loadLogs(expandedWorker);
      const interval = setInterval(() => {
        if (typeof document !== 'undefined' && document.hidden) return;
        loadLogs(expandedWorker);
      }, 8000);
      return () => clearInterval(interval);
    }
  }, [expandedWorker]);

  useEffect(() => {
    if (logsEndRef.current) {
      logsEndRef.current.scrollIntoView({ behavior: "smooth" });
    }
  }, [logs]);

  const toggle = async (name, action) => {
    try {
      await api.post(`/admin/workers/${action}?name=${name}`, null);
      load();
    } catch (e) {
      console.error("Failed to toggle worker", e);
    }
  };

  return (
    <div className="sylva-card" style={{ padding: '24px', minHeight: '400px' }}>
      <h2 style={{ fontSize: '20px', fontWeight: 700, color: 'var(--text-primary)', marginBottom: '16px' }}>Worker Dashboard</h2>
      {loading ? (
        <div style={{ color: 'var(--text-muted)' }}>Loading...</div>
      ) : (
        <div className="sylva-table-wrap">
        <table className="sylva-table sylva-table--stack" style={{ width: '100%', textAlign: 'left', borderCollapse: 'collapse' }}>
          <thead style={{ background: 'var(--table-header-bg)' }}>
            <tr>
              <th style={{ padding: '12px 16px', color: 'var(--text-secondary)', borderBottom: '1px solid var(--card-border)' }}>Name</th>
              <th style={{ padding: '12px 16px', color: 'var(--text-secondary)', borderBottom: '1px solid var(--card-border)' }}>PID</th>
              <th style={{ padding: '12px 16px', color: 'var(--text-secondary)', borderBottom: '1px solid var(--card-border)' }}>Status</th>
              <th style={{ padding: '12px 16px', color: 'var(--text-secondary)', borderBottom: '1px solid var(--card-border)' }}>Uptime (s)</th>
              <th style={{ padding: '12px 16px', color: 'var(--text-secondary)', borderBottom: '1px solid var(--card-border)' }}>Control</th>
            </tr>
          </thead>
          <tbody>
            {workers.map(w => (
              <React.Fragment key={w.name}>
                <tr
                  style={{
                    borderBottom: '1px solid var(--card-border)',
                    backgroundColor: w.status === 'running' ? 'var(--brand-bg)' : 'transparent',
                    transition: 'background-color 0.2s'
                  }}
                >
                  <td data-label="Name" style={{ padding: '12px 16px', color: 'var(--text-primary)', fontWeight: 600 }}>{w.name}</td>
                  <td data-label="PID" style={{ padding: '12px 16px', color: 'var(--text-secondary)' }}>{w.pid ?? "—"}</td>
                  <td data-label="Status" style={{ padding: '12px 16px', color: w.status === 'running' ? 'var(--good)' : 'var(--text-muted)', textTransform: 'capitalize', fontWeight: 600 }}>{w.status}</td>
                  <td data-label="Uptime" style={{ padding: '12px 16px', color: 'var(--text-secondary)' }}>{w.uptime_seconds?.toFixed(2) ?? "—"}</td>
                  <td data-label="Control" style={{ padding: '12px 16px', display: 'flex', gap: '8px', flexWrap: 'wrap' }}>
                    {w.status === "running" ? (
                      <button
                        onClick={() => toggle(w.name, "stop")}
                        className="sylva-btn sylva-btn--danger sylva-btn--sm"
                      >
                        Stop
                      </button>
                    ) : (
                      <button
                        onClick={() => toggle(w.name, "start")}
                        className="sylva-btn sylva-btn--primary sylva-btn--sm"
                      >
                        Start
                      </button>
                    )}
                    <button
                      onClick={() => setExpandedWorker(expandedWorker === w.name ? null : w.name)}
                      className="sylva-btn sylva-btn--glass sylva-btn--sm"
                    >
                      {expandedWorker === w.name ? "Hide Logs" : "View Logs"}
                    </button>
                  </td>
                </tr>
                <AnimatePresence>
                  {expandedWorker === w.name && (
                    <motion.tr
                      initial={{ height: 0, opacity: 0 }}
                      animate={{ height: 'auto', opacity: 1 }}
                      exit={{ height: 0, opacity: 0 }}
                    >
                      <td colSpan="5" style={{ padding: 0 }}>
                        <div style={{
                          background: 'var(--well)', padding: '16px', fontFamily: 'var(--mono)', fontSize: '13px',
                          color: 'var(--text-primary)', height: '300px', overflowY: 'auto', margin: '0 16px 16px 16px',
                          borderRadius: '12px', border: '1px solid var(--card-border)'
                        }}>
                          {logs.length === 0 ? (
                            <span style={{ color: 'var(--text-muted)' }}>No logs output yet.</span>
                          ) : (
                            logs.map((log, i) => <div key={i} style={{ marginBottom: '4px', wordBreak: 'break-all' }}>{log}</div>)
                          )}
                          <div ref={logsEndRef} />
                        </div>
                      </td>
                    </motion.tr>
                  )}
                </AnimatePresence>
              </React.Fragment>
            ))}
          </tbody>
        </table>
        </div>
      )}
      
      <div style={{ marginTop: '32px' }}>
        <EnrichmentLiveFeed />
      </div>
    </div>
  );
}
