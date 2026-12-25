import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ErrorBoundary } from './ErrorBoundary';

let problem: string | null = null;
const Part = () => {
  if (problem) {
    throw new Error(problem);
  }
  return <p>Fine</p>;
};
const show = (page = 'a') => (
  <ErrorBoundary where="test" page={page}>
    <Part />
  </ErrorBoundary>
);

beforeEach(() => vi.spyOn(console, 'error').mockImplementation(() => {}));
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe('ErrorBoundary', () => {
  it('shows a way out, and works again after "Try again"', () => {
    problem = 'broken';
    render(show());
    expect(screen.getByRole('alert').textContent).toContain('Something went wrong here');
    problem = null;
    fireEvent.click(screen.getByText('Try again'));
    expect(screen.getByText('Fine')).toBeTruthy();
  });

  it('starts fresh on another page', () => {
    problem = 'broken';
    const { rerender } = render(show('a'));
    problem = null;
    rerender(show('b'));
    expect(screen.getByText('Fine')).toBeTruthy();
  });

  it('says so when a page was never opened with internet', () => {
    vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(false);
    problem = 'Failed to fetch dynamically imported module: https://x/y.js';
    render(show());
    expect(screen.getByRole('alert').textContent).toContain('not available offline');
    expect(screen.queryByText('Try again')).toBeNull();
  });
});
