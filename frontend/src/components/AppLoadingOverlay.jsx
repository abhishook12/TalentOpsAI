import React, { useState, useEffect } from 'react'

const overlayStyles = `
  .splash-overlay {
    position: fixed;
    inset: 0;
    z-index: 9999;
    display: flex;
    flex-direction: column;
    align-items: center;
    justify-content: center;
    background: var(--bg, #111513);
    color: var(--text, #f2f4f0);
    transition: opacity 0.28s cubic-bezier(0.23, 1, 0.32, 1), visibility 0.28s;
    opacity: 0;
    visibility: hidden;
    padding: 40px 24px;
    box-sizing: border-box;
  }

  .splash-overlay.is-visible {
    opacity: 1;
    visibility: visible;
  }

  .splash-content {
    display: flex;
    flex-direction: column;
    align-items: center;
    width: 100%;
    max-width: 440px;
    animation: splash-enter 0.55s cubic-bezier(0.23, 1, 0.32, 1) forwards;
  }

  .splash-brand-header {
    display: flex;
    flex-direction: column;
    align-items: center;
    width: 100%;
    margin-bottom: 36px;
  }

  .splash-monogram {
    font-family: "Playfair Display", "Times New Roman", Times, serif;
    font-size: 64px;
    font-weight: 700;
    line-height: 1;
    letter-spacing: -0.02em;
    display: flex;
    align-items: center;
    margin-bottom: 24px;
  }

  .splash-monogram span:nth-child(1) { margin-right: 10px; }
  .splash-monogram span:nth-child(3) { margin-left: 10px; font-weight: 400; }

  .splash-logo-divider {
    width: 2px;
    height: 62px;
    background: var(--accent, #b5e637);
    opacity: 0.9;
  }

  .splash-wordmark {
    font-size: 32px;
    font-weight: 600;
    letter-spacing: 0.28em;
    text-transform: uppercase;
    margin-bottom: 12px;
    margin-right: -0.28em;
  }

  .splash-welcome-tag {
    font-size: 13px;
    letter-spacing: 0.16em;
    text-transform: uppercase;
    color: var(--accent, #b5e637);
    font-weight: 600;
    margin-bottom: 10px;
  }

  .splash-sub-brand {
    font-size: 11.5px;
    letter-spacing: 0.14em;
    text-transform: uppercase;
    color: var(--muted, #9aa39d);
  }

  .splash-loader-wrap {
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: 14px;
    width: 100%;
    animation: splash-fade-in 0.4s ease forwards 0.15s;
    opacity: 0;
  }

  .splash-progress-container {
    width: 260px;
    height: 3px;
    border-radius: 999px;
    background: rgba(255, 255, 255, 0.1);
    overflow: hidden;
    position: relative;
  }

  .splash-progress-bar {
    position: absolute;
    top: 0;
    left: 0;
    height: 100%;
    background: var(--accent, #b5e637);
    transition: width 0.35s ease;
  }

  .splash-progress-bar.indeterminate {
    width: 35%;
    animation: splash-progress-indeterminate 1s infinite ease-in-out;
  }

  .splash-status {
    font-size: 13px;
    color: var(--muted, #9aa39d);
    letter-spacing: 0.02em;
  }

  @keyframes splash-enter {
    0% { opacity: 0; transform: translateY(12px) scale(0.97); }
    100% { opacity: 1; transform: translateY(0) scale(1); }
  }

  @keyframes splash-fade-in {
    0% { opacity: 0; transform: translateY(4px); }
    100% { opacity: 1; transform: translateY(0); }
  }

  @keyframes splash-progress-indeterminate {
    0% { left: -35%; }
    50% { left: 32%; }
    100% { left: 100%; }
  }
`

const STATUS_MESSAGES = [
  'Welcome to TalentOps — preparing your workspace...',
  'Loading your intelligence dashboard...',
  'Initializing outreach & scout telemetry...',
]

export default function AppLoadingOverlay({ isVisible, progress = null, statusText = null, welcomeLabel = 'Welcome Back' }) {
  const [msgIndex, setMsgIndex] = useState(0)
  const [shouldRender, setShouldRender] = useState(isVisible)

  useEffect(() => {
    if (!isVisible) return
    const interval = setInterval(() => {
      setMsgIndex((prev) => (prev + 1) % STATUS_MESSAGES.length)
    }, 1800)
    return () => clearInterval(interval)
  }, [isVisible])

  useEffect(() => {
    if (isVisible) {
      setShouldRender(true)
    } else {
      const timer = setTimeout(() => setShouldRender(false), 320)
      return () => clearTimeout(timer)
    }
  }, [isVisible])

  if (!isVisible && !shouldRender) return null

  const displayStatus = statusText || STATUS_MESSAGES[msgIndex]

  return (
    <>
      <style dangerouslySetInnerHTML={{ __html: overlayStyles }} />
      <div className={`splash-overlay ${isVisible ? 'is-visible' : ''}`} role="status" aria-live="polite">
        <div className="splash-content">
          <div className="splash-brand-header">
            <div className="splash-monogram">
              <span>T</span>
              <div className="splash-logo-divider" />
              <span>O</span>
            </div>
            <div className="splash-wordmark">TALENT OPS</div>
            <div className="splash-welcome-tag">BUILT BY ABHISHEK ✌</div>
          </div>

          <div className="splash-loader-wrap">
            <div className="splash-progress-container">
              <div
                className={`splash-progress-bar ${progress === null ? 'indeterminate' : ''}`}
                style={progress !== null ? { width: `${progress}%` } : {}}
              />
            </div>
            <div className="splash-status">{displayStatus}</div>
          </div>
        </div>
      </div>
    </>
  )
}
