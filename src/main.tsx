import React from 'react';
import ReactDOM from 'react-dom/client';
import { App } from './App';
import './styles/app.css';

interface ErrorBoundaryState {
  errorMessage: string | null;
}

class AppErrorBoundary extends React.Component<
  { children: React.ReactNode },
  ErrorBoundaryState
> {
  state: ErrorBoundaryState = { errorMessage: null };

  static getDerivedStateFromError(error: Error): ErrorBoundaryState {
    return { errorMessage: error.message || 'Unexpected application error.' };
  }

  render() {
    if (this.state.errorMessage) {
      return (
        <div
          style={{
            minHeight: '100dvh',
            padding: '32px 20px',
            backgroundColor: '#f7f5f0',
            color: '#1c1917',
            fontFamily: 'system-ui, -apple-system, sans-serif',
          }}
        >
          <h1 style={{ fontSize: '20px', marginBottom: '8px' }}>Grammeron failed to load</h1>
          <p style={{ color: '#57534e', marginBottom: '16px' }}>{this.state.errorMessage}</p>
          <button
            type="button"
            onClick={() => window.location.reload()}
            style={{
              padding: '10px 16px',
              borderRadius: '8px',
              border: 'none',
              backgroundColor: '#2b3e9e',
              color: '#ffffff',
              fontWeight: 600,
              fontSize: '15px',
            }}
          >
            Reload
          </button>
        </div>
      );
    }
    return this.props.children;
  }
}

ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <AppErrorBoundary>
      <App />
    </AppErrorBoundary>
  </React.StrictMode>,
);
