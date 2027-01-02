import React from 'react';
import { logClientError } from '../utils/errorLogger';

interface ErrorBoundaryState {
  hasError: boolean;
  message: string;
}

export class ErrorBoundary extends React.Component<
  { children: React.ReactNode },
  ErrorBoundaryState
> {
  constructor(props: { children: React.ReactNode }) {
    super(props);
    this.state = { hasError: false, message: '' };
  }

  static getDerivedStateFromError(error: Error): ErrorBoundaryState {
    return {
      hasError: true,
      message: error?.message || 'Unexpected application error',
    };
  }

  componentDidCatch(error: Error, info: React.ErrorInfo): void {
    logClientError({
      source: 'react',
      message: error?.message || 'React render error',
      stack: error?.stack,
      componentStack: info?.componentStack ?? undefined,
    });
  }

  render() {
    if (this.state.hasError) {
      return (
        <div
          style={{
            minHeight: '100vh',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            background: '#f8fafc',
            padding: 24,
            fontFamily: 'system-ui, -apple-system, sans-serif',
          }}
        >
          <div
            style={{
              maxWidth: 460,
              width: '100%',
              background: '#ffffff',
              border: '1px solid #e2e8f0',
              borderRadius: 16,
              padding: 24,
              boxShadow: '0 10px 25px rgba(15, 23, 42, 0.08)',
            }}
          >
            <h2 style={{ margin: '0 0 8px', color: '#dc2626', fontSize: 20 }}>
              POS Screen Recovered from an Error
            </h2>
            <p style={{ margin: '0 0 12px', color: '#475569', fontSize: 14 }}>
              This error has been automatically logged for Admin review. Click
              below to reload the POS safely.
            </p>
            <div
              style={{
                background: '#fef2f2',
                border: '1px solid #fecaca',
                borderRadius: 8,
                padding: '10px 12px',
                fontSize: 12.5,
                color: '#991b1b',
                fontFamily: 'monospace',
                marginBottom: 16,
                wordBreak: 'break-word',
              }}
            >
              {this.state.message}
            </div>
            <div style={{ display: 'flex', gap: 10 }}>
              <button
                type="button"
                onClick={() => window.location.reload()}
                style={{
                  flex: 1,
                  padding: '10px 16px',
                  borderRadius: 8,
                  border: 'none',
                  background: '#2563eb',
                  color: '#ffffff',
                  fontWeight: 700,
                  cursor: 'pointer',
                }}
              >
                Reload POS
              </button>
              <button
                type="button"
                onClick={() => this.setState({ hasError: false, message: '' })}
                style={{
                  padding: '10px 16px',
                  borderRadius: 8,
                  border: '1px solid #cbd5e1',
                  background: '#ffffff',
                  color: '#0f172a',
                  fontWeight: 600,
                  cursor: 'pointer',
                }}
              >
                Try Continue
              </button>
            </div>
          </div>
        </div>
      );
    }
    return this.props.children;
  }
}
