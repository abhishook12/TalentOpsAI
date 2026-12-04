import React, { useEffect, useState } from 'react';
import { useAuth } from '../../context/AuthContext';
import { useNavigate, useSearch, Link } from '@tanstack/react-router';
import { AlertCircle, CheckCircle2, Loader2 } from 'lucide-react';
import AuthFrame from './AuthFrame';

export default function VerifyEmail() {
  const [status, setStatus] = useState('verifying');
  const [message, setMessage] = useState('');

  const { verifyEmail } = useAuth();
  const navigate = useNavigate();
  const search = useSearch({ strict: false });
  const token = search.token || '';

  useEffect(() => {
    const doVerify = async () => {
      if (!token) {
        setStatus('error');
        setMessage('Invalid or missing verification token.');
        return;
      }
      try {
        await verifyEmail(token);
        setStatus('success');
        setMessage('Your email has been successfully verified!');
        setTimeout(() => navigate({ to: '/login' }), 3000);
      } catch (err) {
        setStatus('error');
        setMessage(err?.response?.data?.detail || 'Verification failed. The link may be expired or invalid.');
      }
    };
    doVerify();
  }, [token, verifyEmail, navigate]);

  return (
    <AuthFrame isAuthenticating={false}>
      <div style={{ textAlign: 'center', padding: '12px 0' }}>
        {status === 'verifying' && (
          <>
            <Loader2 size={44} className="animate-spin" style={{ color: 'var(--brand)', margin: '0 auto 18px' }} />
            <h1 style={{ fontFamily: 'var(--font-display)', fontSize: 24, fontWeight: 700, color: 'var(--text)', margin: '0 0 8px' }}>
              Verifying Email
            </h1>
            <p style={{ color: 'var(--muted)', margin: 0, fontSize: 13.5 }}>
              Please wait while we verify your email address...
            </p>
          </>
        )}

        {status === 'success' && (
          <>
            <CheckCircle2 size={44} style={{ color: 'var(--good)', margin: '0 auto 18px' }} />
            <h1 style={{ fontFamily: 'var(--font-display)', fontSize: 24, fontWeight: 700, color: 'var(--text)', margin: '0 0 8px' }}>
              Email Verified
            </h1>
            <p style={{ color: 'var(--muted)', margin: '0 0 22px', fontSize: 13.5 }}>{message}</p>
            <Link to="/login" className="sylva-btn sylva-btn--primary" style={{ textDecoration: 'none' }}>
              Go to Login
            </Link>
          </>
        )}

        {status === 'error' && (
          <>
            <AlertCircle size={44} style={{ color: 'var(--bad)', margin: '0 auto 18px' }} />
            <h1 style={{ fontFamily: 'var(--font-display)', fontSize: 24, fontWeight: 700, color: 'var(--text)', margin: '0 0 8px' }}>
              Verification Failed
            </h1>
            <p style={{ color: 'var(--muted)', margin: '0 0 22px', fontSize: 13.5 }}>{message}</p>
            <Link to="/login" className="sylva-btn sylva-btn--glass" style={{ textDecoration: 'none' }}>
              Return to Login
            </Link>
          </>
        )}
      </div>
    </AuthFrame>
  );
}
