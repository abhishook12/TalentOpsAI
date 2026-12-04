import React, { useState } from 'react';
import { useAuth } from '../../context/AuthContext';
import { Link } from '@tanstack/react-router';
import { AlertCircle, Check, Loader2, Mail } from 'lucide-react';
import AuthFrame from './AuthFrame';

export default function ForgotPassword() {
  const [email, setEmail] = useState('');
  const [status, setStatus] = useState('');
  const [error, setError] = useState('');
  const [isSubmitting, setIsSubmitting] = useState(false);

  const { forgotPassword } = useAuth();

  const handleSubmit = async (e) => {
    e.preventDefault();
    setError('');
    setStatus('');
    setIsSubmitting(true);

    try {
      await forgotPassword(email);
      setStatus('Password reset link sent! Check your email.');
    } catch (err) {
      setError(err?.response?.data?.detail || 'Failed to send reset link.');
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <AuthFrame isAuthenticating={false}>
      <div style={{ marginBottom: 20 }}>
        <h1 style={{ fontFamily: 'var(--font-display)', fontSize: 25, fontWeight: 700, color: 'var(--text)', margin: '0 0 6px' }}>
          Reset Password
        </h1>
        <p style={{ fontSize: 13.5, color: 'var(--muted)', margin: 0 }}>
          Enter your email to receive a password reset link
        </p>
      </div>

      {error && (
        <div
          role="alert"
          style={{
            background: 'color-mix(in oklab, var(--coral) 16%, transparent)',
            border: '1px solid color-mix(in oklab, var(--coral) 35%, transparent)',
            color: 'var(--bad)',
            padding: '10px 14px',
            borderRadius: 14,
            marginBottom: 14,
            fontSize: 13,
            display: 'flex',
            alignItems: 'center',
            gap: 8,
          }}
        >
          <AlertCircle size={15} />
          <span>{error}</span>
        </div>
      )}

      {status && (
        <div
          role="status"
          style={{
            background: 'var(--brand-bg)',
            border: '1px solid var(--brand-border)',
            color: 'var(--good)',
            padding: '10px 14px',
            borderRadius: 14,
            marginBottom: 14,
            fontSize: 13,
            display: 'flex',
            alignItems: 'center',
            gap: 8,
          }}
        >
          <Check size={15} />
          <span>{status}</span>
        </div>
      )}

      <form onSubmit={handleSubmit} style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
        <div className="sylva-field">
          <label className="sylva-field__label" htmlFor="email-input">
            Email address
          </label>
          <div style={{ position: 'relative', display: 'flex', alignItems: 'center' }}>
            <Mail size={15} style={{ position: 'absolute', left: 14, color: 'var(--faint)', pointerEvents: 'none' }} />
            <input
              id="email-input"
              type="email"
              required
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="name@company.com"
              style={{ width: '100%', paddingLeft: 40 }}
            />
          </div>
        </div>

        <button
          type="submit"
          disabled={isSubmitting || !email}
          className="sylva-btn sylva-btn--primary"
          style={{ width: '100%', height: 44 }}
        >
          {isSubmitting ? (
            <>
              <Loader2 size={16} className="animate-spin" />
              <span>Sending link...</span>
            </>
          ) : (
            <span>Send Reset Link</span>
          )}
        </button>
      </form>

      <div style={{ marginTop: 22, textAlign: 'center', fontSize: 13, color: 'var(--muted)' }}>
        Remember your password?{' '}
        <Link to="/login" style={{ color: 'var(--brand)', fontWeight: 650 }}>
          Sign in
        </Link>
      </div>
    </AuthFrame>
  );
}
