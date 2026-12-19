import React from 'react';

export class AssistantErrorBoundary extends React.Component {
  constructor(props) {
    super(props);
    this.state = { hasError: false, errorMessage: '' };
  }

  static getDerivedStateFromError(error) {
    return {
      hasError: true,
      errorMessage: error?.message || 'Unexpected error in AI Assistant.',
    };
  }

  render() {
    if (this.state.hasError) {
      return (
        <div
          role="alert"
          className="p-4 rounded-2xl bg-[var(--bg-card)] border border-[var(--border-subtle)] shadow-lg text-sm text-[var(--text-primary)] flex flex-col gap-2 max-w-sm"
        >
          <p className="font-headline font-semibold text-[var(--sentiment-negative)]">
            Kalpana encountered an error
          </p>
          <p className="font-body text-xs text-[var(--text-secondary)]">
            {this.state.errorMessage}
          </p>
          <div>
            <button
              type="button"
              onClick={() => this.setState({ hasError: false, errorMessage: '' })}
              className="px-3 py-1.5 rounded-xl bg-[var(--accent-primary)] text-white text-xs font-label"
            >
              Retry
            </button>
          </div>
        </div>
      );
    }
    return this.props.children;
  }
}
