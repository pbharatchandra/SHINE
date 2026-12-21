import React from 'react';
import { RefreshCw, AlertTriangle } from 'lucide-react';

export default class ErrorBoundary extends React.Component {
  constructor(props) {
    super(props);
    this.state = { hasError: false, message: '' };
  }

  static getDerivedStateFromError(error) {
    return {
      hasError: true,
      message: error?.message || 'An unexpected display error occurred.',
    };
  }

  componentDidCatch(error, info) {
    console.error('UI ErrorBoundary caught:', error, info);
  }

  render() {
    if (this.state.hasError) {
      return (
        <div className="min-h-screen flex items-center justify-center bg-white px-6 py-12 text-neutral-950">
          <div className="w-full max-w-md border border-neutral-950 p-6 space-y-4">
            <div className="flex items-center gap-2.5 text-neutral-950">
              <AlertTriangle className="w-5 h-5 shrink-0 text-orange-600" />
              <h1 className="font-display text-base font-bold">Something went wrong</h1>
            </div>
            <p className="text-xs text-neutral-600 leading-relaxed break-words">
              {this.state.message}
            </p>
            <div className="flex items-center gap-3 pt-1">
              <button
                type="button"
                onClick={() => window.location.reload()}
                className="inline-flex items-center gap-1.5 px-4 h-9 bg-neutral-950 text-white text-xs font-semibold hover:bg-neutral-800"
              >
                <RefreshCw className="w-3.5 h-3.5" />
                Reload Page
              </button>
              <button
                type="button"
                onClick={() => this.setState({ hasError: false, message: '' })}
                className="px-4 h-9 border border-neutral-300 text-xs font-semibold text-neutral-800 hover:border-neutral-950"
              >
                Try Again
              </button>
            </div>
          </div>
        </div>
      );
    }

    return this.props.children;
  }
}
