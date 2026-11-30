import React, { Component } from 'react';
import { AlertTriangle, RefreshCw, RotateCcw, ChevronDown, ChevronUp } from 'lucide-react';

/**
 * BombproofErrorBoundary: High-resilience error boundary that isolates component crashes,
 * prevents white-screen cascades, and provides 1-click automated self-healing recovery.
 * Also auto-dismisses errors from browser extensions (Copilot, Grammarly, etc.)
 */
export default class BombproofErrorBoundary extends Component {
  constructor(props) {
    super(props);
    this.state = {
      hasError: false,
      error: null,
      errorInfo: null,
      showDetails: false
    };
  }

  static getDerivedStateFromError(error) {
    // Check if this is a known browser extension error before triggering error state
    const msg = String(error?.message || '').toLowerCase();
    const stack = String(error?.stack || '').toLowerCase();
    const EXTENSION_SIGNATURES = [
      'lottie',              // Microsoft Copilot extension
      'grammarly',           // Grammarly extension
      'extension://',        // Generic browser extension URLs
      'chrome-extension://',
      'moz-extension://',
      'lastpass',            // LastPass
      'kaspersky',           // Kaspersky
      '_dash_',              // Dash extensions
      'ciscobinary',         // Cisco WebEx
    ];
    const isExtensionError = EXTENSION_SIGNATURES.some(sig => msg.includes(sig) || stack.includes(sig));
    if (isExtensionError) {
      console.warn(`[BombproofErrorBoundary] Browser extension error suppressed: "${error?.message}"`);
      return null; // Don't trigger error state for extension errors
    }
    return { hasError: true, error };
  }

  componentDidCatch(error, errorInfo) {
    // Double-check for extension errors (in case getDerivedStateFromError couldn't fully detect)
    const msg = String(error?.message || '').toLowerCase();
    const stack = String(error?.stack || '').toLowerCase();
    const EXTENSION_SIGNATURES = [
      'lottie', 'grammarly', 'extension://', 'chrome-extension://',
      'moz-extension://', 'lastpass', 'kaspersky', '_dash_', 'ciscobinary',
    ];
    const isExtensionError = EXTENSION_SIGNATURES.some(sig => msg.includes(sig) || stack.includes(sig));
    if (isExtensionError) {
      console.warn(`[BombproofErrorBoundary] Browser extension error auto-recovered: "${error?.message}"`);
      setTimeout(() => {
        this.setState({ hasError: false, error: null, errorInfo: null });
      }, 50);
      return;
    }

    this.setState({ errorInfo });
    console.error(`[BombproofErrorBoundary] Caught exception in ${this.props.componentName || 'Component'}:`, error, errorInfo);
    
    // Auto-reload on stale webpack / vite chunk load errors
    if (error?.name === 'ChunkLoadError' || String(error?.message || '').includes('dynamically imported module')) {
      console.warn('[BombproofErrorBoundary] Stale chunk detected, refreshing page...');
      window.location.reload();
    }
  }

  handleReset = () => {
    this.setState({ hasError: false, error: null, errorInfo: null });
    if (this.props.onReset) {
      this.props.onReset();
    }
  };

  handleHardRecovery = () => {
    try {
      sessionStorage.clear();
    } catch (e) {
      console.warn('Could not clear sessionStorage:', e);
    }
    this.setState({ hasError: false, error: null, errorInfo: null });
    window.location.reload();
  };

  render() {
    if (this.state.hasError) {
      const { componentName = 'Component', compact = false } = this.props;
      const errorMessage = this.state.error?.message || 'An unexpected rendering issue occurred.';

      if (compact) {
        return (
          <div
            className="sylva-card"
            style={{
              padding: '10px 12px',
              marginBlock: 8,
              borderRadius: 12,
              background: 'color-mix(in oklab, var(--bad) 12%, var(--glass))',
              border: '1px solid color-mix(in oklab, var(--bad) 32%, transparent)',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              gap: 10,
              fontSize: 12,
              color: 'var(--bad)',
            }}
          >
            <div style={{ display: 'flex', alignItems: 'center', gap: 8, minWidth: 0 }}>
              <AlertTriangle size={16} style={{ flexShrink: 0 }} />
              <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{componentName} paused</span>
            </div>
            <button
              onClick={this.handleReset}
              className="sylva-btn sylva-btn--sm sylva-btn--danger"
              style={{ flexShrink: 0 }}
            >
              <RotateCcw size={12} /> Retry
            </button>
          </div>
        );
      }

      return (
        <div
          className="sylva-card"
          style={{
            padding: '22px 24px',
            marginBlock: 16,
            textAlign: 'left',
            border: '1px solid color-mix(in oklab, var(--bad) 28%, var(--line))',
          }}
        >
          <div style={{ display: 'flex', alignItems: 'flex-start', justifyContent: 'space-between', gap: 16, flexWrap: 'wrap', marginBottom: 14 }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
              <div
                style={{
                  width: 40,
                  height: 40,
                  borderRadius: 12,
                  background: 'color-mix(in oklab, var(--bad) 14%, transparent)',
                  border: '1px solid color-mix(in oklab, var(--bad) 32%, transparent)',
                  color: 'var(--bad)',
                  display: 'grid',
                  placeItems: 'center',
                  flexShrink: 0,
                }}
              >
                <AlertTriangle size={20} />
              </div>
              <div>
                <h3 style={{ margin: 0, fontSize: 14, fontWeight: 700, color: 'var(--text)', display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                  {componentName} Interrupted
                  <span className="sylva-badge sylva-badge--coral">
                    Isolated
                  </span>
                </h3>
                <p style={{ margin: '4px 0 0', fontSize: 12, color: 'var(--muted)' }}>
                  The system isolated this module to prevent the application from crashing.
                </p>
              </div>
            </div>

            <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexShrink: 0 }}>
              <button
                onClick={this.handleReset}
                className="sylva-btn sylva-btn--primary sylva-btn--sm"
              >
                <RotateCcw size={14} /> Self-Heal & Retry
              </button>
              <button
                onClick={this.handleHardRecovery}
                className="sylva-btn sylva-btn--sm"
              >
                <RefreshCw size={14} /> Reset Cache
              </button>
            </div>
          </div>

          <div
            style={{
              padding: '10px 12px',
              borderRadius: 10,
              fontFamily: 'var(--font-mono)',
              fontSize: 12,
              color: 'var(--bad)',
              wordBreak: 'break-word',
              marginBottom: 12,
              background: 'var(--well)',
              border: '1px solid var(--line)',
            }}
          >
            {errorMessage}
          </div>

          <div style={{ paddingTop: 12, borderTop: '1px solid var(--line)' }}>
            <button
              onClick={() => this.setState(prev => ({ showDetails: !prev.showDetails }))}
              style={{
                background: 'transparent',
                border: 'none',
                padding: 0,
                fontSize: 12,
                color: 'var(--faint)',
                display: 'inline-flex',
                alignItems: 'center',
                gap: 4,
                cursor: 'pointer',
              }}
            >
              {this.state.showDetails ? <ChevronUp size={14} /> : <ChevronDown size={14} />}
              {this.state.showDetails ? 'Hide Diagnostics' : 'Show Forensic Diagnostics'}
            </button>

            {this.state.showDetails && (
              <pre
                style={{
                  marginTop: 8,
                  padding: 12,
                  borderRadius: 10,
                  fontSize: 11,
                  overflowX: 'auto',
                  maxHeight: 192,
                  background: 'var(--well)',
                  border: '1px solid var(--line)',
                  color: 'var(--muted)',
                }}
              >
                {this.state.error?.stack || 'No stack trace available.'}
                {this.state.errorInfo?.componentStack && `\n\nComponent Hierarchy:${this.state.errorInfo.componentStack}`}
              </pre>
            )}
          </div>
        </div>
      );
    }

    return this.props.children;
  }
}
