import React, { useState, useEffect, useRef } from 'react';
import { useAuth } from '../../context/AuthContext';
import { Link, useNavigate, useSearch } from '@tanstack/react-router';
import ApprovalProgress from '../../components/auth/ApprovalProgress';
import { useGoogleLogin } from '@react-oauth/google';
import { AlertCircle, Eye, EyeOff, Loader2, Lock, LockOpen, Mail } from 'lucide-react';
import AuthFrame from './AuthFrame';
import api, { setStoredToken, setStoredRefreshToken } from '../../services/api';
import { SylvaDialog } from '../../components/sylva';

const ROUTE_LABELS = {
  '/': 'your workspace',
  '/analytics': 'Analytics',
  '/download-scout': 'Scout downloads',
  '/profile': 'your profile',
  '/admin': 'Admin',
  '/mail-intel': 'Mail Intel',
  '/campaigns': 'Campaigns',
};

function labelForRedirect(path) {
  if (!path || path === '/') return null;
  const clean = path.split('?')[0];
  if (ROUTE_LABELS[clean]) return ROUTE_LABELS[clean];
  const segment = clean.split('/').filter(Boolean)[0];
  if (!segment) return 'your workspace';
  return segment.replace(/[-_]/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase());
}

function friendlyAuthError(err) {
  const statusCode = err?.response?.status;
  let detail = err?.response?.data?.detail || err?.message || '';
  if (Array.isArray(detail)) {
    detail = detail.map((e) => e.msg || e).join(', ');
  } else if (detail && typeof detail === 'object') {
    detail = detail.msg || detail.message || JSON.stringify(detail);
  }
  const text = String(detail || '');
  const lower = text.toLowerCase();

  if (err?.code === 'ECONNABORTED' || lower.includes('timeout')) {
    return 'Cloud server is waking up. Please click Sign In again to connect.';
  }
  if (statusCode === 429 || lower.includes('too many') || lower.includes('rate limit') || lower.includes('locked')) {
    if (/try again in \d+ minutes?/i.test(text)) return text;
    return 'Too many failed sign-in attempts. Please wait about 10 minutes and try again.';
  }
  if (statusCode === 403 && (lower.includes('blocked') || lower.includes('restricted'))) {
    return text || 'This device has been blocked. Contact an administrator for help.';
  }
  if (statusCode === 403 && lower.includes('verify')) {
    return text;
  }
  if (statusCode === 401 || lower.includes('invalid credentials')) {
    return 'Email or password is incorrect. Check your details and try again.';
  }
  if (!err?.response && (lower.includes('network') || lower.includes('failed to fetch'))) {
    return 'Unable to reach the server. Check your connection and try again.';
  }
  return text || 'Authentication failed. Please check your credentials.';
}

export default function Login() {
  const [rememberMe, setRememberMe] = useState(() => {
    const val = localStorage.getItem('talentops_remember_me');
    return val === null ? true : val === 'true';
  });
  const [email, setEmail] = useState(() => localStorage.getItem('talentops_remembered_email') || '');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [error, setError] = useState('');
  const [emailTouched, setEmailTouched] = useState(false);
  const [showTermsModal, setShowTermsModal] = useState(false);
  const [showPrivacyModal, setShowPrivacyModal] = useState(false);

  const [isAuthenticating, setIsAuthenticating] = useState(false);
  const [authElapsed, setAuthElapsed] = useState(0);
  const [pendingDeviceId, setPendingDeviceId] = useState(null);
  const warmupFiredRef = useRef(false);

  const { login, googleLogin, checkAuthStatus } = useAuth();
  const navigate = useNavigate();
  const search = useSearch({ from: '/login' });
  const redirect = decodeURIComponent(search.redirect || '/');
  const redirectLabel = labelForRedirect(redirect);

  useEffect(() => {
    let timer;
    if (isAuthenticating) {
      setAuthElapsed(0);
      timer = setInterval(() => setAuthElapsed((prev) => prev + 1), 1000);
    } else {
      setAuthElapsed(0);
    }
    return () => {
      if (timer) clearInterval(timer);
    };
  }, [isAuthenticating]);

  const getAuthStatusText = () => {
    if (authElapsed < 3) return 'Signing in...';
    if (authElapsed < 7) return 'Verifying credentials...';
    if (authElapsed < 14) return 'Connecting to server...';
    return 'Waking up server...';
  };

  useEffect(() => {
    if (warmupFiredRef.current) return;
    warmupFiredRef.current = true;
    const pingTarget =
      typeof window !== 'undefined' && window.location?.hostname?.includes('vercel.app')
        ? '/api/ping'
        : import.meta.env.VITE_API_URL
        ? `${import.meta.env.VITE_API_URL}/ping`
        : '/api/ping';
    fetch(pingTarget, { method: 'GET', cache: 'no-store' }).catch(() => {});
  }, []);

  const isEmailValid = Boolean(email.match(/^[^\s@]+@[^\s@]+\.[^\s@]+$/));
  const isFormValid = isEmailValid && password.length >= 1;

  const performBackgroundInitialization = async (authFunction) => {
    setError('');
    setIsAuthenticating(true);
    window.dispatchEvent(
      new CustomEvent('talentops:welcome-transition', {
        detail: { statusText: 'Signing in & preparing your workspace...' },
      })
    );
    try {
      const data = await authFunction();
      if (data && data.status === 'pending_approval') {
        window.dispatchEvent(new CustomEvent('talentops:welcome-cancel'));
        setIsAuthenticating(false);
        setPendingDeviceId(data.device_id);
        return;
      }
      window.dispatchEvent(
        new CustomEvent('talentops:welcome-complete', {
          detail: { name: data?.user?.first_name || '' },
        })
      );
      await new Promise((res) => setTimeout(res, 150));
      navigate({ to: redirect });
    } catch (err) {
      window.dispatchEvent(new CustomEvent('talentops:welcome-cancel'));
      setError(friendlyAuthError(err));
      setIsAuthenticating(false);
      setPendingDeviceId(null);
    }
  };

  const handleSubmit = (e) => {
    e?.preventDefault?.();
    if (rememberMe && email) {
      localStorage.setItem('talentops_remembered_email', email.trim());
      localStorage.setItem('talentops_remember_me', 'true');
    } else {
      localStorage.removeItem('talentops_remembered_email');
      localStorage.removeItem('talentops_remember_me');
    }
    performBackgroundInitialization(() => login(email, password, rememberMe));
  };

  const customGoogleLogin = useGoogleLogin({
    onSuccess: (credentialResponse) => {
      performBackgroundInitialization(() => googleLogin(credentialResponse.access_token));
    },
    onError: () => setError('Google Sign-In was unsuccessful. Try again later.'),
  });

  if (pendingDeviceId) {
    return (
      <div style={{ position: 'relative', minHeight: '100dvh', display: 'grid', placeItems: 'center', padding: 20 }}>
        <ApprovalProgress
          deviceId={pendingDeviceId}
          onApproved={() =>
            performBackgroundInitialization(async () => {
              const res = await api.post('/auth/complete-device-approval', null);
              if (res.data?.token) setStoredToken(res.data.token);
              if (res.data?.refresh_token) setStoredRefreshToken(res.data.refresh_token);
              await checkAuthStatus(true);
              return res.data;
            })
          }
        />
      </div>
    );
  }

  return (
    <AuthFrame isAuthenticating={isAuthenticating}>
      {redirectLabel && (
        <div
          role="status"
          style={{
            background: 'var(--well)',
            border: '1px solid var(--line)',
            color: 'var(--muted)',
            padding: '10px 14px',
            borderRadius: 14,
            marginBottom: 18,
            fontSize: 13,
            display: 'flex',
            alignItems: 'center',
            gap: 9,
          }}
        >
          <LockOpen size={15} style={{ color: 'var(--brand)', flexShrink: 0 }} />
          <span>
            Sign in to continue to <strong style={{ color: 'var(--text)' }}>{redirectLabel}</strong>
          </span>
        </div>
      )}

      {error && (
        <div
          role="alert"
          style={{
            background: 'color-mix(in oklab, var(--coral) 16%, transparent)',
            border: '1px solid color-mix(in oklab, var(--coral) 35%, transparent)',
            color: 'var(--bad)',
            padding: '11px 14px',
            borderRadius: 14,
            marginBottom: 18,
            fontSize: 13.5,
            display: 'flex',
            alignItems: 'center',
            gap: 9,
          }}
        >
          <AlertCircle size={16} style={{ flexShrink: 0 }} />
          <span>{error}</span>
        </div>
      )}

      <div style={{ marginBottom: 22 }}>
        <h1 style={{ fontFamily: 'var(--font-display)', fontSize: 26, fontWeight: 700, color: 'var(--text)', margin: '0 0 6px', letterSpacing: '-0.02em' }}>
          Welcome back
        </h1>
        <p style={{ fontSize: 13.5, color: 'var(--muted)', margin: 0 }}>
          {redirectLabel ? `Access ${redirectLabel} with your TalentOps account` : 'Sign in to continue to your workspace'}
        </p>
      </div>

      <div
        style={{ display: 'flex', flexDirection: 'column', gap: 14 }}
        onKeyDown={(e) => {
          if (e.key === 'Enter' && isFormValid && !isAuthenticating) handleSubmit(e);
        }}
      >
        <div className={`sylva-field ${emailTouched && !isEmailValid ? 'is-bad' : ''}`}>
          <label className="sylva-field__label" htmlFor="email-input">
            Email address
          </label>
          <div style={{ position: 'relative', display: 'flex', alignItems: 'center' }}>
            <Mail size={15} style={{ position: 'absolute', left: 14, color: 'var(--faint)', pointerEvents: 'none' }} />
            <input
              id="email-input"
              type="email"
              required
              autoComplete="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              onBlur={() => setEmailTouched(true)}
              placeholder="you@company.com"
              aria-invalid={emailTouched && !isEmailValid ? 'true' : 'false'}
              aria-describedby={emailTouched && !isEmailValid ? 'email-error' : undefined}
              style={{ width: '100%', paddingLeft: 40 }}
            />
          </div>
          {emailTouched && !isEmailValid && (
            <span id="email-error" className="sylva-field__error">
              Enter a valid email address
            </span>
          )}
        </div>

        <div className="sylva-field">
          <label className="sylva-field__label" htmlFor="password-input">
            Password
          </label>
          <div style={{ position: 'relative', display: 'flex', alignItems: 'center' }}>
            <Lock size={15} style={{ position: 'absolute', left: 14, color: 'var(--faint)', pointerEvents: 'none' }} />
            <input
              id="password-input"
              type={showPassword ? 'text' : 'password'}
              required
              autoComplete="current-password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              placeholder="Enter your password"
              style={{ width: '100%', paddingLeft: 40, paddingRight: 42 }}
            />
            <button
              type="button"
              onClick={() => setShowPassword(!showPassword)}
              aria-label="Toggle password visibility"
              style={{
                position: 'absolute',
                right: 12,
                background: 'transparent',
                color: 'var(--faint)',
                cursor: 'pointer',
                display: 'grid',
                placeItems: 'center',
              }}
            >
              {showPassword ? <EyeOff size={16} /> : <Eye size={16} />}
            </button>
          </div>
        </div>

        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', margin: '4px 0' }}>
          <label style={{ display: 'inline-flex', alignItems: 'center', gap: 8, fontSize: 13, color: 'var(--muted)', cursor: 'pointer' }}>
            <input
              type="checkbox"
              checked={rememberMe}
              onChange={(e) => setRememberMe(e.target.checked)}
              style={{ width: 16, height: 16, minHeight: 16, accentColor: 'var(--accent)' }}
            />
            <span>Remember me</span>
          </label>
          <Link to="/forgot-password" style={{ fontSize: 13, color: 'var(--muted)', fontWeight: 500 }}>
            Forgot password?
          </Link>
        </div>

        <button
          type="button"
          onClick={handleSubmit}
          disabled={!isFormValid || isAuthenticating}
          className="sylva-btn sylva-btn--primary"
          style={{ width: '100%', height: 44 }}
        >
          {isAuthenticating ? (
            <>
              <Loader2 size={16} className="animate-spin" />
              <span>{getAuthStatusText()}</span>
            </>
          ) : (
            <span>Sign In</span>
          )}
        </button>

        {isAuthenticating && authElapsed >= 3 && (
          <div
            style={{
              padding: 12,
              borderRadius: 14,
              background: 'var(--well)',
              border: '1px solid var(--line)',
              color: 'var(--muted)',
              fontSize: 12.5,
              display: 'flex',
              alignItems: 'center',
              gap: 8,
            }}
          >
            <Loader2 size={15} className="animate-spin" style={{ color: 'var(--brand)', flexShrink: 0 }} />
            <div>
              {authElapsed < 12
                ? 'Connecting to secure cloud instance...'
                : 'Cloud instance is waking up from standby. Keep this tab open...'}
              <span style={{ marginLeft: 5, fontFamily: 'var(--mono)' }}>({authElapsed}s)</span>
            </div>
          </div>
        )}

        {import.meta.env.DEV && (
          <button
            type="button"
            id="atlas-simulate-google"
            style={{ display: 'none' }}
            onClick={() => performBackgroundInitialization(() => googleLogin('mock_google_token_atlas_user_' + Date.now()))}
          >
            ATLAS Mock Google
          </button>
        )}

        <div style={{ display: 'flex', alignItems: 'center', gap: 12, margin: '8px 0', color: 'var(--faint)', fontSize: 12.5 }}>
          <span style={{ flex: 1, height: 1, background: 'var(--line)' }} />
          <span>Or continue with</span>
          <span style={{ flex: 1, height: 1, background: 'var(--line)' }} />
        </div>

        <button
          type="button"
          onClick={() => customGoogleLogin()}
          disabled={isAuthenticating}
          className="sylva-btn sylva-btn--glass"
          style={{ width: '100%', height: 44 }}
        >
          <svg width="18" height="18" viewBox="0 0 24 24" aria-hidden="true">
            <path d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92c-.26 1.37-1.04 2.53-2.21 3.31v2.77h3.57c2.08-1.92 3.28-4.74 3.28-8.09z" fill="#4285F4" />
            <path d="M12 23c2.97 0 5.46-.98 7.28-2.66l-3.57-2.77c-.98.66-2.23 1.06-3.71 1.06-2.86 0-5.29-1.93-6.16-4.53H2.18v2.84C3.99 20.53 7.7 23 12 23z" fill="#34A853" />
            <path d="M5.84 14.09c-.22-.66-.35-1.36-.35-2.09s.13-1.43.35-2.09V7.07H2.18C1.43 8.55 1 10.22 1 12s.43 3.45 1.18 4.93l2.85-2.22.81-.62z" fill="#FBBC05" />
            <path d="M12 5.38c1.62 0 3.06.56 4.21 1.64l3.15-3.15C17.45 2.09 14.97 1 12 1 7.7 1 3.99 3.47 2.18 7.07l3.66 2.84c.87-2.6 3.3-4.53 6.16-4.53z" fill="#EA4335" />
          </svg>
          <span>Continue with Google</span>
        </button>
      </div>

      <div style={{ marginTop: 24, display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 10 }}>
        <div style={{ fontSize: 13, color: 'var(--muted)' }}>
          Don&apos;t have an account?{' '}
          <Link to="/register" style={{ color: 'var(--brand)', fontWeight: 650 }}>
            Create an account
          </Link>
        </div>
        <div style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: 12, color: 'var(--faint)' }}>
          <button type="button" onClick={() => setShowTermsModal(true)} style={{ background: 'transparent', color: 'inherit', cursor: 'pointer' }}>
            Terms
          </button>
          <span aria-hidden="true">·</span>
          <button type="button" onClick={() => setShowPrivacyModal(true)} style={{ background: 'transparent', color: 'inherit', cursor: 'pointer' }}>
            Privacy
          </button>
        </div>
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
