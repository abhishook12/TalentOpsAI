import React, { useState } from 'react';
import { useAuth } from '../../context/AuthContext';
import { useNavigate, useSearch, Link } from '@tanstack/react-router';
import { AlertCircle, Check, Circle, Eye, EyeOff, Loader2 } from 'lucide-react';
import AuthFrame from './AuthFrame';

export default function ResetPassword() {
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [error, setError] = useState('');
  const [status, setStatus] = useState('');
  const [isSubmitting, setIsSubmitting] = useState(false);

  const { resetPassword } = useAuth();
  const navigate = useNavigate();
  const search = useSearch({ strict: false });
  const token = search.token || '';

  const getPasswordStrength = () => {
    let score = 0;
    if (password.length >= 8) score++;
    if (/[A-Z]/.test(password)) score++;
    if (/[0-9]/.test(password)) score++;
    if (/[^A-Za-z0-9]/.test(password)) score++;
    return score;
  };

  const strength = getPasswordStrength();

  const handleSubmit = async (e) => {
    e.preventDefault();
    setError('');
    setStatus('');

    if (!token) {
      setError('Invalid or missing reset token.');
      return;
    }
    if (strength < 4) {
      setError('Please meet all password requirements.');
      return;
    }
    if (password !== confirmPassword) {
      setError('Passwords do not match.');
      return;
    }

    setIsSubmitting(true);
    try {
      await resetPassword(token, password);
      setStatus('Password reset successful. Redirecting to login...');
      setTimeout(() => navigate({ to: '/login' }), 2000);
    } catch (err) {
      setError(err?.response?.data?.detail || 'Failed to reset password.');
      setIsSubmitting(false);
    }
  };

  const rules = [
    { ok: password.length >= 8, label: 'At least 8 characters' },
    { ok: /[A-Z]/.test(password), label: 'At least 1 uppercase letter' },
    { ok: /[0-9]/.test(password), label: 'At least 1 number' },
    { ok: /[^A-Za-z0-9]/.test(password), label: 'At least 1 special character' },
  ];

  return (
    <AuthFrame isAuthenticating={false}>
      <div style={{ marginBottom: 20 }}>
        <h1 style={{ fontFamily: 'var(--font-display)', fontSize: 25, fontWeight: 700, color: 'var(--text)', margin: '0 0 6px' }}>
          New Password
        </h1>
        <p style={{ fontSize: 13.5, color: 'var(--muted)', margin: 0 }}>
          Create a new secure password for your account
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
          <label className="sylva-field__label" htmlFor="new-password">
            New Password
          </label>
          <div style={{ position: 'relative', display: 'flex', alignItems: 'center' }}>
            <input
              id="new-password"
              type={showPassword ? 'text' : 'password'}
              required
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              placeholder="Create a strong password"
              style={{ width: '100%', paddingRight: 42 }}
            />
            <button
              type="button"
              onClick={() => setShowPassword(!showPassword)}
              aria-label="Toggle password visibility"
              style={{ position: 'absolute', right: 12, background: 'transparent', color: 'var(--faint)', cursor: 'pointer', display: 'grid', placeItems: 'center' }}
            >
              {showPassword ? <EyeOff size={16} /> : <Eye size={16} />}
            </button>
          </div>

          <div style={{ display: 'grid', gap: 4, marginTop: 6, fontSize: 12 }}>
            {rules.map((r) => (
              <div key={r.label} style={{ display: 'flex', alignItems: 'center', gap: 6, color: r.ok ? 'var(--good)' : 'var(--faint)' }}>
                {r.ok ? <Check size={13} /> : <Circle size={11} />}
                <span>{r.label}</span>
              </div>
            ))}
          </div>
        </div>

        <div className="sylva-field">
          <label className="sylva-field__label" htmlFor="confirm-password">
            Confirm Password
          </label>
          <input
            id="confirm-password"
            type={showPassword ? 'text' : 'password'}
            required
            value={confirmPassword}
            onChange={(e) => setConfirmPassword(e.target.value)}
            placeholder="Confirm your password"
          />
        </div>

        <button
          type="submit"
          disabled={isSubmitting || strength < 4 || password !== confirmPassword}
          className="sylva-btn sylva-btn--primary"
          style={{ width: '100%', height: 44 }}
        >
          {isSubmitting ? (
            <>
              <Loader2 size={16} className="animate-spin" />
              <span>Resetting...</span>
            </>
          ) : (
            <span>Reset Password</span>
          )}
        </button>
      </form>

      <div style={{ marginTop: 22, textAlign: 'center', fontSize: 13, color: 'var(--muted)' }}>
        Back to{' '}
        <Link to="/login" style={{ color: 'var(--brand)', fontWeight: 650 }}>
          Sign in
        </Link>
      </div>
    </AuthFrame>
  );
}
