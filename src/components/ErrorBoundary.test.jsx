// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render, screen, fireEvent } from '@testing-library/react';

afterEach(() => cleanup());
import ErrorBoundary from './ErrorBoundary';

function Boom({ shouldThrow }) {
  if (shouldThrow) throw new Error('kaboom-internal-detail');
  return <div>child-ok</div>;
}

describe('ErrorBoundary', () => {
  it('renders children when nothing throws', () => {
    render(<ErrorBoundary><Boom shouldThrow={false} /></ErrorBoundary>);
    expect(screen.getByText('child-ok')).toBeTruthy();
  });

  it('shows a friendly fallback instead of the raw error and recovers on retry', () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    const { rerender } = render(
      <ErrorBoundary><Boom shouldThrow /></ErrorBoundary>,
    );
    expect(screen.getByText('Something went wrong')).toBeTruthy();
    expect(screen.queryByText(/kaboom-internal-detail/)).toBeNull();

    // Child stops throwing; retry button clears the error state.
    rerender(<ErrorBoundary><Boom shouldThrow={false} /></ErrorBoundary>);
    fireEvent.click(screen.getByRole('button', { name: /try again/i }));
    expect(screen.getByText('child-ok')).toBeTruthy();
  });

  it('auto-resets when resetKey changes (navigation)', () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    const { rerender } = render(
      <ErrorBoundary resetKey="/a"><Boom shouldThrow /></ErrorBoundary>,
    );
    expect(screen.getByText('Something went wrong')).toBeTruthy();
    rerender(<ErrorBoundary resetKey="/b"><Boom shouldThrow={false} /></ErrorBoundary>);
    expect(screen.getByText('child-ok')).toBeTruthy();
  });
});
