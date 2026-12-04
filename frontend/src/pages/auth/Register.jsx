import React, { useState } from 'react';
import { useAuth } from '../../context/AuthContext';
import { useNavigate, Link } from '@tanstack/react-router';
import { GoogleLogin } from '@react-oauth/google';
import { AlertCircle, Check, Circle, Eye, EyeOff, Loader2 } from 'lucide-react';
import AuthFrame from './AuthFrame';
import { SylvaDialog } from '../../components/sylva';

export default function Register() {
  const [firstName, setFirstName] = useState('');
  const [lastName, setLastName] = useState('');
  const [email, setEmail] = useState('');
  const [company, setCompany] = useState('');
  const [country, setCountry] = useState('US');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [agreeTerms, setAgreeTerms] = useState(false);
  const [error, setError] = useState('');
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [showTermsModal, setShowTermsModal] = useState(false);
  const [showPrivacyModal, setShowPrivacyModal] = useState(false);

  const { register, googleLogin } = useAuth();
  const navigate = useNavigate();

  const getPasswordStrength = () => {
    let score = 0;
    if (password.length >= 8) score++;
    if (/[A-Z]/.test(password)) score++;
    if (/[0-9]/.test(password)) score++;
    if (/[^A-Za-z0-9]/.test(password)) score++;
    return score;
  };

  const strength = getPasswordStrength();
  const strengthLabels = ['Weak', 'Weak', 'Fair', 'Good', 'Strong'];
  const strengthColors = ['var(--bad)', 'var(--bad)', 'var(--warning)', 'var(--sky)', 'var(--good)'];

  const handleSubmit = async (e) => {
    e.preventDefault();
    setError('');
    setIsSubmitting(true);

    if (strength < 4) {
      setError('Please meet all password requirements.');
      setIsSubmitting(false);
      return;
    }
    if (password !== confirmPassword) {
      setError('Passwords do not match.');
      setIsSubmitting(false);
      return;
    }
    if (!agreeTerms) {
      setError('You must agree to the Terms of Service and Privacy Policy.');
      setIsSubmitting(false);
      return;
    }

    try {
      await register({
        first_name: firstName,
        last_name: lastName,
        email,
        company,
        password,
      });
      navigate({ to: '/login' });
    } catch (err) {
      setError(err?.response?.data?.detail || 'Failed to register account');
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleGoogleSuccess = async (credentialResponse) => {
    setError('');
    setIsSubmitting(true);
    try {
      await googleLogin(credentialResponse.credential);
      navigate({ to: '/' });
    } catch (err) {
      setError(err?.response?.data?.detail || 'Google Login failed');
    } finally {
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
    <AuthFrame isAuthenticating={isSubmitting}>
      <div style={{ marginBottom: 18 }}>
        <div className="sylva-eyebrow" style={{ padding: '0 0 4px' }}>
          Create account
        </div>
        <h1 style={{ fontFamily: 'var(--font-display)', fontSize: 24, fontWeight: 700, color: 'var(--text)', margin: '0 0 4px' }}>
          Sign Up for TalentOps
        </h1>
        <p style={{ fontSize: 13.5, color: 'var(--muted)', margin: 0 }}>
          Enter your details to request workspace access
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

      <div style={{ marginBottom: 14, display: 'flex', justifyContent: 'center', width: '100%', maxWidth: '100%', overflow: 'hidden' }}>
        <GoogleLogin
          onSuccess={handleGoogleSuccess}
          onError={() => setError('Google Sign-In was unsuccessful. Try again later.')}
          useOneTap
          theme="outline"
          size="large"
          shape="rectangular"
          width="290"
        />
      </div>

      <div style={{ display: 'flex', alignItems: 'center', gap: 12, margin: '10px 0 14px', color: 'var(--faint)', fontSize: 12.5 }}>
        <span style={{ flex: 1, height: 1, background: 'var(--line)' }} />
        <span>or register with email</span>
        <span style={{ flex: 1, height: 1, background: 'var(--line)' }} />
      </div>

      <form onSubmit={handleSubmit} style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
        <div className="auth-two-col">
          <div className="sylva-field">
            <label className="sylva-field__label">First name</label>
            <input type="text" required value={firstName} onChange={(e) => setFirstName(e.target.value)} placeholder="First name" />
          </div>
          <div className="sylva-field">
            <label className="sylva-field__label">Last name</label>
            <input type="text" required value={lastName} onChange={(e) => setLastName(e.target.value)} placeholder="Last name" />
          </div>
        </div>

        <div className="sylva-field">
          <label className="sylva-field__label">Work Email</label>
          <input type="email" required value={email} onChange={(e) => setEmail(e.target.value)} placeholder="name@company.com" />
        </div>

        <div className="auth-two-col">
          <div className="sylva-field">
            <label className="sylva-field__label">Company</label>
            <input type="text" value={company} onChange={(e) => setCompany(e.target.value)} placeholder="Acme Corp" />
          </div>
          <div className="sylva-field">
            <label className="sylva-field__label">Country</label>
            <select value={country} onChange={(e) => setCountry(e.target.value)}>
              <option value="US">United States</option>
              <option value="CA">Canada</option>
              <option value="UK">United Kingdom</option>
              <option value="AU">Australia</option>
              <option value="OTHER">Other</option>
            </select>
          </div>
        </div>

        <div className="sylva-field">
          <label className="sylva-field__label">Password</label>
          <div style={{ position: 'relative', display: 'flex', alignItems: 'center' }}>
            <input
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

          {password.length > 0 && (
            <div style={{ fontSize: 12.5, color: 'var(--muted)', marginTop: 2 }}>
              Strength: <strong style={{ color: strengthColors[strength] }}>{strengthLabels[strength]}</strong>
            </div>
          )}

          <div style={{ display: 'grid', gap: 4, marginTop: 4, fontSize: 12 }}>
            {rules.map((r) => (
              <div key={r.label} style={{ display: 'flex', alignItems: 'center', gap: 6, color: r.ok ? 'var(--good)' : 'var(--faint)' }}>
                {r.ok ? <Check size={13} /> : <Circle size={11} />}
                <span>{r.label}</span>
              </div>
            ))}
          </div>
        </div>

        <div className="sylva-field">
          <label className="sylva-field__label">Confirm Password</label>
          <input
            type={showPassword ? 'text' : 'password'}
            required
            value={confirmPassword}
            onChange={(e) => setConfirmPassword(e.target.value)}
            placeholder="Confirm your password"
          />
        </div>

        <label style={{ display: 'flex', alignItems: 'flex-start', gap: 8, fontSize: 12.5, color: 'var(--muted)', cursor: 'pointer', marginTop: 2 }}>
          <input
            type="checkbox"
            checked={agreeTerms}
            onChange={(e) => setAgreeTerms(e.target.checked)}
            style={{ width: 16, height: 16, minHeight: 16, marginTop: 2, accentColor: 'var(--accent)' }}
          />
          <span>
            I agree to the{' '}
            <button type="button" onClick={() => setShowTermsModal(true)} style={{ color: 'var(--brand)', textDecoration: 'underline', background: 'transparent', cursor: 'pointer' }}>
              Terms of Service
            </button>{' '}
            and{' '}
            <button type="button" onClick={() => setShowPrivacyModal(true)} style={{ color: 'var(--brand)', textDecoration: 'underline', background: 'transparent', cursor: 'pointer' }}>
              Privacy Policy
            </button>
          </span>
        </label>

        <button
          type="submit"
          disabled={isSubmitting || !agreeTerms || strength < 4 || password !== confirmPassword}
          className="sylva-btn sylva-btn--primary"
          style={{ width: '100%', height: 44, marginTop: 4 }}
        >
          {isSubmitting ? (
            <>
              <Loader2 size={16} className="animate-spin" />
              <span>Creating account...</span>
            </>
          ) : (
            <span>Create Account</span>
          )}
        </button>
      </form>

      <div style={{ textAlign: 'center', marginTop: 18, fontSize: 13, color: 'var(--muted)' }}>
        Already have an account?{' '}
        <Link to="/login" style={{ color: 'var(--brand)', fontWeight: 650 }}>
          Sign in
        </Link>
      </div>

      <SylvaDialog
        isOpen={showTermsModal || showPrivacyModal}
        onClose={() => {
          setShowTermsModal(false);
          setShowPrivacyModal(false);
        }}
        title={showTermsModal ? 'Terms of Service' : 'Privacy Policy'}
        maxWidth={420}
      >
        <p style={{ margin: 0, color: 'var(--muted)', fontSize: 14, lineHeight: 1.6 }}>
          {showTermsModal
            ? 'TalentOps Enterprise Workspace Terms of Service apply to authorized organizational users.'
            : 'TalentOps processes recruiter intelligence in accordance with organizational data governance policies.'}
        </p>
      </SylvaDialog>
    </AuthFrame>
  );
}
