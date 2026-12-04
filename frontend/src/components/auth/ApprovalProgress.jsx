import React, { useEffect, useState } from 'react';
import { CheckCircle2, Loader2, XCircle, ShieldAlert } from 'lucide-react';
import { API } from '../../services/api';

export default function ApprovalProgress({ deviceId, onApproved }) {
  const [status, setStatus] = useState('pending'); // 'pending', 'approved', 'rejected', 'error'
  const [errorMessage, setErrorMessage] = useState('');

  useEffect(() => {
    if (!deviceId) return;

    // Connect to SSE stream
    const eventSource = new EventSource(`${API}/auth/status-stream/${deviceId}`);

    eventSource.onmessage = (event) => {
      try {
        const data = JSON.parse(event.data);
        if (data.status === 'approved') {
          setStatus('approved');
          eventSource.close();
          // Trigger the onApproved callback instantly for immediate navigation
          onApproved();
        } else if (data.status === 'rejected') {
          setStatus('rejected');
          eventSource.close();
        } else if (data.status === 'error') {
          setStatus('error');
          setErrorMessage(data.message || 'An error occurred');
          eventSource.close();
        }
      } catch (err) {
        console.error('Failed to parse SSE message:', err);
      }
    };

    eventSource.onerror = (err) => {
      console.error('SSE Error:', err);
      // We don't necessarily close it here, EventSource auto-reconnects.
      // But if it's a fatal error, we might want to show a fallback UI.
    };

    return () => {
      eventSource.close();
    };
  }, [deviceId, onApproved]);

  return (
    <div className="sylva-card" style={{
      background: 'var(--float)',
      border: '1px solid var(--line)',
      padding: '32px 24px',
      display: 'flex',
      flexDirection: 'column',
      gap: 24,
      width: '100%',
      maxWidth: 400,
      margin: '0 auto'
    }}>
      <div style={{ textAlign: 'center' }}>
        <h2 style={{ fontSize: 20, fontWeight: 750, marginBottom: 8, color: 'var(--text)' }}>Authenticating</h2>
        <p style={{ color: 'var(--muted)', fontSize: 14, lineHeight: 1.5 }}>
          Your identity has been verified. We are now synchronizing your secure session.
        </p>
      </div>

      <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
        
        {/* Step 1: Identity */}
        <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
          <CheckCircle2 size={20} style={{ color: 'var(--good)' }} />
          <span style={{ fontSize: 14, fontWeight: 550, color: 'var(--text)' }}>Google account verified</span>
        </div>

        <div style={{ width: 2, height: 16, background: 'var(--line)', marginLeft: 9, marginTop: -8, marginBottom: -8 }} />

        {/* Step 2: Synchronization */}
        <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
          <CheckCircle2 size={20} style={{ color: 'var(--good)' }} />
          <span style={{ fontSize: 14, fontWeight: 550, color: 'var(--text)' }}>Identity synchronized</span>
        </div>

        <div style={{ width: 2, height: 16, background: 'var(--line)', marginLeft: 9, marginTop: -8, marginBottom: -8 }} />

        {/* Step 3: Admin Approval */}
        <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
          {status === 'pending' ? (
            <Loader2 size={20} style={{ color: 'var(--brand)' }} className="animate-spin" />
          ) : status === 'approved' ? (
            <CheckCircle2 size={20} style={{ color: 'var(--good)' }} />
          ) : (
            <XCircle size={20} style={{ color: 'var(--bad)' }} />
          )}
          <span style={{ 
            fontSize: 14, 
            fontWeight: 550, 
            color: status === 'pending' ? 'var(--muted)' : status === 'rejected' ? 'var(--bad)' : 'var(--text)'
          }}>
            {status === 'pending' ? 'Waiting for administrator approval...' : status === 'approved' ? 'Device approved' : 'Access denied by administrator'}
          </span>
        </div>

        {status === 'approved' && (
          <>
            <div style={{ width: 2, height: 16, background: 'var(--line)', marginLeft: 9, marginTop: -8, marginBottom: -8 }} />
            <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
              <Loader2 size={20} style={{ color: 'var(--good)' }} className="animate-spin" />
              <span style={{ fontSize: 14, fontWeight: 550, color: 'var(--text)' }}>Loading your workspace...</span>
            </div>
          </>
        )}

      </div>

      {status === 'rejected' && (
        <div style={{ 
          marginTop: 12,
          padding: 12, 
          background: 'color-mix(in srgb, var(--bad) 10%, transparent)', 
          border: '1px solid color-mix(in srgb, var(--bad) 26%, transparent)', 
          borderRadius: 10,
          display: 'flex',
          alignItems: 'flex-start',
          gap: 10,
          color: 'var(--bad)',
          fontSize: 13,
          lineHeight: 1.5
        }}>
          <ShieldAlert size={16} style={{ marginTop: 2, flexShrink: 0 }} />
          Your account or device has been rejected by an administrator. Please contact IT support for further assistance.
        </div>
      )}

      {status === 'error' && (
        <div style={{ color: 'var(--bad)', fontSize: 13, textAlign: 'center' }}>
          {errorMessage}
        </div>
      )}
    </div>
  );
}
