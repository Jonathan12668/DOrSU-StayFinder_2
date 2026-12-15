import { Component } from 'react';

// Route-level error boundary (audit F-15). A render crash in any page used
// to blank the whole app; now the user gets a recoverable panel instead.
// The raw error is logged to the console for debugging but never rendered.
export default class ErrorBoundary extends Component {
  constructor(props) {
    super(props);
    this.state = { error: null };
    this.reset = this.reset.bind(this);
  }

  static getDerivedStateFromError(error) {
    return { error };
  }

  componentDidCatch(error, info) {
    console.error('ErrorBoundary caught a render error:', error, info);
  }

  componentDidUpdate(prevProps) {
    // A new resetKey (e.g. navigation) clears a previous failure.
    if (this.state.error && prevProps.resetKey !== this.props.resetKey) {
      this.setState({ error: null });
    }
  }

  reset() {
    this.setState({ error: null });
  }

  render() {
    if (this.state.error) {
      return (
        <div className="state" role="alert">
          <h2>Something went wrong</h2>
          <p>This page ran into a problem and could not be displayed. Your other pages and data are unaffected.</p>
          <button type="button" className="btn primary" onClick={this.reset}>
            Try again
          </button>
        </div>
      );
    }
    return this.props.children;
  }
}
