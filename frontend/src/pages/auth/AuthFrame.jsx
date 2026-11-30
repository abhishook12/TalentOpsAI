import React from 'react';
import { Sun, Moon } from 'lucide-react';
import { useTheme } from '../../context/ThemeContext';

const authStyles = `
  .auth-page {
    position: relative;
    min-height: 100dvh;
    display: flex;
    width: 100%;
    color: var(--text);
    font-family: var(--font);
  }

  .auth-brand-panel {
    flex: 1;
    position: relative;
    display: none;
    flex-direction: column;
    align-items: center;
    justify-content: center;
    padding: 48px 36px;
    border-right: 1px solid var(--rim);
    background: color-mix(in oklab, var(--glass) 65%, transparent);
    overflow: hidden;
  }

  @media (min-width: 900px) {
    .auth-brand-panel {
      display: flex;
    }
  }

  .auth-brand-orb {
    position: absolute;
    width: 440px;
    height: 440px;
    border-radius: 50%;
    background: radial-gradient(circle, color-mix(in oklab, var(--accent) 22%, transparent) 0%, transparent 66%);
    pointer-events: none;
  }

  .auth-brand-content {
    position: relative;
    z-index: 1;
    display: flex;
    flex-direction: column;
    align-items: center;
    text-align: center;
  }

  .auth-monogram {
    font-family: var(--font-display);
    font-size: 64px;
    font-weight: 700;
    line-height: 1;
    letter-spacing: -0.03em;
    display: flex;
    align-items: center;
    margin-bottom: 18px;
    color: var(--text);
  }

  .auth-logo-divider {
    width: 2px;
    height: 60px;
    border-radius: 999px;
    background: linear-gradient(180deg, transparent, var(--accent) 25%, var(--accent) 75%, transparent);
    margin: 0 18px;
  }

  .auth-wordmark {
    font-family: var(--font-display);
    font-size: 26px;
    font-weight: 700;
    letter-spacing: 0.34em;
    text-transform: uppercase;
    margin-bottom: 12px;
    margin-right: -0.34em;
    color: var(--text);
  }

  .auth-tagline {
    font-size: 14.5px;
    color: var(--muted);
    margin: 0 0 32px;
    max-width: 300px;
    line-height: 1.5;
  }

  .auth-credit {
    font-size: 11px;
    font-weight: 700;
    letter-spacing: 0.2em;
    text-transform: uppercase;
    color: var(--faint);
  }

  .auth-mobile-brand {
    display: flex;
    flex-direction: column;
    align-items: center;
    margin-bottom: 24px;
  }

  .auth-mobile-brand .auth-monogram {
    font-size: 40px;
    margin-bottom: 10px;
  }

  .auth-mobile-brand .auth-logo-divider {
    height: 36px;
    margin: 0 10px;
  }

  .auth-mobile-brand .auth-wordmark {
    font-size: 14px;
    letter-spacing: 0.3em;
    margin-bottom: 0;
  }

  @media (min-width: 900px) {
    .auth-mobile-brand {
      display: none;
    }
  }

  .auth-form-panel {
    position: relative;
    flex: 1;
    min-width: 0;
    max-width: 100%;
    display: flex;
    flex-direction: column;
    align-items: center;
    justify-content: center;
    padding: 36px 20px;
    box-sizing: border-box;
  }

  .auth-form-container {
    width: 100%;
    max-width: 430px;
    padding: 34px;
    box-sizing: border-box;
    border-radius: var(--r-drawer);
    border: 1px solid var(--rim);
    box-shadow: var(--shadow-pop);
    background: var(--glass-2);
    backdrop-filter: blur(22px) saturate(145%);
    -webkit-backdrop-filter: blur(22px) saturate(145%);
  }

  .auth-form-container form,
  .auth-form-container .sylva-field {
    width: 100%;
    min-width: 0;
  }

  .auth-two-col {
    display: grid;
    grid-template-columns: repeat(2, minmax(0, 1fr));
    gap: 10px;
    width: 100%;
    min-width: 0;
  }

  @media (max-width: 480px) {
    .auth-form-panel {
      padding: 24px 14px;
    }
    .auth-form-container {
      padding: 22px 16px;
    }
    .auth-two-col {
      grid-template-columns: 1fr;
    }
  }

  .auth-form-container.is-authenticating {
    opacity: 0.92;
    pointer-events: none;
  }

  .auth-form-container input[type="email"],
  .auth-form-container input[type="password"],
  .auth-form-container input[type="text"],
  .auth-form-container select {
    width: 100%;
    min-width: 0;
    box-sizing: border-box;
    background: var(--glass-3);
    color: var(--text);
    border: 1px solid var(--line);
    border-radius: var(--r-input);
    height: 44px;
    min-height: 44px;
    font-size: 14px;
  }

  .auth-form-container input:focus,
  .auth-form-container select:focus {
    border-color: var(--brand);
    box-shadow: 0 0 0 3px color-mix(in oklab, var(--accent) 26%, transparent);
  }
`;

export default function AuthFrame({ children, isAuthenticating }) {
  const { theme, toggleTheme } = useTheme();

  return (
    <>
      <style>{authStyles}</style>
      <div className="auth-page">
        <button
          type="button"
          onClick={toggleTheme}
          aria-label="Toggle light or dark theme"
          title={theme === 'dark' ? 'Switch to light mode' : 'Switch to dark mode'}
          className="sylva-circle-btn"
          style={{ position: 'fixed', top: 18, right: 18, zIndex: 50 }}
        >
          {theme === 'dark' ? <Sun size={18} /> : <Moon size={18} />}
        </button>

        <div className="auth-brand-panel">
          <div className="auth-brand-orb" aria-hidden="true" />
          <div className="auth-brand-content">
            <div className="auth-monogram">
              <span>T</span>
              <div className="auth-logo-divider" />
              <span>O</span>
            </div>
            <div className="auth-wordmark">TALENT OPS</div>
            <p className="auth-tagline">Recruiting intelligence and outreach precision for modern talent teams</p>
            <div className="auth-credit">SYLVA DESIGN WORKSPACE</div>
          </div>
        </div>

        <div className="auth-form-panel">
          <div className="auth-mobile-brand">
            <div className="auth-monogram">
              <span>T</span>
              <div className="auth-logo-divider" />
              <span>O</span>
            </div>
            <div className="auth-wordmark">TALENT OPS</div>
          </div>

          <div className={`auth-form-container ${isAuthenticating ? 'is-authenticating' : ''}`}>
            {children}
          </div>
        </div>
      </div>
    </>
  );
}
