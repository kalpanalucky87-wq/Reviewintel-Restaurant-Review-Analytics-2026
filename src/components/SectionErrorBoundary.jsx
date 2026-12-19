import React from 'react';

export class SectionErrorBoundary extends React.Component {
  constructor(props) {
    super(props);
    this.state = { hasError: false, message: '' };
  }

  static getDerivedStateFromError(error) {
    return {
      hasError: true,
      message: error?.message || 'Unable to render this section.',
    };
  }

  componentDidCatch(error, info) {
    if (typeof console !== 'undefined') {
      console.error('[SectionErrorBoundary]', this.props.name || 'Section', error, info);
    }
  }

  render() {
    if (this.state.hasError) {
      if (this.props.compact) {
        return null;
      }
      return (
        <div
          role="alert"
          className="ri-card p-5 border border-[var(--border-subtle)] text-[var(--text-primary)] flex flex-col gap-2"
        >
          <p className="font-label text-sm font-semibold">
            {this.props.name || 'This section'} encountered a display error
          </p>
          <p className="font-body text-xs text-[var(--text-secondary)]">
            {this.state.message}
          </p>
          <button
            type="button"
            onClick={() => this.setState({ hasError: false, message: '' })}
            className="self-start px-3 py-1.5 rounded-lg bg-[var(--accent)] text-[var(--bg)] text-xs font-semibold"
          >
            Retry
          </button>
        </div>
      );
    }
    return this.props.children;
  }
}
